# Installation mit Portainer

Schritt für Schritt vom leeren Host bis zur laufenden Instanz, danach
Aktualisieren. Beispieladresse ist `https://brain.example.de`, Beispielpfad
`/volume1/docker/digitalbrain` (Synology); beides durch die eigenen Werte
ersetzen.

Der Stack besteht nur aus dauerhaft laufenden Diensten:

| Dienst | Image | Aufgabe |
|---|---|---|
| `db` | `pgvector/pgvector:pg17` | Datenbank (Postgres mit pgvector; die Erweiterungen `vector` und `pg_trgm` — beide im Image — legen die Migrationen mit dem Stack-Benutzer `POSTGRES_USER` an, der im Postgres-Image Superuser ist), kein Port nach außen |
| `backup` | `pgvector/pgvector:pg17` | Datenbank-Dumps beim Start, regelmäßig und vor Migrationen |
| `app` | `ghcr.io/soschlegel/digital-brain` | Weboberfläche, API, MCP, Git über HTTPS, WebSocket |
| `worker` | dasselbe Image | Indexieren für die Suche, Spiegel abholen, Aufräumen |

Alle Daten liegen unter **einem** Host-Ordner `DATA_ROOT`:
`postgres/` (Datenbank), `app/` (Dateien, Repos, Transfer) und
`backups/` (Dumps).

```mermaid
flowchart LR
  P[Reverse-Proxy<br/>https://brain.example.de] --> A[app<br/>127.0.0.1:3080]
  A --> D[(db)]
  W[worker] --> D
  B[backup] --> D
  A --- F["DATA_ROOT/app"]
  W --- F
  B --- K["DATA_ROOT/backups"]
  D --- G["DATA_ROOT/postgres"]
```

Die Schritte im Überblick:

