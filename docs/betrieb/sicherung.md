# Sichern und Wiederherstellen

Eine vollständige Sicherung besteht aus **drei** Teilen, die zusammengehören:

1. **Datenbank-Dump** — `${DATA_ROOT}/backups/db_<Datum>_<Zeit>.sql.gz`
   (Zeit in UTC). Enthält Nutzer, Projekte, Notizen, Grafiken, Metadaten der
   Dateien, Suchindex, API-Keys (nur als Hash), MFA-Secrets, Git-Token und
   Adressen aktiver öffentlicher Teilen-Links (verschlüsselt).
2. **Datenordner** — `${DATA_ROOT}/app` mit `files/` (Inhalte der Dateien,
   benannt nach SHA-256), `repos/` (Bare-Repos `<id>.git`), `drops/`
   (Transfer) und der Kennungsdatei `.digitalbrain-instance`.
3. **`AUTH_SECRET`** aus den Stack-Variablen (Portainer). Ohne denselben
   Wert sind MFA-Secrets, Git-Token und gespeicherte Teilen-Adressen im Dump
   unlesbar (siehe unten). Umgekehrt gilt: **Dump plus `AUTH_SECRET`
   verraten die Adressen aller aktiven öffentlichen Teilen-Links** — beides
   getrennt und nur für Berechtigte zugänglich aufbewahren.

`${DATA_ROOT}/postgres` (die Rohdateien der Datenbank) ist im laufenden
Betrieb nur mit einem Dateisystem-Snapshot konsistent — maßgeblich sind die
Dumps.

## Was der Stack selbst tut

Der Dienst `backup` läuft dauerhaft (keine Einmal-Container) und dumpt

