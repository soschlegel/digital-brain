# Reverse-Proxy

Die App spricht nur HTTP. Verschlüsselung (TLS), das Zertifikat und die
öffentliche Adresse übernimmt ein Reverse-Proxy davor, zum Beispiel Caddy,
nginx, Traefik oder der Reverse-Proxy einer Synology. Diese Seite erklärt,
was der Proxy durchlassen muss, wie die Variablen `PUBLIC_URL`, `APP_PORT`,
`APP_BIND` und `TRUST_PROXY` dazu passen, und gibt fertige Beispiele.

```mermaid
flowchart LR
  B[Browser, Handy, Git, KI-Assistent] -- "https://brain.example.de" --> P[Reverse-Proxy<br/>TLS, Zertifikat]
  P -- "http://127.0.0.1:3080" --> A[Dienst app<br/>Port 3000 im Container]
  A --- D[(db)]
  W[Dienst worker] --- D
```

## Was der Proxy können muss

| Anforderung | Wofür | Was passiert sonst |
|---|---|---|
| Ziel `http://<APP_BIND>:<APP_PORT>` (ohne `https://`) | Die App lauscht nur auf HTTP. | 502 Bad Gateway. |
| **WebSocket** auf `/api/ws` durchreichen | Transfer in Echtzeit, Live-Indexstatus, Live-Aktualisierung der Listen | Die App funktioniert weiter, Transfer zeigt „Getrennt – neuer Versuch läuft“, neue Einträge erscheinen erst nach Neuladen. |
| **Große Anfragen** erlauben | Uploads (`/api/files`, `/api/drops`, `/api/teilen`, Upload-Adressen für KI-Assistenten `/api/mcp/upload/…`) bis `MAX_UPLOAD_BYTES` bzw. `MAX_DROP_BYTES` (Standard 100 MB), MCP (`/api/mcp`) bis rund 15 MB, Git-Pushes (`/git/`) bis 2 GiB | Hochladen oder Teilen bricht ab, oft mit **502** statt 413, Git meldet „RPC failed“. |
| **Lange Laufzeiten** erlauben | Große Git-Pushes und -Clones (die App erlaubt bis zu 1 Stunde), WebSocket-Verbindungen (die App pingt alle 30 s), große Exports als ZIP (`/api/export`, entstehen beim Senden, ohne Längenangabe; die Daten fließen ununterbrochen) | Abbrüche bei großen Repos; WebSocket trennt sich ständig; ein großer Export bricht mitten im Download ab. |
| Antworten **nicht puffern** (nginx: `proxy_buffering off` bzw. die Kopfzeile `X-Accel-Buffering: no`, die die App beim Export selbst setzt) | Export als ZIP | Der Proxy hält die Daten zurück oder schreibt sie in eine Zwischendatei; der Download startet spät. Nicht nötig, aber schneller. |
| Den **Host** erhalten (oder `X-Forwarded-Host` setzen) | Die App prüft den `Origin` von WebSocket, Formularen und MCP gegen `PUBLIC_URL` bzw. den Host. | WebSocket und Formulare werden abgelehnt. |
| `X-Forwarded-For` anhängen | Begrenzungen zählen je Client (zusammen mit `TRUST_PROXY`). | Alle Nutzer teilen sich einen Zähler (siehe unten). |
| Kopfzeile `Authorization` unverändert weiterreichen | MCP und Git melden sich damit an. | 401 bei jedem Aufruf. |
| Die Kopfzeilen `Sec-Fetch-*` des Browsers unverändert weiterreichen und keine eigene `Permissions-Policy` setzen | Teilen vom Handy direkt in den Schnelleingang (die App prüft `Sec-Fetch-Site`); Diktieren in der Schnelleingabe (die App erlaubt das Mikrofon nur für sich selbst). | Geteiltes landet wie früher erst auf der Bestätigungsseite; ein Proxy mit `microphone=()` sperrt das Mikrofon, dann meldet Diktieren „Kein Zugriff aufs Mikrofon“. Die üblichen Konfigurationen unten tun beides nicht. |
| **Antworten nicht puffern** auf `/api/llm/antwort` | KI-Antwort in der Suche erscheint Stück für Stück (NDJSON-Datenstrom, bis zum Zeitlimit des KI-Endpunkts, Standard 120 s). Die App sendet `X-Accel-Buffering: no` (nginx beachtet das) und `Cache-Control: no-store, no-transform` (keine Kompression). | Die Antwort erscheint erst am Ende auf einmal oder bricht nach dem Zeitlimit des Proxys ab. Bei nginx ggf. `proxy_buffering off;` und `proxy_read_timeout` ≥ 180 s für diesen Pfad; Caddy und Traefik reichen Datenströme ohne Einstellung durch. |

