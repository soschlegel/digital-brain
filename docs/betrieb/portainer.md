# Installation mit Portainer

Schritt für Schritt vom leeren Host bis zur laufenden Instanz. Der Stack
besteht nur aus dauerhaft laufenden Diensten: `db` (Postgres + pgvector),
`backup` (Datenbank-Dumps), `app` (Web, Git, WebSocket), `worker`
(Indexierung, Spiegel, Aufräumen). Alle Daten liegen unter **einem**
Host-Ordner `DATA_ROOT`.

## 1. Image öffentlich stellen (einmalig)

GitHub Actions (`.github/workflows/images.yml`) baut bei jedem Push auf
`main` das Image `ghcr.io/<owner>/digital-brain` (Tags `latest`,
`sha-<7 Zeichen>`, bei Git-Tags `v*` zusätzlich die Version). Neue Pakete
sind auf ghcr.io privat. Entweder

- GitHub → Profil → **Packages** → `digital-brain` → **Package settings** →
  „Change visibility“ → **Public**, oder
- in Portainer unter **Registries** ghcr.io mit einem Personal Access Token
  (`read:packages`) eintragen.

## 2. OAuth-Apps anlegen

Ausführlich, mit allen übrigen Tokens und Zugangsdaten an einer Stelle:
[zugangsdaten.md](zugangsdaten.md).

Angemeldet wird nur über GitHub und/oder Google (mindestens einer). Als
`PUBLIC_URL` gilt genau die Adresse im Browser, z. B.
`https://brain.example.de`.

- **GitHub:** Settings → Developer settings → OAuth Apps → New OAuth App.
  Homepage URL = `PUBLIC_URL`, **Authorization callback URL** =
  `<PUBLIC_URL>/api/auth/callback/github`. Client ID → `AUTH_GITHUB_ID`,
  neues Client Secret → `AUTH_GITHUB_SECRET`.
- **Google:** Google Cloud Console → APIs & Dienste → Anmeldedaten →
  OAuth-Client-ID (Webanwendung). **Autorisierte Weiterleitungs-URI** =
  `<PUBLIC_URL>/api/auth/callback/google`. Client-ID → `AUTH_GOOGLE_ID`,
  Clientschlüssel → `AUTH_GOOGLE_SECRET`. Der OAuth-Zustimmungsbildschirm
  braucht nur die Standardbereiche (E-Mail, Profil).

Die Anmeldeseite zeigt nur Anbieter, deren `…_ID` gesetzt ist.

## 3. Host vorbereiten

Nur den Datenordner anlegen, z. B. `/volume1/docker/digitalbrain` — die
Unterordner `postgres/`, `app/`, `backups/` legen die Dienste selbst an
(`db` über `PGDATA`, `app`/`worker` beim Start als root, danach laufen sie
als uid 1000; `backup` legt `backups/` an).

## 4. Stack anlegen

Portainer → **Stacks** → **Add stack** → **Repository**:

- Repository URL: das GitHub-Repository, Reference `refs/heads/main`,
  Compose path `docker-compose.yml`.
- Optional „Automatic updates“ (Polling oder Webhook) — dann zieht Portainer
  neue Stände selbst; „Re-pull image“ einschalten, damit `latest` neu
  geladen wird.
- **Environment variables** (Vorlage mit Erklärungen: `stack.env.example`):

| Variable | Pflicht | Hinweis |
|---|---|---|
| `DATA_ROOT` | ja | absoluter Host-Pfad aus Schritt 3 |
| `POSTGRES_PASSWORD` | ja | `openssl rand -hex 32` |
| `AUTH_SECRET` | ja | `openssl rand -base64 32` — **nie ändern**, sicher aufbewahren (verschlüsselt MFA-Secrets und Git-Token) |
| `PUBLIC_URL` | ja | genau die Adresse im Browser |
| `INITIAL_ADMIN_EMAIL` | ja beim ersten Start | wird Admin |
| `AUTH_GITHUB_ID`/`_SECRET`, `AUTH_GOOGLE_ID`/`_SECRET` | min. ein Anbieter | Schritt 2 |
| `APP_PORT` | nein | Standard 3080; ist der Port auf dem Host belegt, einen freien wählen (z. B. 3081) |
| `APP_BIND` | nein | Standard `127.0.0.1` (Proxy auf demselben Host); Proxy in einem Container → LAN-Adresse |
| `TRUST_PROXY` | bei Proxy: `1` | siehe Schritt 5 |
| `BACKUP_EVERY_HOURS`, `BACKUP_KEEP_DAYS` | nein | Standard 24 bzw. 30 |
| `MAX_UPLOAD_BYTES`, `MAX_DROP_BYTES`, `DROP_TTL_HOURS`, … | nein | Grenzen, siehe `stack.env.example` |
| `CSP_MODE` | nein | `enforce` (Standard), `report-only`, `off` — Not-Schalter |

