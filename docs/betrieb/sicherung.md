# Sichern und Wiederherstellen

Eine vollständige Sicherung besteht aus **drei** Teilen, die zusammengehören:

1. **Datenbank-Dump** — `${DATA_ROOT}/backups/db_<Datum>_<Zeit>.sql.gz`
   (Zeit in UTC). Enthält Nutzer, Projekte, Notizen, Grafiken, Metadaten der
   Dateien, Suchindex, API-Keys (nur als Hash), MFA-Secrets und Git-Token
   (verschlüsselt).
2. **Datenordner** — `${DATA_ROOT}/app` mit `files/` (Inhalte der Dateien,
   benannt nach SHA-256), `repos/` (Bare-Repos `<id>.git`), `drops/`
   (Transfer) und der Kennungsdatei `.digitalbrain-instance`.
3. **`AUTH_SECRET`** aus den Stack-Variablen (Portainer). Ohne denselben
   Wert sind MFA-Secrets und Git-Token im Dump unlesbar (siehe unten).

`${DATA_ROOT}/postgres` (die Rohdateien der Datenbank) ist im laufenden
Betrieb nur mit einem Dateisystem-Snapshot konsistent — maßgeblich sind die
Dumps.

## Was der Stack selbst tut

| Dienst | Wann | Was |
|---|---|---|
| `backup-db` | bei jedem Stack-Start bzw. „Update the stack“, **vor** dem App-Container (und damit vor den Migrationen) | ein Dump |
| `backup-schedule` | dauerhaft; alle `BACKUP_EVERY_HOURS` Stunden (Standard 24, gezählt ab Stack-Start; `0` = aus) | ein Dump |

Beide schreiben `pg_dump --clean --if-exists --no-owner`, gzip-komprimiert,
erst als `.tmp` und dann umbenannt (ein abgebrochener Dump hinterlässt
keine halbe `.sql.gz`). Nach jedem erfolgreichen Dump werden Dumps gelöscht,
die älter als `BACKUP_KEEP_DAYS` (Standard 30) Tage sind. Schlägt der Dump
von `backup-db` fehl (z. B. Platte voll), startet die App nicht — Absicht:
keine Migration ohne Sicherung. Log: `docker logs <stack>-backup-db-1`.

Einen Dump sofort auslösen:

```sh
docker start -a <stack>-backup-db-1
```

Den Datenordner kopiert der Stack **nicht** (er läge auf demselben
Datenträger). Er gehört in die Sicherung des Hosts (Synology Hyper Backup,
restic, …): **`${DATA_ROOT}/backups` und `${DATA_ROOT}/app` gemeinsam**,
mit Versionierung, zeitlich **nach** dem Dump (z. B. Dump alle 24 h ab
Start, Host-Sicherung täglich nachts). `AUTH_SECRET` und die übrigen
Stack-Variablen getrennt aufbewahren (Passwortmanager).

## Reihenfolge und Zusammenpassen

Datenordner und Dump sollten vom **selben oder späteren** Zeitpunkt stammen
als der Dump — nie umgekehrt:

| Lage | Folge |
|---|---|
| Datenordner neuer als der Dump | Dateien/Repos ohne Datenbankzeile — harmlos; der Aufräumlauf des Workers entfernt sie (Inhalte und Transfer-Dateien ab 1 h, Repos ab 10 min Alter) |
| Datenordner älter als der Dump | Zeilen ohne Datei: Download antwortet mit Fehler, ein Repo ohne Verzeichnis lässt sich nicht öffnen/klonen. Datei aus einer neueren Sicherung holen oder Eintrag löschen |

Der Aufräumlauf arbeitet nur, wenn die Kennungsdatei
`${DATA_ROOT}/app/.digitalbrain-instance` zur Kennung in der Datenbank
passt (`InstanceSetting` `instance.id`). Dump und Datenordner aus derselben
Sicherung passen immer. Passt es nicht (z. B. Datenordner einer anderen
Instanz), räumt der Worker nichts auf und schreibt den Grund ins Log; gehören
beide wirklich zusammen, die Datei löschen — der nächste Lauf legt sie neu
an.

## Wiederherstellen

Beispiel für Stack `digitalbrain`, `DATA_ROOT=/volume1/docker/digitalbrain`,
per SSH als root auf dem Host. Geht genauso auf einem frisch eingerichteten
Host: zuerst den Stack wie in [portainer.md](portainer.md) anlegen und einmal
starten (legt Datenbank und Ordner an), `postgres/` **nicht** aus der
Sicherung zurückholen, sondern den Dump einspielen.