1. [Image erreichbar machen](#1-image-erreichbar-machen-einmalig) (einmalig)
2. [Anmeldung bei GitHub/Google einrichten](#2-anmeldung-einrichten)
3. [Werte vorbereiten](#3-werte-vorbereiten)
4. [Host vorbereiten](#4-host-vorbereiten)
5. [Stack in Portainer anlegen](#5-stack-in-portainer-anlegen)
6. [Reverse-Proxy einrichten](#6-reverse-proxy)
7. [Erster Start und erster Admin](#7-erster-start-und-erster-admin)
8. [Aktualisieren](#8-aktualisieren)

## 1. Image erreichbar machen (einmalig)

GitHub Actions (`.github/workflows/images.yml`) prüft bei jedem Push auf
`main` Typen, Lint und Tests (auch gegen eine Test-Datenbank; schlägt
etwas fehl, entsteht kein Image), baut dann das Image
`ghcr.io/<owner>/digital-brain` und legt es mit den Tags `latest` und
`sha-<7 Zeichen>` ab (bei Git-Tags `v*` zusätzlich die Version). Neue
Pakete sind auf ghcr.io zunächst privat. Zwei Wege:

- **Öffentlich stellen (einfach):** GitHub → Profil → **Packages** →
  `digital-brain` → **Package settings** → **Change visibility** →
  **Public**.
- **Privat lassen:** Personal Access Token mit `read:packages` anlegen und
  in Portainer unter **Registries** für `ghcr.io` eintragen
  (Benutzername = GitHub-Login, Passwort = Token). Details:
  [zugangsdaten.md](zugangsdaten.md#5-container-image-ghcrio).

Wer einen Fork betreibt, setzt im Stack `IMAGE_REPO` auf sein eigenes
Paket.

## 2. Anmeldung einrichten

Angemeldet wird nur über GitHub und/oder Google, mindestens einer muss
eingerichtet sein. Ausführlich mit allen Klickwegen:
[zugangsdaten.md](zugangsdaten.md). In Kürze:

- **GitHub:** Settings → Developer settings → OAuth Apps → **New OAuth
  App**. **Homepage URL** = `https://brain.example.de`, **Authorization
  callback URL** = `https://brain.example.de/api/auth/callback/github`.
  Client ID → `AUTH_GITHUB_ID`, neues Client Secret → `AUTH_GITHUB_SECRET`.
- **Google:** Google Cloud Console → APIs & Dienste → Anmeldedaten →
  OAuth-Client-ID (Webanwendung). **Autorisierte Weiterleitungs-URI** =
  `https://brain.example.de/api/auth/callback/google`. Client-ID →
  `AUTH_GOOGLE_ID`, Clientschlüssel → `AUTH_GOOGLE_SECRET`.

Die Anmeldeseite zeigt nur Anbieter, deren `…_ID` gesetzt ist.

## 3. Werte vorbereiten

Am besten in einem Passwortmanager sammeln. Erzeugen auf einem beliebigen
Rechner mit OpenSSL:

```sh
openssl rand -hex 32      # → POSTGRES_PASSWORD
openssl rand -base64 32   # → AUTH_SECRET
```

| Variable | Wert |
|---|---|
| `DATA_ROOT` | absoluter Pfad aus Schritt 4, z. B. `/volume1/docker/digitalbrain` |
| `POSTGRES_PASSWORD` | Ergebnis von `openssl rand -hex 32` |
| `AUTH_SECRET` | Ergebnis von `openssl rand -base64 32` — **nie ändern**, sicher aufbewahren |
| `PUBLIC_URL` | `https://brain.example.de` — **mit** `https://` |
| `INITIAL_ADMIN_EMAIL` | E-Mail-Adresse des ersten Admins (wie beim Anbieter bestätigt) |
| `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | aus Schritt 2 |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | aus Schritt 2 (oder leer, wenn nur GitHub) |
| `TRUST_PROXY` | `1`, wenn ein Reverse-Proxy davor steht (Normalfall) |
| `APP_PORT` | nur setzen, wenn 3080 auf dem Host belegt ist (z. B. `3081`) |

Alle weiteren Variablen sind optional. Die vollständige Liste mit
Standardwerten steht in [variablen.md](variablen.md), die Vorlage mit
Kommentaren in [`stack.env.example`](../../stack.env.example).

## 4. Host vorbereiten

Nur den Datenordner anlegen, zum Beispiel per SSH:

```sh
mkdir -p /volume1/docker/digitalbrain
```

Die Unterordner legen die Dienste selbst an: `postgres/` das
Postgres-Image (über `PGDATA`), `backups/` der Dienst `backup`, `app/` mit
`files/`, `repos/`, `drops/` die Dienste `app` und `worker` beim Start.
`app` und `worker` starten als root, übereignen den Ordner uid 1000 und
laufen danach als dieser Benutzer weiter. Auf einer Synology mit ACLs auf
dem freigegebenen Ordner kann das scheitern
([fehlersuche.md](fehlersuche.md#datenordner-und-rechte)).

## 5. Stack in Portainer anlegen

Die Beschriftungen stammen aus Portainer CE 2.4x und können in anderen
Versionen leicht abweichen.

1. Portainer öffnen, die Umgebung wählen (meist **local**).
2. Links **Stacks** → **Add stack**.
3. **Name:** `digitalbrain` (Kleinbuchstaben, Ziffern, `-` und `_`). Der
   Name bestimmt die Namen der Container (`digitalbrain-app-1` …).
4. **Build method:** **Repository**.
5. Angaben zum Git-Repository:
   - **Repository URL:** die Adresse des GitHub-Repositorys
     (`https://github.com/<owner>/digital-brain`).
   - **Repository reference:** `refs/heads/deploy` (empfohlen, siehe
     [Automatisch aktualisieren](#automatisch-aktualisieren-branch-deploy))
     oder `refs/heads/main`.
   - **Compose path:** `docker-compose.yml`.
   - **Authentication:** aus (das Repository ist öffentlich).
6. **GitOps updates:** einschalten, wenn neue Releases von selbst kommen
   sollen — Einstellungen wie in
   [Automatisch aktualisieren](#automatisch-aktualisieren-branch-deploy).
   Sonst aus lassen und von Hand aktualisieren.
7. **Environment variables:** die Werte aus Schritt 3 eintragen — einzeln
   oder auf einmal im Textmodus (**Advanced mode**, eine Zeile `NAME=wert`
   je Variable). Eine ausgefüllte Kopie von `stack.env.example` lässt sich
   dort auch als Datei laden.
8. Ganz unten **Deploy the stack**.

Portainer klont das Repository, lädt die Images und startet die Dienste in
dieser Reihenfolge:

1. `db` — gesund, sobald Postgres antwortet.
2. `backup` — legt den ersten Dump an und wird erst dann gesund.
3. `app` — wartet auf die Datenbank, wendet die Migrationen an, legt den
   Admin aus `INITIAL_ADMIN_EMAIL` an und startet den Server. Gesund,
   sobald `/api/health` antwortet (beim ersten Mal kann das einige Minuten
   dauern).
4. `worker` — startet, wenn `app` gesund ist.

Am Ende stehen alle vier Container auf **running** bzw. **healthy**. Die
Stack-Seite zeigt die Container mit Status; über das Symbol für Logs sieht
man, was gerade passiert.

## 6. Reverse-Proxy

Die App lauscht auf dem Host unter `http://127.0.0.1:3080` (nur HTTP). Ein
Reverse-Proxy macht daraus `https://brain.example.de`. Der kürzeste
Eintrag für Caddy auf demselben Host:

```caddy
brain.example.de {
    reverse_proxy 127.0.0.1:3080
}
```

Danach im Stack `TRUST_PROXY=1` setzen. Was der Proxy sonst noch können
muss (WebSocket, große Uploads, Git-Pushes), Beispiele für nginx, Synology
und Traefik, Caddy in Docker und die Bedeutung von `TRUST_PROXY`,
`APP_PORT` und `APP_BIND`: [reverse-proxy.md](reverse-proxy.md).

Mit https über den Proxy ist die App auch **installierbar** (Handy:
Home-Bildschirm, unter Android im Teilen-Menü); Service Worker und
Manifest brauchen keine weitere Einstellung
([komponenten/mobil-pwa.md](../komponenten/mobil-pwa.md)).

## 7. Erster Start und erster Admin

1. Auf dem Host prüfen: `curl -s http://127.0.0.1:3080/api/health` →
   `{"status":"ok","db":"ok","dataDir":"ok"}`.
2. `https://brain.example.de` im Browser öffnen und **Mit GitHub
   anmelden** bzw. **Mit Google anmelden** wählen — mit dem Konto, dessen
   bestätigte E-Mail in `INITIAL_ADMIN_EMAIL` steht.
3. Unter **Verwaltung → Benutzerverwaltung** weitere Personen einladen (E-Mail-Adresse ihres
   GitHub- bzw. Google-Kontos). Anmelden kann sich nur, wer eingeladen ist.
4. **Zwei-Faktor-Anmeldung:** unter **Einstellungen → Sicherheit** selbst
   einrichten (**Einrichtung starten**, QR-Code mit einer
   Authenticator-App scannen, Code bestätigen, die zehn
   Wiederherstellungscodes sicher ablegen). Danach unter
   **Verwaltung → Administration** den Schalter **Zwei-Faktor-Anmeldung (MFA)
   für alle Pflicht** einschalten (speichert sofort, fragt vorher nach) — das
   geht nur, wenn man selbst MFA hat. Einzelne Nutzer setzt der Admin unter
   **Verwaltung → Benutzerverwaltung** zurück. MFA gilt nicht für
   API-Keys (MCP, Git).
5. Optional: Adresse des claude.ai-Connectors unter **Verwaltung**
   eintragen ([claude-connector.md](claude-connector.md)).
6. Sicherung des Hosts einrichten: `${DATA_ROOT}/backups` und
   `${DATA_ROOT}/app`, dazu `AUTH_SECRET` getrennt aufbewahren
   ([sicherung.md](sicherung.md)).

Klappt etwas nicht: [fehlersuche.md](fehlersuche.md).

## 8. Aktualisieren

Ein neuer Stand auf `main` lässt GitHub Actions ein neues Image `latest`
bauen (einige Minuten). Danach muss Portainer das Image neu laden und den
Stack neu starten — von Hand oder automatisch.

Vor dem Start der neuen App gilt: Stehen Migrationen an, fordert die App
beim Dienst `backup` einen Dump an und wartet darauf
(`BACKUP_BEFORE_MIGRATE`, Standard an); erst dann migriert sie. Schlägt die
Migration fehl, startet die App nicht (Log von `app`). Die alten Daten
bleiben unverändert, der Dump liegt unter `backups/`. Variablen muss man
beim Aktualisieren nicht anfassen; was ein Release für den Betrieb
verlangt, steht in `CHANGELOG.md` und in der App unter **Neuigkeiten**
(Admins sehen dort die Hinweise „Für den Betrieb“).

### Wo die Knöpfe sind

In aktuellen Portainer-Versionen (Community Edition 2.4x) stehen oben auf
der Seite eines Git-Stacks die Knöpfe **Edit stack settings** und **Pull
and redeploy**. Einen Abschnitt „Redeploy from git repository“ gibt es dort
nicht mehr.

- **Pull and redeploy** holt den neuesten Stand des Repositorys und startet
  den Stack neu. Im Dialog **Re-pull image** einschalten, sonst bleibt das
  alte Image, und bestätigen.
- **Edit stack settings** öffnet die Git-Einstellungen:
  **Repository reference**, **GitOps updates** (mit **Mechanism**,
  **Fetch interval**, **Re-pull image**, **Force redeployment**) und die
  **Environment variables**.

> **Ältere Versionen:** Dort stehen dieselben Einstellungen weiter unten
> auf der Stack-Seite im Abschnitt **Redeploy from git repository**, mit
> dem Knopf **Pull and redeploy** darin. Die Beschriftungen können je nach
> Version leicht abweichen.

### Von Hand aktualisieren

1. Warten, bis der Bau auf GitHub fertig ist: im Repository der Reiter
   **Actions**, der Lauf „Images“ hat einen grünen Haken. Vorher lädt
   Portainer noch das alte Image.
2. Portainer → **Stacks** → `digitalbrain`.
3. **Pull and redeploy** → **Re-pull image** einschalten → bestätigen.
4. Nach ein bis zwei Minuten laufen `db`, `backup`, `app` und `worker`
   wieder. Der Worker darf laufende Jobs beim Herunterfahren bis zu einer
   Minute zu Ende bringen — in dieser Zeit **nicht** ein zweites Mal auf
   **Pull and redeploy** drücken
   ([fehlersuche.md](fehlersuche.md#start-und-aktualisieren)).

### Prüfen, ob das Update angekommen ist

In der App unter **Verwaltung → Laufende Version** (nur Admins) stehen
Version, Commit und Bauzeit des laufenden Images. Der Commit muss zum
letzten Stand auf `main` passen. Steht dort noch der alte, wurde das Image
nicht neu geladen ([fehlersuche.md](fehlersuche.md#start-und-aktualisieren)).

### Automatisch aktualisieren (Branch `deploy`)

Der Image-Bau auf GitHub setzt nach jedem erfolgreichen Lauf den Branch
`deploy` auf den gebauten Commit. Beobachtet Portainer diesen Branch, kommt
jedes Release ohne Handgriff an.

1. Portainer → **Stacks** → `digitalbrain` → **Edit stack settings**
   (ältere Versionen: Abschnitt **Redeploy from git repository**).
2. **Repository reference** auf `refs/heads/deploy` stellen.
3. **GitOps updates** einschalten:
   - **Mechanism:** **Polling**
   - **Fetch interval:** `5m`
   - **Re-pull image:** an
   - **Force redeployment:** aus
4. Speichern.

Ab dann: Merge nach `main` → Bau (einige Minuten) → `deploy` rückt nach →
Portainer bemerkt es beim nächsten Abruf, lädt das Image neu und startet
den Stack (ein bis zwei Minuten Unterbrechung).

**Warum `deploy` statt `main`:** Auf `main` sähe Portainer den neuen Commit
sofort, während das Image noch baut, und lüde das alte `latest` erneut.
`deploy` rückt erst nach, wenn das Image fertig ist; Compose-Datei und Image
passen so immer zusammen. **Force redeployment** bleibt aus, sonst startet
der Stack bei jedem Abruf neu. Ein Webhook ist nicht nötig und setzte
voraus, dass GitHub Portainer aus dem Internet erreicht.

Wer weiter von Hand aktualisiert, lässt GitOps updates aus; die Reference
darf dann `refs/heads/main` oder `refs/heads/deploy` sein.

### Am Handy aktualisieren

Portainer ist auf kleinen Bildschirmen mühsam; diese Folge kommt mit wenigen
Tipps aus.

1. Einmalig: die Seite des Stacks als Lesezeichen bzw. auf den
   Startbildschirm legen (**Stacks** → `digitalbrain`).
2. Prüfen, ob der Bau fertig ist: Repository auf GitHub → **Actions** →
   grüner Haken.
3. Lesezeichen öffnen, oben **Pull and redeploy** antippen (ältere
   Versionen: ganz nach unten zum Abschnitt **Redeploy from git
   repository** blättern, Querformat hilft).
4. Im Dialog **Re-pull image** einschalten und bestätigen.
5. Zurück zur Stack-Seite: Nach ein bis zwei Minuten sollten `db`,
   `backup`, `app` und `worker` laufen.

Mit dem Branch `deploy` und GitOps updates entfällt das ganz.

### Auf einen bestimmten Stand festlegen

Statt `latest` lässt sich ein fester Stand nutzen: `IMAGE_TAG` auf
`sha-<7 Zeichen>` des gewünschten Commits setzen (die Tags stehen auf
GitHub unter **Packages** → `digital-brain`). Zu einem älteren Stand nur
zurück, wenn seitdem keine Migration dazukam — die Datenbank wird nie
zurückmigriert; im Zweifel den Dump von vor dem Update einspielen
([sicherung.md](sicherung.md#wiederherstellen)).

### Umstieg von älteren Stacks

Ältere Stacks hatten Einmal-Dienste (`init`, `backup-db`,
`backup-schedule`). Einfach aktualisieren: Datenbank
(`${DATA_ROOT}/postgres`) und Datenordner (`${DATA_ROOT}/app`) bleiben an
ihrem Platz. Bleibt ein beendeter Container eines alten Dienstes in der
Liste stehen, ihn einmal löschen bzw. beim Aktualisieren **Prune services**
einschalten.

## 9. Sichern und Wiederherstellen

Siehe [sicherung.md](sicherung.md): Dumps unter `${DATA_ROOT}/backups`,
dazu `${DATA_ROOT}/app` und `AUTH_SECRET` in die Sicherung des Hosts.

## 10. Fehlersuche

Alle bekannten Fehlerbilder mit Ursache und Abhilfe, Logs und
Gesundheitsprüfung: [fehlersuche.md](fehlersuche.md).