**Deploy the stack.** Reihenfolge beim Start: `db` → `backup` (erster
Dump; gesund, sobald er gelang) → `app` (Migrationen, Admin, Server;
gesund nach `/api/health`) → `worker`. Am Ende sind alle vier Container
grün („running/healthy“).

## 5. Reverse-Proxy

Die App lauscht auf `http://127.0.0.1:<APP_PORT>` (nur HTTP — TLS macht der
Proxy). Der Proxy muss

- **WebSocket** auf `/api/ws` durchreichen (Transfer, Live-Indexstatus),
- **große Anfragen** erlauben: Uploads unter `/api/files` und `/api/drops`
  bis `MAX_UPLOAD_BYTES`/`MAX_DROP_BYTES` (Standard 100 MB), Git-Pushes
  unter `/git/` bis `GIT_MAX_PUSH_BYTES` (Standard 2 GiB) und lange
  Laufzeiten (bis 1 h),
- den `Host` erhalten (die App prüft den `Origin` von WebSocket und
  Formularen gegen `PUBLIC_URL` bzw. den Host),
- `X-Forwarded-For` setzen. Dann in den Stack-Variablen **`TRUST_PROXY=1`**
  setzen: Begrenzungen (Anmeldung, Git-Fehlversuche, Suche, Uploads)
  zählen dann je Client statt je Proxy. Ohne Proxy leer lassen — sonst
  könnte jeder Client seine Adresse frei angeben. (Früher hieß die
  Variable `GIT_TRUST_PROXY`; sie wirkt weiter.)

**Caddy** (auf demselben Host):

```caddy
brain.example.de {
    reverse_proxy 127.0.0.1:3081
}
```

Das Ziel ist **http** (`127.0.0.1:<APP_PORT>`, ohne `https://`). WebSocket
reicht Caddy automatisch durch, `X-Forwarded-For` und `Host` ebenfalls.
Caddy begrenzt die Größe von Anfragen standardmäßig nicht; wer
`request_body { max_size … }` setzt, muss Uploads und Git-Pushes
berücksichtigen (z. B. `max_size 2GB`).

Mit https über Caddy ist die App auch **installierbar** (Handy:
Home-Bildschirm, unter Android im Teilen-Menü) — Service Worker und
Manifest brauchen keine weitere Einstellung
([komponenten/mobil-pwa.md](../komponenten/mobil-pwa.md)).

**nginx** und **Synology**: Beispiele in
[../komponenten/betrieb.md](../komponenten/betrieb.md) (Abschnitt
Reverse-Proxy); für `/git/` zusätzlich `client_max_body_size 0;` und
`proxy_request_buffering off;`.

## 6. Erster Start und erster Admin

1. `https://<PUBLIC_URL>` öffnen → Anmeldung mit GitHub/Google über die
   Adresse aus `INITIAL_ADMIN_EMAIL` (sie muss beim Anbieter die
   bestätigte E-Mail sein).
2. Unter **Verwaltung** weitere Nutzer per E-Mail einladen — anmelden
   kann sich nur, wer eingeladen ist.
3. Gesundheit: `curl http://127.0.0.1:<APP_PORT>/api/health` →
   `{"status":"ok","db":"ok","dataDir":"ok"}`.

## 7. MFA einschalten

Jeder Nutzer: **Einstellungen → Sicherheit → MFA einrichten** (QR-Code mit
einer Authenticator-App scannen, Code bestätigen, die 10
Wiederherstellungscodes sicher ablegen). Als Admin danach unter
**Verwaltung** „MFA für alle Pflicht“ einschalten (geht nur, wenn der Admin
selbst MFA hat). Einzelne Nutzer setzt der Admin dort zurück. MFA gilt nicht
für API-Keys (MCP, Git).

## 8. Aktualisieren

Neuer Stand auf `main` → GitHub Actions baut `latest` → in Portainer den
Stack **„Pull and redeploy“** (bzw. automatisch). Vor dem Start der neuen
App: Stehen Migrationen an, fordert die App beim Dienst `backup` einen Dump
an und wartet darauf (`BACKUP_BEFORE_MIGRATE`, Standard an); erst dann
migriert sie. Schlägt die Migration fehl, startet die App nicht (Log von
`app`) — die alten Daten bleiben unverändert, der Dump liegt unter
`backups/`.

### Automatisch aktualisieren (Branch `deploy`)

Der Image-Bau auf GitHub setzt nach jedem erfolgreichen Lauf den Branch
`deploy` auf den gebauten Commit. Beobachtet Portainer diesen Branch, kommt
jedes Release ohne Handgriff an:

1. Portainer → Stack → **Repository reference** auf `refs/heads/deploy`
   umstellen.
2. **„GitOps updates“** einschalten: Mechanismus **Polling**, Intervall
   `5m`, **„Re-pull image“** an, **„Force redeployment“** aus.
3. Speichern. Ab dann: Merge nach `main` → Bau (einige Minuten) → `deploy`
   rückt nach → Portainer bemerkt es beim nächsten Abruf, lädt das Image
   neu und startet den Stack (ein bis zwei Minuten Unterbrechung).