Vorher aus der Host-Sicherung den gewünschten Dump und den Ordner `app/`
derselben Version holen, z. B. nach `/volume1/restore/digitalbrain/`.

```sh
# 1. App und Worker anhalten (die Datenbank läuft weiter)
docker stop digitalbrain-worker-1 digitalbrain-app-1

# 2. Datenbank leeren und Dump einspielen. Der Dump legt auch die
#    Erweiterung "vector" wieder an (der Datenbank-Benutzer des Stacks darf das).
docker exec digitalbrain-db-1 psql -U digitalbrain -d postgres \
  -c 'DROP DATABASE digitalbrain WITH (FORCE);' -c 'CREATE DATABASE digitalbrain;'
gunzip -c /volume1/restore/digitalbrain/db_2026-11-28_030000.sql.gz \
  | docker exec -i digitalbrain-db-1 psql -U digitalbrain -d digitalbrain -v ON_ERROR_STOP=1 -q > /dev/null

# 3. Datenordner zurückkopieren (ersetzt den aktuellen)
rsync -a --delete /volume1/restore/digitalbrain/app/ /volume1/docker/digitalbrain/app/

# 4. Wieder starten — Portainer: Stacks → digitalbrain → "Update the stack".
#    Das lässt init laufen (übereignet die Dateien uid 1000), sichert den
#    eingespielten Stand, startet die App (holt ggf. neuere Migrationen nach)
#    und danach den Worker. Ohne Portainer:
#    docker start -a digitalbrain-init-1 && docker start digitalbrain-app-1 digitalbrain-worker-1
```

Danach `curl http://127.0.0.1:3080/api/health` → `{"status":"ok",…}`,
anmelden, einige Dateien öffnen, ein Repo klonen. Sitzungen und API-Keys
aus dem Dump gelten weiter.

Benutzer, Datenbankname und Container-Namen ggf. an die eigenen
Stack-Variablen (`POSTGRES_USER`, `POSTGRES_DB`) und den Stack-Namen
anpassen.

## `AUTH_SECRET` geändert oder verloren

Aus `AUTH_SECRET` werden die Schlüssel abgeleitet, mit denen MFA-Secrets
(Zweck `mfa.totp`) und Zugriffstoken privater Git-Spiegel (`git.token`)
verschlüsselt sind (`lib/crypto/secret-box.ts`). Mit einem anderen Wert:

- **MFA:** TOTP-Codes lassen sich nicht mehr prüfen (Fehler bei der
  Anmeldung). Wiederherstellungscodes sind nur als Hash gespeichert und
  funktionieren weiter. Ein Admin setzt unter „Verwaltung“ die MFA der
  betroffenen Nutzer zurück; sie richten sie danach neu ein. Trifft es den
  einzigen Admin und hat er keine Wiederherstellungscodes mehr, per SQL
  zurücksetzen:
  ```sh
  docker exec digitalbrain-db-1 psql -U digitalbrain -d digitalbrain -c \
    "UPDATE \"User\" SET \"totpSecretEnc\"=NULL, \"totpEnabledAt\"=NULL, \"totpLastStep\"=NULL WHERE email='admin@example.de'; \
     DELETE FROM \"RecoveryCode\" WHERE \"userId\" IN (SELECT id FROM \"User\" WHERE email='admin@example.de');"
  ```
- **Git-Spiegel mit Token:** jeder Abruf scheitert (Fehlermeldung am Repo);
  Token in den Repo-Einstellungen neu eintragen.
- Nicht betroffen: Sitzungen (in der Datenbank), API-Keys (Hash),
  Dateien, Repos, Notizen.

## Geprüft

Am 28.11.2026 lokal mit dem Produktions-Image durchgespielt: Stack
gestartet, Notiz und Datei angelegt, Dump per `docker start -a
…-backup-db-1`, Datenbank gelöscht und leer neu angelegt, Dateiinhalte
gelöscht, Dump eingespielt (inkl. `vector`), Datenordner zurückkopiert,
`docker compose up -d` → App gesund, Notiz und Datei (Inhalt identisch)
wieder da, Aufräumlauf erkennt den Datenordner als zugehörig und löscht
nichts.
