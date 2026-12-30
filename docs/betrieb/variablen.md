# Variablen des Stacks

Alle Variablen, die der Produktivstack (`docker-compose.yml`) kennt, mit
Bedeutung, Standardwert und ob sie gesetzt werden müssen. Eingetragen
werden sie in Portainer beim Stack unter **Environment variables** (siehe
[portainer.md](portainer.md)). Die Vorlage mit Kommentaren ist
[`stack.env.example`](../../stack.env.example); für die lokale Entwicklung
gilt stattdessen [`.env.example`](../../.env.example).

Wichtig: Eine Variable wirkt im Container nur, wenn `docker-compose.yml`
sie durchreicht. Das tut der Stack für alle hier genannten Variablen.
Optionale Variablen, die nicht gesetzt sind, kommen als leerer Wert im
Container an (Ausnahme: [Fest im Image](#fest-im-image)); ein leerer Wert bedeutet immer den Standard (nie „0“ oder
„aus“). Bei den Zahlenwerten unter [Feinabstimmung](#feinabstimmung)
gilt auch `0`, ein negativer Wert oder Unsinn als Standard.

## Pflicht

Ohne diese Werte startet der Stack nicht (Compose bricht mit einer Meldung
wie „PUBLIC_URL fehlt“ ab) oder niemand kann sich anmelden.

| Variable | Bedeutung | Beispiel / Erzeugen |
|---|---|---|
| `DATA_ROOT` | Absoluter Pfad auf dem Host für **alle** Daten. Nur dieser Ordner muss existieren, die Unterordner legen die Dienste selbst an. | `/volume1/docker/digitalbrain` |
| `POSTGRES_PASSWORD` | Passwort der Datenbank. Gilt nur innerhalb des Stacks, die Datenbank hat keinen Port nach außen. | `openssl rand -hex 32` |
| `AUTH_SECRET` | Schlüssel für Sitzungen und für die Verschlüsselung von MFA-Secrets, Git-Tokens und gespeicherten Adressen öffentlicher Teilen-Links. **Nie ändern** und sicher aufbewahren ([zugangsdaten.md](zugangsdaten.md#2-auth_secret)). | `openssl rand -base64 32` |
| `PUBLIC_URL` | Genau die Adresse, unter der die App im Browser erreichbar ist, **mit** `https://` und ohne Pfad. Wird im Container zu `AUTH_URL`. Daraus entstehen die OAuth-Rückrufadressen, Weiterleitungen, die Clone- und MCP-Adressen und HSTS. | `https://brain.example.de` |
| `INITIAL_ADMIN_EMAIL` | Wird beim Start angelegt bzw. zum Admin gemacht. Beim ersten Start nötig, danach kann sie stehen bleiben. | `anna@example.org` |
| `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | OAuth-App bei GitHub ([zugangsdaten.md](zugangsdaten.md#3-anmeldung-über-github)). | — |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | OAuth-Client bei Google ([zugangsdaten.md](zugangsdaten.md#4-anmeldung-über-google)). | — |

Von den beiden Anbietern genügt einer. Die Anmeldeseite zeigt nur Anbieter,
deren `…_ID` gesetzt ist.

Fehlt bei `PUBLIC_URL` das `https://`, ergänzt der Start der App es und
schreibt einen Hinweis ins Log (`HINWEIS: PUBLIC_URL "…" hat kein Schema`).
Bitte trotzdem in den Variablen berichtigen. Ein Schrägstrich am Ende wird
entfernt.

## Optional

| Variable | Standard | Bedeutung |
|---|---|---|
| `POSTGRES_USER` | `digitalbrain` | Benutzer der Datenbank. Nach dem ersten Start nicht mehr ändern. |
| `POSTGRES_DB` | `digitalbrain` | Name der Datenbank. Nach dem ersten Start nicht mehr ändern. |
| `IMAGE_REPO` | `ghcr.io/soschlegel/digital-brain` | Woher das Image kommt (eigener Fork: eigenes Paket). |
| `IMAGE_TAG` | `latest` | Welcher Stand. Fest auf einen Stand: `sha-<7 Zeichen>` oder bei Git-Tags die Version. |
| `APP_PORT` | `3080` | Port auf dem Host, an dem die App für den Reverse-Proxy lauscht. Im Container ist es immer 3000. Ist 3080 belegt, einen freien wählen (z. B. `3081`) und das Ziel im Proxy anpassen. |
| `APP_BIND` | `127.0.0.1` | Adresse auf dem Host, an die der Port gebunden wird. `127.0.0.1` = nur vom Host selbst erreichbar (Proxy auf demselben Host). Läuft der Proxy in einem anderen Container oder auf einem anderen Rechner, die LAN-Adresse des Hosts eintragen ([reverse-proxy.md](reverse-proxy.md)). |
| `TRUST_PROXY` | leer | Wie vielen Proxys vor der App vertraut wird, wenn sie die Client-Adresse in `X-Forwarded-For` angeben. `1` hinter einem Reverse-Proxy, `2` hinter Gateway **und** Proxy, leer ohne Proxy. Erklärung: [reverse-proxy.md](reverse-proxy.md#trust_proxy). |
| `GIT_TRUST_PROXY` | leer | Früherer Name. `1` wirkt wie `TRUST_PROXY=1`, solange `TRUST_PROXY` leer ist. Neu nicht mehr verwenden. |
| `SEARCH_MIN_SIMILARITY` | leer | Mindest-Ähnlichkeit für Treffer, die nur über die Bedeutung kommen (0 bis unter 1). Leer: Suchseite `0.83` (Unsinn wie „qwertzuiop“ ergibt „Keine Treffer“), KI-Assistenten (MCP) und `/api/search` `0.80`. Gesetzt gilt der Wert überall. Niedriger = mehr, auch entferntere Treffer; `0` = keine Schwelle. |
| `CSP_MODE` | `enforce` | Not-Schalter der Content-Security-Policy: `enforce`, `report-only` oder `off`. Nur zur Fehlersuche ändern; ohne `enforce` fehlt die Vorschau von HTML-Dateien ([../komponenten/sicherheit.md](../komponenten/sicherheit.md)). |
| `WORKER_CONCURRENCY` | `2` | Wie viele Jobs der Worker gleichzeitig bearbeitet (Indexieren, Spiegel abholen). Mehr = schneller, aber mehr CPU und Speicher. |
| `MAX_UPLOAD_BYTES` | `104857600` (100 MB) | Größte Datei je Upload in der Oberfläche. Der Reverse-Proxy muss mindestens so große Anfragen durchlassen. |
| `DROP_TTL_HOURS` | `24` | Lebensdauer eines Transfer-Eintrags in Stunden. |
| `MAX_DROP_BYTES` | wie `MAX_UPLOAD_BYTES` | Größte Datei je Transfer-Eintrag. Gilt auch für das Teilen vom Handy. |
| `MAX_DROPS_PER_USER` | `200` | Höchstzahl der Transfer-Einträge je Nutzer. |
| `MAX_DROP_TOTAL_BYTES` | `2147483648` (2 GB) | Summe aller Transfer-Dateien je Nutzer. |
| `AUDIT_RETENTION_DAYS` | `365` | Wie viele Tage das interne Protokoll (AuditLog: wer hat was wann geändert, auch Schlüssel und Zwei-Faktor-Anmeldung) zurückreicht. Ältere Einträge löscht der Worker beim regelmäßigen Aufräumen (alle 6 Stunden) endgültig. `0` = nie löschen. Mindestens 14 (kleinere Werte gelten als 14); Ungültiges bedeutet 365 mit Warnung im Worker-Log. Wer länger nachweisen muss, setzt den Wert **vor** dem Update. |
| `MCP_CONNECTOR_URL` | leer | Öffentliche Adresse des OAuth-Gateways für den claude.ai-Connector (nur `https://`). Rückfall, wenn in der App unter **Verwaltung → Adresse des KI-Connectors** nichts eingetragen ist ([claude-connector.md](claude-connector.md)). |
| `MCP_ALLOWED_ORIGINS` | leer | Weitere erlaubte `Origin`-Angaben für `/api/mcp`, kommagetrennt. Anfragen ohne `Origin` (Claude Code) sind immer erlaubt. |
| `MCP_MAX_UPLOAD_BYTES` | `10485760` (10 MB) | Größte Datei je Upload über MCP, höchstens `MAX_UPLOAD_BYTES`. Anfragen an `/api/mcp` sind dann bis rund 4/3 davon plus 1 MB groß. Gilt nicht für die einmalige Upload-Adresse `/api/mcp/upload/…` (Grenze dort `MAX_UPLOAD_BYTES`). |
| `MCP_URL_UPLOAD_MAX_BYTES` | `52428800` (50 MB) | Größte Datei, die der Server über den MCP-Parameter `url` von einer öffentlichen https-Adresse lädt, höchstens `MAX_UPLOAD_BYTES`. Zeitlimit fest 45 s. Wirkt nur, wenn **Zielseiten gespeicherter Links abrufen** an ist und der Key die Fähigkeit „Darf Dateien von Adressen laden“ hat. |
| `BACKUP_KEEP_DAYS` | `30` | Dumps, die älter sind, löscht der Dienst `backup` nach jedem erfolgreichen Dump. |
| `BACKUP_EVERY_HOURS` | `24` | Abstand der regelmäßigen Dumps, gezählt ab Start des Dienstes. `0` = nur beim Start und vor Migrationen. |
| `BACKUP_BEFORE_MIGRATE` | `true` | Stehen Migrationen an, fordert die App vorher einen Dump an und wartet darauf. `false` = ohne Dump migrieren. |
| `RUN_MIGRATIONS` | `true` | Nur zur Fehlersuche: `false` überspringt Migrationen und das Anlegen des Admins. |
| `DB_WAIT_SECONDS` | `60` | Wie lange App und Worker beim Start auf die Datenbank warten, bevor sie mit Fehler enden. |

## Feinabstimmung

Selten nötig. Leer lassen, solange es keinen Grund gibt. Der Stack reicht
sie an den genannten Dienst durch.

| Variable | Dienst | Standard | Bedeutung |
|---|---|---|---|
| `GIT_MAX_PUSH_BYTES` | app | 2 GiB | Größter Git-Push in Bytes. Der Reverse-Proxy muss mindestens so große Anfragen durchlassen. |
| `GIT_HTTP_TIMEOUT_MS` | app | `3600000` (1 Stunde) | Höchstdauer eines Git-Aufrufs über HTTP in Millisekunden. |
| `GIT_MIRROR_MAX_BYTES` | worker | 2 GiB | Größe in Bytes, ab der der Worker das Abholen eines Spiegels abbricht. |
| `GIT_MIRROR_TIMEOUT_MS` | worker | `900000` (15 Minuten) | Höchstdauer eines Spiegel-Abrufs in Millisekunden. |
| `GIT_PUSH_MIRROR_DELAY_SECONDS` | app, worker | `20` | Push-Ziel eigener Repos ([../komponenten/git.md](../komponenten/git.md#push-ziel)): so viele Sekunden nach einem Schreiben ins Repo wird übertragen; weitere Schreibvorgänge in der Zeit ergeben keinen zweiten Lauf. |
| `GIT_PUSH_MIRROR_TIMEOUT_MS` | app, worker | `900000` (15 Minuten) | Höchstdauer eines Pushs bzw. „Stand vom Ziel holen“ beim Push-Ziel in Millisekunden. Beim Holen gilt zusätzlich die Größengrenze der Spiegel (`GIT_MIRROR_MAX_BYTES`, Standard 2 GiB). |
| `BACKUP_WAIT_SECONDS` | app | `900` | Wie lange die App vor einer Migration auf den Dump wartet, in Sekunden. |
| `WORKER_POLL_MS` | worker | `15000` | Längste Pause des Workers ohne Arbeit, in Millisekunden. Neue Jobs wecken ihn sofort, geplante laufen zu ihrem Zeitpunkt; das Intervall ist nur Rückfall, falls ein Weckruf verloren geht. |
| `LLM_SUMMARY_DELAY_SECONDS` | worker | `120` | KI-Kurzfassungen und Termin-/Aufgabenvorschläge ([lokales-llm.md](lokales-llm.md)): so viele Sekunden Ruhe nach der letzten Änderung einer Quelle, bevor sie ausgewertet wird. Weitere Änderungen in der Zeit schieben die Auswertung nach hinten. |
| `LLM_VISION_MAX_PAGES` | worker | `10` | Scans und Fotos per Bildmodell eines KI-Endpunkts lesen ([../komponenten/llm.md](../komponenten/llm.md#funktion-e-scans-und-fotos-lesen)): höchstens so viele Seiten je Datei (je Seite eine Anfrage). |
| `TRANSCRIPTION_THREADS` | worker | halbe Kernzahl | Transkription ([transkription.md](transkription.md)): Threads für whisper.cpp und ffmpeg. |
| `TRANSCRIPTION_CONCURRENCY` | worker | `1` | Wie viele Transkriptionen gleichzeitig laufen (eigene Bahn im Worker, unabhängig von `WORKER_CONCURRENCY`). |
| `TRANSCRIPTION_MAX_HOURS` | worker | `4` | Längste Aufnahme in Stunden; längere werden mit Meldung abgelehnt. |
| `TRANSCRIPTION_TIMEOUT_FACTOR` / `TRANSCRIPTION_MIN_TIMEOUT_SECONDS` | worker | `6` / `600` | Zeitlimit der Transkription auf dem Server: Dauer der Aufnahme × Faktor, mindestens so viele Sekunden. |
| `TRANSCRIPTION_QUEUE_MAX` | app, worker | `50` | Höchstens so viele offene Transkriptionen je Instanz. |
| `WHISPER_CPP_BIN`, `FFMPEG_BIN`, `FFPROBE_BIN` | app, worker | im Image gesetzt bzw. aus `PATH` | Pfade der Programme; nur für Installationen ohne das Image (lokale Entwicklung). |
| `OCR_MAX_PAGES` | app, worker | `20` | Texterkennung gescannter PDFs und Fotos ([../komponenten/erstauswertung.md](../komponenten/erstauswertung.md)): höchstens so viele Seiten je Datei, auch bei mehrseitigen TIFF. Ein- und ausschalten in der Administration. |
| `OCR_TIMEOUT_SECONDS` | app, worker | `900` | Zeitlimit der Texterkennung je Datei; was bis dahin erkannt ist, bleibt. |
| `INSIGHT_BACKFILL_SPACING_SECONDS` | worker | `15` | Erstauswertung ohne KI: Abstand der Einzelaufträge, wenn nach einem Update mit geänderten Regeln der Bestand (alle Dateien und Links außerhalb archivierter Projekte und Topics) neu ausgewertet wird. Archiviertes folgt mit demselben Abstand, sobald es wiederhergestellt wird. Bei 15 s dauert das rund 25 Minuten je 100 und gut 4 Stunden je 1000 Quellen; ein Neustart unterbricht nichts. Auf schwacher CPU höher setzen. |
| `TESSERACT_BIN`, `PDFTOPPM_BIN` | app, worker | aus `PATH` (im Image vorhanden) | Programme der Texterkennung; nur für Installationen ohne das Image. |
| `RATE_LIMIT` | app | an | `off` schaltet die Begrenzungen ab (nur für Lasttests). Jeder andere Wert, auch leer, lässt sie an. |
| `CSP_REPORT` | app | aus | `log` meldet CSP-Verstöße ins Log des Servers (nutzt der E2E-Lauf). Jeder andere Wert, auch leer, lässt es aus. |

## Fest im Stack

Diese Werte setzt `docker-compose.yml` selbst. Sie stehen hier nur zur
Erklärung; ein Eintrag in Portainer ändert nichts.

| Variable | Wert | Warum |
|---|---|---|
| `AUTH_URL` | aus `PUBLIC_URL` | Name, unter dem Auth.js die öffentliche Adresse erwartet. |
| `AUTH_TRUST_HOST` | `true` | Auth.js nimmt Anfragen hinter dem Reverse-Proxy an. |
| `DATABASE_URL` | aus `POSTGRES_*`, Host `db` | Verbindung zur Datenbank im Stack. |
| `DATA_DIR` | `/srv/data/app` | Datenordner im Container, auf dem Host `${DATA_ROOT}/app`. |
| `ENABLE_DEV_LOGIN` | `false` | Der Anmeldeweg ohne Passwort ist nur für die Entwicklung. |

## Fest im Image

Diese Werte schreibt der Bau auf GitHub ins Image. Nicht in Portainer
setzen: Der Stack reicht sie bewusst nicht durch, sonst überschriebe ein
leerer Wert die Angabe des Images.

| Variable | Wert | Warum |
|---|---|---|
| `APP_COMMIT` | Commit, aus dem das Image gebaut wurde | Anzeige unter **Verwaltung → Laufende Version**. |
| `APP_BUILD_TIME` | Zeitpunkt des Baus (UTC, ISO 8601) | ebenso. Fehlen beide (eigener Bau), steht dort „lokaler Stand“. |

## Eine Variable ändern

1. Portainer → **Stacks** → Stack öffnen → **Edit stack settings** (ältere
   Versionen: Abschnitt unten auf der Stack-Seite, siehe
   [portainer.md](portainer.md#8-aktualisieren)).
2. Unter **Environment variables** den Wert ändern oder mit **Add an
   environment variable** ergänzen.
3. Speichern und den Stack mit **Pull and redeploy** neu starten. Die
   Container starten mit den neuen Werten.

Nicht ändern, sobald Daten existieren: `AUTH_SECRET`, `POSTGRES_USER`,
`POSTGRES_DB`, `DATA_ROOT` (außer beim bewussten Umzug der Daten).
`POSTGRES_PASSWORD` nur zusammen mit dem Passwort in der laufenden
Datenbank ([zugangsdaten.md](zugangsdaten.md#1-datenbank-passwort)).