**Warum `deploy` statt `main`:** Auf `main` sähe Portainer den neuen Commit
sofort, während das Image noch baut, und lüde das alte `latest` erneut.
`deploy` rückt erst nach, wenn das Image fertig ist; Compose-Datei und Image
passen so immer zusammen. „Force redeployment“ bleibt aus, sonst startet
der Stack bei jedem Abruf neu. Ein Webhook ist nicht nötig und setzte
voraus, dass GitHub Portainer aus dem Internet erreicht.

Den Branch `deploy` gibt es ab dem ersten Bau nach Einführung dieses
Abschnitts. Wer weiter von Hand aktualisiert, lässt die Reference auf
`refs/heads/main`.

### Am Handy aktualisieren (kürzester Weg)

Portainer ist auf kleinen Bildschirmen mühsam; diese Folge kommt mit wenigen
Tipps aus. Die Beschriftungen können je nach Portainer-Version leicht
abweichen.

1. Einmalig: die Seite des Stacks als Lesezeichen bzw. auf den Startbildschirm
   legen (Stacks → `digital-brain`). Das erspart die Navigation.
2. Lesezeichen öffnen, ganz nach unten zum Abschnitt
   **„Redeploy from git repository“** blättern (Querformat hilft).
3. **„Pull and redeploy“** antippen.
4. Im Dialog **„Re-pull image“** einschalten (sonst bleibt das alte Image) und
   mit **„Update“** bestätigen.
5. Zurück zur Stack-Seite: Nach ein bis zwei Minuten sollten `db`, `backup`,
   `app` und `worker` laufen.

Variablen muss man dabei nicht anfassen. Erst aktualisieren, wenn der
Image-Bau auf GitHub fertig ist (Reiter „Actions“ im Repository, grüner
Haken) — vorher lädt Portainer noch das alte Image.

**Umstieg von älteren Stacks** (mit den Einmal-Diensten `init`,
`backup-db`, `backup-schedule`): einfach aktualisieren. Datenbank
(`${DATA_ROOT}/postgres`) und Datenordner (`${DATA_ROOT}/app`) bleiben an
ihrem Platz. Bleibt ein beendeter Container eines alten Dienstes in der
Liste stehen, ihn einmal löschen bzw. beim Aktualisieren „Prune services“
einschalten.

## 9. Sichern und Wiederherstellen

Siehe [sicherung.md](sicherung.md): Dumps unter `${DATA_ROOT}/backups`,
dazu `${DATA_ROOT}/app` und `AUTH_SECRET` in die Sicherung des Hosts.

## 10. Fehlersuche

| Symptom | Ursache / Abhilfe |
|---|---|
| `app` startet nicht, Log „uid 1000 kann nicht … schreiben“ | ACLs des freigegebenen Ordners (Synology) oder Netzlaufwerk ohne `chown`: Ordner `DATA_ROOT` einem Benutzer mit uid 1000 schreibbar machen bzw. ACLs entfernen |
| `app` wartet lange, Log „Sicherung angefordert“ | Dienst `backup` prüfen (`docker logs <stack>-backup-1`); notfalls `BACKUP_BEFORE_MIGRATE=false` |
| `app` „Migration fehlgeschlagen“ | Log von `app` lesen; Dump unter `backups/` vorhanden; ggf. `RUN_MIGRATIONS=false` nur zur Fehlersuche |
| `backup` bleibt ungesund | Datenbank erreichbar? Platz auf dem Datenträger? Log von `backup` |
| Port belegt beim Start | `APP_PORT` auf einen freien Port setzen, Proxy-Ziel anpassen |
| Anmeldung „Zugriff verweigert“ | E-Mail nicht eingeladen oder beim Anbieter nicht bestätigt; Callback-URL beim Anbieter prüfen (genau `PUBLIC_URL`) |
| Transfer zeigt „Getrennt“ | Proxy reicht WebSocket `/api/ws` nicht durch oder ändert den `Host` |
| Git-Push bricht ab (413, „RPC failed“) | Body-Limit/Puffern des Proxys für `/git/` |
| „502 Bad Gateway“ beim Hochladen oder beim Teilen vom Handy (Text geht, Fotos nicht) | Body-Limit des Proxys zu klein: Caddy meldet eine überschrittene Größe je nach Version als 502 statt 413. Limit für diese Adresse anheben (mindestens `MAX_UPLOAD_BYTES`, für Git-Pushes mehr) |
| Seiten laden, aber Funktionen fehlen | Browser-Konsole auf CSP-Meldungen prüfen; als Not-Schalter `CSP_MODE=report-only` |
| Viele 429 „Zu viele Anfragen“ | hinter Proxy ohne `TRUST_PROXY` teilen sich alle Nutzer einen Zähler → `TRUST_PROXY=1` |
| Worker-Log „Datenordner gehört zu einer anderen Datenbank“ | Datenordner und Datenbank passen nicht zusammen ([sicherung.md](sicherung.md)) |