Die App muss eine **eigene Adresse** (Domain oder Subdomain) bekommen, zum
Beispiel `https://brain.example.de`. Unter einem Unterpfad wie
`https://example.de/brain` funktioniert sie nicht: Sie bildet alle Adressen
ab `/` (Seiten, `/api/…`, `/git/…`).

## Die Variablen dazu

### `PUBLIC_URL`

Genau die Adresse, die im Browser steht, **mit** `https://`, ohne
Schrägstrich am Ende und ohne Pfad. Im Container heißt sie `AUTH_URL`.
Die App bildet daraus:

- die Rückrufadressen der Anmeldung bei GitHub und Google
  (`<PUBLIC_URL>/api/auth/callback/github` bzw. `/google`),
- Weiterleitungen, zum Beispiel zur Anmeldung (sonst stünde dort die
  interne Adresse `0.0.0.0:3000`),
- die Adressen, die die App anzeigt: Clone-URL der Repos, MCP-Adresse auf
  der API-Key-Seite, Links in MCP-Antworten,
- HSTS (`Strict-Transport-Security`) — nur wenn sie mit `https://` beginnt.

Fehlt das Schema (`brain.example.de` statt `https://brain.example.de`),
ergänzt der Start `https://` und schreibt einen Hinweis ins Log. Ältere
Images scheiterten daran mit einer Fehlerseite bei der Anmeldung
([fehlersuche.md](fehlersuche.md#anmeldung)).

### `APP_PORT` und `APP_BIND`

Der Dienst `app` lauscht im Container auf Port 3000. Nach außen
veröffentlicht der Stack ihn als `${APP_BIND}:${APP_PORT}`, Standard
`127.0.0.1:3080`.

| Wo läuft der Proxy? | `APP_BIND` | Ziel im Proxy |
|---|---|---|
| Auf demselben Host, direkt installiert (z. B. Caddy als Dienst) | `127.0.0.1` (Standard) | `127.0.0.1:3080` |
| In einem anderen Container auf demselben Host | LAN-Adresse des Hosts, z. B. `192.168.1.20` | `192.168.1.20:3080` |
| Auf einem anderen Rechner im LAN | LAN-Adresse des Hosts | `192.168.1.20:3080` |

Ist der Port 3080 auf dem Host schon belegt, startet der Dienst `app`
nicht (Portainer meldet „port is already allocated“). Dann `APP_PORT` auf
einen freien Port setzen, zum Beispiel `3081`, und das Ziel im Proxy
anpassen.

> Mit `APP_BIND` auf der LAN-Adresse ist die App im LAN auch ohne Proxy
> per `http://` erreichbar. Wer das nicht will, sperrt den Port in der
> Firewall des Hosts für alle außer dem Proxy.

### `TRUST_PROXY`

Die App begrenzt einige Dinge je Client-Adresse, damit niemand durch
Ausprobieren durchkommt:

- Anmeldung (Start der Anmeldung und Rückruf von GitHub/Google: 60
  Anfragen in 5 Minuten),
- Fehlversuche bei Git über HTTP,
- Fehlversuche bei MCP (20 × falscher Key in 10 Minuten, danach 429).

Andere Grenzen (Suche, Uploads, Speichern von Grafiken) zählen je
angemeldetem Nutzer und hängen nicht an `TRUST_PROXY`.

Hinter einem Proxy sieht die App als Absender immer nur den Proxy. Ohne
weitere Einstellung teilen sich damit **alle** Nutzer einen Zähler: Ein
Client mit falschem Key in einer Schleife sperrt dann alle anderen mit
aus. Der Proxy schreibt die echte Adresse in die Kopfzeile
`X-Forwarded-For`. `TRUST_PROXY` sagt der App, wie vielen Stationen sie
dabei glauben darf:

| Aufbau | `TRUST_PROXY` |
|---|---|
| Kein Proxy, Zugriff direkt auf den Port | leer lassen |
| Ein Reverse-Proxy (Caddy, nginx, Synology …) | `1` |
| Gateway des claude.ai-Connectors **und** Reverse-Proxy, beide hängen `X-Forwarded-For` an | `2` |

Die App nimmt dann den N-ten Eintrag von rechts aus `X-Forwarded-For` —
den hat der eigene Proxy angehängt. Was weiter links steht, kann jeder
Client selbst hineinschreiben. Deshalb: **nicht höher setzen als nötig**
und ohne Proxy leer lassen, sonst könnte ein Client seine Adresse frei
wählen und die Sperre umgehen. Werte: leer oder `0` (aus), `1` bzw. `true`,
oder eine Zahl. Der frühere Name `GIT_TRUST_PROXY=1` wirkt weiter.

`TRUST_PROXY` beeinflusst keine Weiterleitungen und keine Adressen; dafür
gilt allein `PUBLIC_URL`.

## Öffentliche Teilen-Links (/s/)

Hat ein Admin unter **Verwaltung → Administration** die öffentlichen
Teilen-Links eingeschaltet (Standard aus), sind diese Adressen **ohne
Anmeldung** aus dem Internet erreichbar, sobald die Instanz es ist:

| Pfad | Was |
|---|---|
| `/s/<token>` | Seite des geteilten Inhalts (oder dieselbe 404, wenn der Link nicht gilt) |
| `/s/<token>/zugang` | Passwortformular (POST) |
| `/s/<token>/eintrag/<art>/<id>` | einzelner Eintrag eines geteilten Topics |
| `/s/<token>/datei/<id>` | geteilte Datei bzw. Bilder und Anhänge |
| `/s/<token>/vorschau/<id>`, `/s/vorschau/<ticket>` | Vorschau einer geteilten HTML-Datei |

Der Proxy braucht dafür **keine eigene Regel** — wer die App ins Internet
stellt, stellt auch diese Seiten hinein. Wer die App bewusst nur im eigenen
Netz oder hinter einer zusätzlichen Anmeldung des Proxys (Basic-Auth,
Authelia o. Ä.) betreibt, muss `/s/` dort ausnehmen, sonst erreichen Dritte
die Links nicht — oder lässt die Funktion aus.

**Zugriffslogs:** Das `<token>` in der Adresse ist das Geheimnis des Links.
Die Zugriffslogs des Proxys enthalten die vollständige Adresse samt Token
(die App selbst protokolliert sie nicht). Empfehlung: Zugang zu diesen Logs
beschränken und kurz aufbewahren, oder für `/s/` den Pfad im Log kürzen —
nginx zum Beispiel mit einer eigenen `log_format`, die statt `$request` nur
`$request_method` und einen festen Text schreibt, Caddy mit einem
`log`-Filter (`uri replace`). Wer ein Token in einem Log findet, das nicht
dorthin gehört: Link in der App widerrufen und neu anlegen.

**Begrenzungen** zählen je Client-Adresse (Abrufe, unbekannte Links,
Passwortversuche) — dafür `X-Forwarded-For` anhängen und `TRUST_PROXY`
passend setzen (siehe oben). Ohne das teilen sich alle Abrufenden einen
Zähler, und ein einzelner Ratender sperrte die Links für alle für bis zu
zehn Minuten.

## Caddy

Caddy holt das Zertifikat selbst, reicht WebSocket, `Host` und
`X-Forwarded-For` ohne Zusatz durch und hat von sich aus **keine**
Größengrenze für Anfragen.

**Einfachster Eintrag** (Caddy auf demselben Host, Standard-Port):

```caddy
brain.example.de {
    reverse_proxy 127.0.0.1:3080
}
```

**Mit Größengrenze.** Wer in seinem Caddyfile eine Grenze setzt (oft als
Vorlage für alle Seiten), muss Uploads, Teilen und Git berücksichtigen.
Eine zu kleine Grenze zeigt sich als **502** beim Hochladen von Dateien
oder beim Teilen von Fotos vom Handy, während Text funktioniert:

```caddy
brain.example.de {
    request_body {
        max_size 2GB
    }
    reverse_proxy 127.0.0.1:3080
}
```

2 GB deckt Git-Pushes ab. Wer kein Git nutzt, kommt mit etwas mehr als
`MAX_UPLOAD_BYTES` aus (Standard 100 MB, also z. B. `max_size 110MB`).

**Caddy in Docker** (z. B. eigener Caddy-Container): `127.0.0.1` ist dort
der Caddy-Container selbst. Entweder `APP_BIND` auf die LAN-Adresse des
Hosts setzen und diese als Ziel nehmen (`reverse_proxy 192.168.1.20:3080`)
oder Caddy mit `network_mode: host` betreiben.

Danach im Stack `TRUST_PROXY=1` setzen.

## nginx

```nginx
server {
    listen 443 ssl;
    server_name brain.example.de;
    # ssl_certificate … / ssl_certificate_key …

    client_max_body_size 2g;          # Uploads, Teilen, MCP, Git
    proxy_read_timeout 1h;            # große Git-Pushes, WebSocket
    proxy_send_timeout 1h;

    location / {
        proxy_pass http://127.0.0.1:3080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /api/ws {
        proxy_pass http://127.0.0.1:3080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /git/ {
        proxy_pass http://127.0.0.1:3080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        client_max_body_size 0;       # keine Grenze für Pushes
        proxy_request_buffering off;  # Push nicht erst zwischenspeichern
    }
}
```

Danach im Stack `TRUST_PROXY=1` setzen.

## Synology (DSM)

1. **Systemsteuerung → Anmeldeportal → Erweitert → Reverse-Proxy →
   Erstellen.**
2. Quelle: Protokoll **HTTPS**, Hostname `brain.example.de`, Port 443.
3. Ziel: Protokoll **HTTP**, Hostname `localhost`, Port `3080` (bzw. der
   gewählte `APP_PORT`).
4. Reiter **Benutzerdefinierter Header → Erstellen → WebSocket**. Das legt
   die Kopfzeilen `Upgrade` und `Connection` an.
5. Unter **Erweiterte Einstellungen** die Zeitlimits erhöhen, wenn große
   Git-Repos geschoben werden.
6. Zertifikat für den Hostnamen unter **Sicherheit → Zertifikat**
   zuweisen.

Danach `TRUST_PROXY=1` setzen. Treten beim Hochladen großer Dateien Fehler
auf, siehe [fehlersuche.md](fehlersuche.md#hochladen-und-teilen).

## Traefik

WebSocket, `Host` und `X-Forwarded-For` gehen ohne Zusatz durch; ein
Router auf den Dienst `app` (Port 3000 im Container, oder
`APP_BIND:APP_PORT` auf dem Host) genügt. Wer eine Middleware mit
Größengrenze vorschaltet, muss die Größen oben berücksichtigen. Danach
`TRUST_PROXY=1`.

## Prüfen

1. `curl -s http://127.0.0.1:3080/api/health` auf dem Host →
   `{"status":"ok","db":"ok","dataDir":"ok"}`. Antwortet das nicht, liegt
   es am Stack, nicht am Proxy.
2. `curl -sI https://brain.example.de/login` → Status 200 und eine
   Kopfzeile `strict-transport-security` (die setzt die App nur, wenn
   `PUBLIC_URL` mit `https://` beginnt).
3. In der App **Transfer** öffnen: Oben steht „Live verbunden“. Steht dort
   „Getrennt – neuer Versuch läuft“, reicht der Proxy den WebSocket nicht durch.
4. Eine Datei mit einigen MB hochladen und vom Handy ein Foto teilen. Ein
   502 heißt: Größengrenze im Proxy.

Weitere Fehlerbilder: [fehlersuche.md](fehlersuche.md).