| Wann | Hinweis |
|---|---|
| beim Start des Dienstes | erst danach gilt er als gesund und die App startet |
| vor jeder Migration | stehen Migrationen an, legt die App `${DATA_ROOT}/app/.backup/request-*` an und wartet (höchstens `BACKUP_WAIT_SECONDS`, Standard 900 s, siehe [variablen.md](variablen.md#feinabstimmung)), bis `backup` den Dump bestätigt; scheitert er, startet die App nicht. `BACKUP_BEFORE_MIGRATE=false` schaltet das ab. Läuft kein `backup` (sein Lebenszeichen `.backup/alive` ist älter als 2 min), migriert die App mit Hinweis ohne Dump |
| alle `BACKUP_EVERY_HOURS` Stunden | Standard 24, gezählt ab Dienststart; `0` = nur Start und Anforderungen |

Jeder Dump ist `pg_dump --clean --if-exists --no-owner`, gzip-komprimiert,
erst als `.tmp` geschrieben und dann umbenannt (ein abgebrochener Dump
hinterlässt keine halbe `.sql.gz`). Nach jedem erfolgreichen Dump werden
Dumps gelöscht, die älter als `BACKUP_KEEP_DAYS` (Standard 30) Tage sind.
Scheitert der erste Dump, versucht der Dienst es jede Minute erneut und
bleibt bis dahin ungesund (die App startet nicht). Log:
`docker logs <stack>-backup-1`. SIGTERM beendet ihn sofort.

Einen Dump sofort auslösen (innerhalb von 5 s):

```sh
docker exec <stack>-backup-1 touch /srv/data/app/.backup/request-hand
```

Ohne SSH geht das in Portainer: **Containers** → `<stack>-backup-1` →
**Console** → **Connect**, dann denselben `touch`-Befehl eingeben. Im Log
des Dienstes erscheinen „Sicherung angefordert (request-hand)“ und
„Datenbank gesichert (… Bytes)“.

Vorhandene Dumps ansehen (auf dem Host):

```sh
ls -lh /volume1/docker/digitalbrain/backups/
```

Den Datenordner kopiert der Stack **nicht** (er läge auf demselben
Datenträger). Er gehört in die Sicherung des Hosts (Synology Hyper Backup,
restic, …): **`${DATA_ROOT}/backups` und `${DATA_ROOT}/app` gemeinsam**,
mit Versionierung, zeitlich **nach** dem Dump (z. B. Dump alle 24 h ab
Start, Host-Sicherung täglich nachts). `AUTH_SECRET` und die übrigen
Stack-Variablen getrennt aufbewahren (Passwortmanager).

Ausnehmen kannst du `${DATA_ROOT}/app/models/` (Whisper-Modelle der
Transkription, bis rund 0,5 GB je Modell — jederzeit über die
Administration neu ladbar) und `${DATA_ROOT}/app/transkription/`
und `${DATA_ROOT}/app/texterkennung/` (Arbeitsdateien laufender
Transkriptionen und Texterkennungen). Transkripte selbst liegen in
der Datenbank und sind im Dump ([transkription.md](transkription.md)).

## Export ist keine Sicherung

Der **Export als ZIP** (Übersicht eines Projekts oder Topics, siehe
[../komponenten/export.md](../komponenten/export.md)) ist für Menschen
gedacht: Notizen, Dateien, Links und Grafiken eines Orts, lesbar ohne die
App. Er ersetzt die Sicherung **nicht** — es fehlen ältere Versionen,
Git-Repositories, Mitglieder und Rechte, Nutzer, API-Keys, Einstellungen,
der Suchindex und alles, was die exportierende Person nicht lesen darf.
Zurückspielen lässt sich ein Export nicht. Für die Instanz gilt allein
Dump + Datenordner + `AUTH_SECRET`.

Dasselbe gilt für die **Sicherung nach GitHub**
([../komponenten/github-sicherung.md](../komponenten/github-sicherung.md)):
Sie legt denselben Inhalt wie der Export als Commit-Verlauf in einem
privaten GitHub-Repo ab — eine zusätzliche Kopie außer Haus für einzelne
Projekte oder Topics, ohne Rückweg in die App. Der Ordner
`DATA_DIR/github-sicherung/` ist nur während eines Laufs gefüllt und muss
nicht gesichert werden.

## Reihenfolge und Zusammenpassen

Der Datenordner sollte vom **selben oder einem späteren** Zeitpunkt stammen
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
#    Erweiterungen "vector" und "pg_trgm" wieder an (der Datenbank-Benutzer
#    des Stacks darf das).
docker exec digitalbrain-db-1 psql -U digitalbrain -d postgres \
  -c 'DROP DATABASE digitalbrain WITH (FORCE);' -c 'CREATE DATABASE digitalbrain;'
gunzip -c /volume1/restore/digitalbrain/db_2026-11-28_030000.sql.gz \
  | docker exec -i digitalbrain-db-1 psql -U digitalbrain -d digitalbrain -v ON_ERROR_STOP=1 -q > /dev/null

# 3. Datenordner zurückkopieren (ersetzt den aktuellen)
rsync -a --delete /volume1/restore/digitalbrain/app/ /volume1/docker/digitalbrain/app/

# 4. Wieder starten. Die App übereignet beim Start die zurückkopierten
#    Dateien uid 1000, fordert vor ggf. nötigen Migrationen einen Dump an
#    und migriert; danach der Worker:
docker start digitalbrain-app-1 digitalbrain-worker-1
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
  funktionieren weiter. Ein Admin setzt unter „Verwaltung → Benutzerverwaltung“ die MFA der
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
- **Posteingang:** Die IMAP-Passwörter (`mail.imap`) sind nicht mehr lesbar;
  die App meldet das im Posteingang. Jede Person gibt ihr Passwort unter
  „Einstellungen → Posteingang“ neu ein.
- **Push-Erinnerungen:** Der private VAPID-Schlüssel (`push.vapid`) ist
  unlesbar. Die App legt beim nächsten Bedarf ein neues Schlüsselpaar an und
  löscht alle Push-Abos; jede Person schaltet unter **Einstellungen →
  Erinnerungen** Push auf ihren Geräten neu ein.
- **Öffentliche Teilen-Links:** Die Links selbst gelten weiter (gesucht wird
  über einen Hash). Nur die gespeicherten Adressen (`share.token`) sind nicht
  mehr lesbar; unter **Freigaben** steht dann ein Hinweis statt der Adresse.
  Wer eine Adresse braucht, legt am Inhalt einen neuen Link an und widerruft
  den alten.
- Nicht betroffen: Sitzungen (in der Datenbank), API-Keys (Hash),
  Dateien, Repos, Notizen.

## Geprüft

Am 28.11.2026 lokal mit dem Produktions-Image durchgespielt (damals mit
dem Einmal-Dienst `backup-db`; Einspielen und Neustart sind gleich):
Stack gestartet, Notiz und Datei angelegt, Dump erzeugt, Datenbank gelöscht
und leer neu angelegt, Dateiinhalte gelöscht, Dump eingespielt (inkl.
`vector`), Datenordner zurückkopiert, Stack gestartet → App gesund, Notiz
und Datei (Inhalt identisch) wieder da, Aufräumlauf erkennt den
Datenordner als zugehörig und löscht nichts. Mit dem dauerhaften Dienst
`backup` geprüft: Dump beim Start, Dump auf Anforderung vor der Migration
(Umstieg vom alten Stack), sofortiges Beenden bei SIGTERM.
