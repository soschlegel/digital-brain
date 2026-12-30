# Fehlersuche

Typische Fehlerbilder im Betrieb, ihre Ursache und was hilft. Zuerst die
Werkzeuge, dann die Fälle nach Bereich. Was die Begriffe bedeuten
(`PUBLIC_URL`, `TRUST_PROXY`, `APP_PORT` …), steht in
[variablen.md](variablen.md) und [reverse-proxy.md](reverse-proxy.md).

## Werkzeuge

### Logs lesen

Jeder der vier Dienste schreibt ein eigenes Log (je Dienst höchstens
3 × 10 MB, ältere Teile verwirft Docker).

- **Portainer:** **Containers** → Container anklicken (z. B.
  `digitalbrain-app-1`) → **Logs**. Alternativ auf der Stack-Seite in der
  Liste der Container das Symbol für Logs.
- **Kommandozeile** auf dem Host (Stack-Name hier `digitalbrain`):

  ```sh
  docker logs --tail 200 digitalbrain-app-1
  docker logs --tail 200 digitalbrain-worker-1
  docker logs --tail 200 digitalbrain-backup-1
  docker logs --tail 200 digitalbrain-db-1
  ```

Woran man die Zeilen erkennt:

| Präfix | Dienst | Bedeutung |
|---|---|---|
| `[start]` | app, worker | Start: Datenordner, Warten auf die Datenbank, Sicherung vor der Migration, Migrationen |
| `[backup]` | backup | Dumps, Anforderungen der App |
| `[worker]` | worker | Jobs (Indexieren, Spiegel, Abruf von Link-Zielseiten, Aufräumen), Beenden |
| `[mcp]` | app | Abgelehnte MCP-Anfragen (z. B. fremder `Origin`) |
| `[csp]` | app | Gemeldete CSP-Verstöße (nur mit `CSP_REPORT=log`) |

### Gesundheit prüfen

Auf dem Host:

```sh
curl -s http://127.0.0.1:3080/api/health
```

| Antwort | Bedeutung |
|---|---|
| `{"status":"ok","db":"ok","dataDir":"ok"}` (200) | App läuft, Datenbank erreichbar, Datenordner beschreibbar |
| `"db":"fehler"` (503) | Datenbank nicht erreichbar — Dienst `db` und `POSTGRES_PASSWORD` prüfen |
| `"dataDir":"fehler"` (503) | Datenordner fehlt oder ist nicht beschreibbar — siehe [Datenordner](#datenordner-und-rechte) |
| keine Antwort | Dienst `app` läuft nicht oder `APP_PORT` ist ein anderer |

Docker prüft dieselbe Adresse alle 30 Sekunden. In Portainer steht der
Dienst dann auf „healthy“; der Worker startet erst, wenn `app` gesund ist.

### Status der Container

Nach einem Start oder Update sollen alle vier Container laufen: `db`,
`backup`, `app` und `worker` („running“ bzw. „healthy“). Die Reihenfolge
ist fest: `db` → `backup` (erster Dump) → `app` (Migrationen, dann Server)
→ `worker`. Hängt einer, ist der davor die Ursache.

## Anmeldung

| Fehlerbild | Ursache | Abhilfe |
|---|---|---|
| Nach dem Klick auf **Mit GitHub anmelden** erscheint „Application error: a server-side exception has occurred … Digest: …“ | `PUBLIC_URL` ohne `https://` (z. B. `brain.example.de`). | Aktuelle Images ergänzen das Schema selbst und schreiben `HINWEIS: PUBLIC_URL "…" hat kein Schema` ins Log von `app`. Trotzdem in den Variablen berichtigen: `PUBLIC_URL=https://brain.example.de`. |
| Nach der Anmeldung bei GitHub/Google landet der Browser auf `http://0.0.0.0:3000/…` | Ältere Images bildeten Weiterleitungen aus der internen Adresse des Servers. | Image aktualisieren. Weiterleitungen nutzen jetzt `AUTH_URL` (= `PUBLIC_URL`) bzw. relative Ziele. Prüfen, dass `PUBLIC_URL` gesetzt ist und genau der Adresse im Browser entspricht. |
| „Diese E-Mail-Adresse ist nicht eingeladen oder gesperrt“ | Die E-Mail beim Anbieter ist nicht eingeladen, eine andere als gedacht oder der Nutzer ist gesperrt. | Unter **Verwaltung → Benutzerverwaltung** genau diese Adresse einladen bzw. entsperren. Beim ersten Admin: `INITIAL_ADMIN_EMAIL` prüfen. |
| GitHub meldet „redirect_uri is not associated with this application“, Google „redirect_uri_mismatch“ | Rückrufadresse beim Anbieter passt nicht zu `PUBLIC_URL`. | Beim Anbieter genau `<PUBLIC_URL>/api/auth/callback/github` bzw. `/google` eintragen ([zugangsdaten.md](zugangsdaten.md)). |
| Google-Anmeldung nur für einige Personen möglich | OAuth-Zustimmungsbildschirm im Status „Test“. | Personen als Testnutzer eintragen oder die App veröffentlichen ([zugangsdaten.md](zugangsdaten.md#4-anmeldung-über-google)). |
| Der Knopf für GitHub oder Google fehlt | Die zugehörige `…_ID` ist leer. | `AUTH_GITHUB_ID`/`AUTH_GOOGLE_ID` setzen, Stack neu starten. |
| Viele „Zu viele Anfragen“ (429) bei der Anmeldung | Hinter einem Proxy ohne `TRUST_PROXY` teilen sich alle Nutzer einen Zähler. | `TRUST_PROXY=1` setzen ([reverse-proxy.md](reverse-proxy.md#trust_proxy)). |
| Codes der Zwei-Faktor-Anmeldung werden nie angenommen, bei allen Nutzern | `AUTH_SECRET` wurde geändert. | Altes `AUTH_SECRET` zurück oder MFA der Nutzer zurücksetzen ([sicherung.md](sicherung.md#auth_secret-geändert-oder-verloren)). Bei einzelnen Nutzern: Uhrzeit des Handys prüfen. |

## Hochladen und Teilen

| Fehlerbild | Ursache | Abhilfe |
|---|---|---|
| **502 Bad Gateway** beim Hochladen einer Datei oder beim Teilen eines Fotos vom Handy; Text geht | Größengrenze des Reverse-Proxys zu klein. Caddy meldet eine überschrittene Grenze je nach Version als 502 statt 413. | Grenze im Proxy mindestens auf `MAX_UPLOAD_BYTES` setzen, mit Git auf 2 GB ([reverse-proxy.md](reverse-proxy.md#caddy)). |
| 413 „Request Entity Too Large“ | Wie oben (nginx: `client_max_body_size`). | Wie oben. |
| Die App meldet, die Datei sei zu groß | Grenze der App selbst (`MAX_UPLOAD_BYTES`, Transfer: `MAX_DROP_BYTES`). | Variable erhöhen, Proxy-Grenze mitziehen. |
| Transfer meldet, das Kontingent sei erschöpft | Zu viele oder zu große Einträge (`MAX_DROPS_PER_USER`, `MAX_DROP_TOTAL_BYTES`). | Alte Einträge löschen oder Grenzen erhöhen. |
| Git-Push bricht ab („RPC failed“, 413) | Größengrenze oder Puffern im Proxy für `/git/`. | nginx: `client_max_body_size 0;` und `proxy_request_buffering off;` unter `/git/`; Caddy: `max_size 2GB` ([reverse-proxy.md](reverse-proxy.md)). |
| MCP: 413 beim Hochladen über einen KI-Assistenten | Grenze in Gateway oder Proxy kleiner als rund 15 MB. | Grenze anheben ([claude-connector.md](claude-connector.md)). |

## Handy und installierte App

| Fehlerbild | Ursache | Abhilfe |
|---|---|---|
| Digital Brain erscheint nicht im Teilen-Menü | Das Teilen-Ziel gibt es nur unter Android, nur in der **installierten** App und nur bei Installation über einen Chromium-Browser (Chrome, Edge, Samsung Internet). iPhone und iPad kennen es grundsätzlich nicht. | App über Chrome installieren (Hinweis **Installieren** auf der Übersicht oder Browsermenü). Auf dem iPhone die Seite **Transfer** nutzen. |
| Kein Angebot zum Installieren | Die Adresse ist nicht `https://`. | Über den Reverse-Proxy mit Zertifikat aufrufen. |
| Nach dem Teilen steht „Das Geteilte ist verloren gegangen“ | Beim Teilen war niemand angemeldet; ohne Sitzung speichert die App nichts. | Anmelden und noch einmal teilen. |
| Transfer zeigt „Getrennt – neuer Versuch läuft“ | Der Proxy reicht den WebSocket `/api/ws` nicht durch oder ändert den `Host`. | WebSocket im Proxy einschalten ([reverse-proxy.md](reverse-proxy.md)). |
| PDF wird am Handy nur heruntergeladen statt angezeigt | Images vor Release 2026-11-29.3 hatten keinen eigenen PDF-Betrachter; Chrome auf Android zeigt eingebettete PDFs nicht an. | Image aktualisieren. Seitdem zeigt der eingebaute Betrachter (pdf.js) PDFs überall. |
| Der PDF-Betrachter meldet einen Fehler | Die Datei ist kein gültiges PDF, beschädigt oder mit Passwort geschützt (dann fragt er danach). | **Herunterladen** oder **Im Browser öffnen** als Ausweg. |

## Erinnerungen (Push-Mitteilungen)

Erinnerungen an Aufgaben verschickt der **Worker** alle 5 Minuten (Job
`reminders.run`), die Testmitteilung der **Server** — beide ausgehend per
HTTPS (Port 443) **nur** an die Push-Dienste der Browser:
`fcm.googleapis.com` (Chrome, Edge und Samsung Internet unter Android),
`*.push.services.mozilla.com` (Firefox), `*.notify.windows.com` (Edge unter
Windows), `*.push.apple.com` (Safari). Wer ausgehende Verbindungen
beschränkt, gibt App und Worker diese Hosts frei. Keine Variable nötig; das
Schlüsselpaar (VAPID) legt die App selbst an. Als Kontakt für die
Push-Dienste dient die Kontakt-E-Mail aus **Verwaltung → Betreiberangaben**,
sonst `PUBLIC_URL`.

| Fehlerbild | Ursache | Abhilfe |
|---|---|---|
| **Testmitteilung** kommt an, Erinnerungen nicht | Worker läuft nicht, Ruhezeit der Person, Aufgabe ohne `@Name` der Person bzw. ohne Datum, Ort stumm geschaltet. | Container `worker` prüfen (Log `[worker] reminders.run …`); Einstellungen der Person ansehen ([Hilfe → Erinnerungen](../anwender/17-erinnerungen.md#wann-erinnert-wird)). |
| Testmitteilung meldet „nicht gesendet“ mit Zeitüberschreitung oder „nicht erreichbar“ | Container erreichen die Push-Dienste nicht (Firewall, DNS). | Ausgehend 443 zu den Hosts oben freigeben; testen z. B. mit `docker exec digitalbrain-app-1 node -e "fetch('https://fcm.googleapis.com').then(r=>console.log(r.status))"`. |
| „Push ließ sich auf diesem Gerät nicht einschalten. Versuche es noch einmal …“, auch beim zweiten Versuch | Der Browser nutzt einen Dienst, der nicht in der Liste steht (z. B. ein exotischer Browser). | Mit Chrome, Edge, Firefox oder Safari einschalten; neue Dienste nimmt `lib/push/hosts.ts` auf. |
| Testmitteilung „gesendet“, auf dem Android-Handy erscheint nichts | Mitteilungen für Chrome bzw. die App abgeschaltet, Akku-Optimierung, „Bitte nicht stören“. | Am Handy: App-Info → Benachrichtigungen erlauben; Chrome unter **Akku** von der Optimierung ausnehmen; die App über Chrome installieren (nicht nur als Lesezeichen). |
| iPhone/iPad: Schalter für Push fehlt | Push geht dort nur in der App vom Home-Bildschirm (ab iOS 16.4). | In Safari **Teilen → Zum Home-Bildschirm**, App von dort öffnen und einschalten. |
| Alle Geräte sind aus der Liste verschwunden | `AUTH_SECRET` geändert (neues Schlüsselpaar) oder die Person wurde gesperrt. | Push auf den Geräten neu einschalten ([sicherung.md](sicherung.md#auth_secret-geändert-oder-verloren)). |
| Ein Gerät verschwindet nach einiger Zeit von selbst | Der Push-Dienst meldet das Abo als abgelaufen (410), z. B. nach dem Löschen der Browserdaten. | Push auf dem Gerät neu einschalten. |

## Suche und Worker

| Fehlerbild | Ursache | Abhilfe |
|---|---|---|
| Neue Inhalte stehen lange auf **wartet**, die Suche findet sie nicht | Der Worker läuft nicht oder ist beschäftigt (z. B. großes Repo). | Container `worker` prüfen (läuft er? Log). Neue Notizen brauchen normalerweise unter einer Minute. |
| Status **Fehler** an einer Datei oder Notiz | Text ließ sich nicht auslesen (z. B. beschädigte Datei). | Log des Workers lesen, auf der Seite **Neu indexieren** drücken. |
| Status **nicht indexierbar** | Bilder, Archive, gescannte PDFs ohne Text. | Kein Fehler. |
| Sinngemäße Fragen finden zu wenig | Ähnlichkeitsschwelle zu streng für die eigenen Inhalte (Suchseite ohne Einstellung 0,83). | `SEARCH_MIN_SIMILARITY` etwas senken, z. B. `0.80` oder `0.75` — gilt dann für Suchseite und KI-Assistenten. |
| Unsinn findet auf der Suchseite etwas | `SEARCH_MIN_SIMILARITY` ist niedrig gesetzt. | Variable leeren (Standard 0,83 auf der Suchseite) oder höher setzen. |
| Spiegel zeigt einen Fehler beim Abholen | Token abgelaufen, Quelle nicht erreichbar oder zu groß. | Fehlermeldung am Repo lesen, Token in den Einstellungen des Spiegels erneuern ([zugangsdaten.md](zugangsdaten.md#7-token-für-spiegel-privater-repositories)). |
| Texterkennung oder Transkription steht nach einem Absturz des Workers (Stromausfall, `docker kill`) noch auf „läuft“ | Der Auftrag gilt noch als laufend. | Startet derselbe Container neu, geht es nach etwa 10 Sekunden weiter (Log „Aufträge des unerwartet beendeten Vorgängers wieder eingereiht“). Wurde der Container neu erstellt oder war es der letzte Versuch, dauert es bis zu 45 Minuten. |
| Worker-Log „Datenordner gehört zu einer anderen Datenbank“ | Datenordner und Datenbank stammen nicht aus derselben Installation; der Aufräumlauf ist aus Vorsicht gesperrt. | [sicherung.md](sicherung.md#reihenfolge-und-zusammenpassen). |

## Zielseiten gespeicherter Links

Mit **Verwaltung → Administration → Zielseiten gespeicherter Links
abrufen** baut der **Worker** ausgehende Verbindungen auf: je gespeichertem
Link ein HTTP(S)-GET an die Zieladresse, Ports **80/443**, mit dem
User-Agent `Mozilla/5.0 (compatible; DigitalBrain-Linkabruf/1.0)`. Andere
Dienste des Stacks gehen dafür nicht ins Internet. Die Betreiber der Zielseiten
sehen die öffentliche IP-Adresse des Servers. Im Log des Workers erscheinen
die Läufe als `[worker] bookmark.fetch …` mit Ergebnis (`FETCHED`,
`FAILED`, `BLOCKED`, `UNSUPPORTED`) und Grund; das AuditLog hält jeden
Abruf als `bookmark.fetch` fest. Wer den Worker ausgehend beschränken
möchte (Firewall, Docker-Netz), erlaubt ihm 80/443 und DNS — interne Ziele
lehnt die App ohnehin selbst ab.

| Fehlerbild | Ursache | Abhilfe |
|---|---|---|
| Jeder Abruf endet mit „Host … lässt sich nicht auflösen“ oder „Zeitlimit überschritten“ | Der Worker-Container hat keinen Weg ins Internet bzw. kein DNS. | Netz des Containers prüfen (`docker exec digitalbrain-worker-1 node -e "fetch('https://example.org').then(r=>console.log(r.status))"`), Firewall für 80/443 und DNS öffnen. |
| „Interne Adressen werden nicht abgerufen“ bzw. „Der Host zeigt auf eine interne Adresse“ | Gewollt: Ziele im Heimnetz, auf dem Server selbst oder mit privater DNS-Antwort (Split-DNS) werden nie abgerufen. | Kein Fehler. Der Link bleibt gespeichert und mit Titel und Beschreibung durchsuchbar. |
| „Nur der Standard-Port wird abgerufen“ | Adresse mit eigenem Port (z. B. `:8080`). | Kein Fehler — bewusst nicht abgerufen. |
| Status 403 oder 429 bei bestimmten Seiten | Die Seite sperrt unbekannte Abrufer oder begrenzt die Rate. | Später **Neu abrufen**; manche Anbieter erlauben es grundsätzlich nicht. |
| „nicht auswertbar“, „Die Seite enthält keinen lesbaren Text (vielleicht nur mit JavaScript)“ | Die Seite baut ihren Inhalt erst im Browser per JavaScript auf, oder es ist ein Bild/Video. | Kein Fehler; Titel und Beschreibung von Hand ergänzen. |
| Statt des Artikels steht ein Cookie-Banner oder eine Anmeldeseite im Text | Die Seite zeigt ohne Cookies bzw. Anmeldung nur das. | Kein Fehler; der Abruf schickt bewusst keine Cookies und keine Zugangsdaten. |
| Nach dem Einschalten dauert es lange, bis alle alten Links abgerufen sind | Der Bestand wird gedrosselt eingereiht (ein Link alle 3 Sekunden, je Host mit Abstand). | Abwarten; die Seiten aktualisieren sich von selbst. |

## Posteingang (E-Mail per IMAP)

Mit **Verwaltung → Administration → Posteingang** eingeschaltet, verbindet
sich der **Server** (Dienst `app`, nicht der Worker) beim Öffnen des
Posteingangs mit dem Mailserver, den eine Person eingetragen hat — nur über
TLS auf Port **993** oder **143** (STARTTLS), nur zu öffentlichen Adressen
([Beschreibung](../komponenten/posteingang.md)). Wer den App-Container
ausgehend beschränkt, erlaubt ihm dafür 993/143 und DNS. Keine neue Variable.
Fehlermeldungen stehen direkt in der App (Einstellungen → Posteingang), nicht
im Log; Passwörter erscheinen nirgends.

| Fehlerbild | Ursache | Abhilfe |
|---|---|---|
| „Anmeldung abgelehnt“ | Falsches Passwort, oder der Anbieter verlangt ein App-Passwort bzw. lässt IMAP mit Passwort gar nicht zu. | App-Passwort anlegen, IMAP beim Anbieter freischalten ([Hilfe](../anwender/20-posteingang.md#app-passwort)). |
| „Zeitlimit“ oder „nicht erreichbar“ bei jedem Postfach | Der App-Container erreicht 993/143 nicht. | Firewall/Docker-Netz für 993/143 und DNS öffnen. |
| „Dieser Server ist nicht erlaubt“ | Gewollt: Mailserver im eigenen Netz oder mit privater DNS-Antwort werden nie angesprochen. | Kein Fehler — nur öffentliche Mailserver. |
| „Zertifikat … ungültig“ | Selbst ausgestelltes oder abgelaufenes Zertifikat, falscher Name. | Den offiziellen Servernamen des Anbieters verwenden. |
| „Das gespeicherte Passwort lässt sich nicht mehr lesen“ | `AUTH_SECRET` wurde geändert. | Passwort unter Einstellungen → Posteingang neu eingeben. |

## Sicherung nach GitHub

Ist an einem Projekt oder Topic eine **Sicherung nach GitHub** eingerichtet
([Hilfe](../anwender/19-sicherung-nach-github.md),
[Beschreibung](../komponenten/github-sicherung.md)), verbindet sich der
**Worker** per HTTPS (Port 443) **nur** mit `api.github.com` (Prüfung:
Repo privat, Token darf schreiben) und `github.com` (git fetch/push); beim
Einrichten prüft der **Server** einmal `api.github.com`. Keine Variable
nötig; das Token tragen die Verwalter in der App ein, es liegt verschlüsselt
in der Datenbank (geht mit `AUTH_SECRET` verloren wie alle Geheimnisse). Der
Arbeitsordner `DATA_DIR/github-sicherung/` ist nur während eines Laufs
gefüllt und muss nicht gesichert werden. Im Log erscheinen die Läufe als
`[worker] github.backup …`, im AuditLog als `github_backup.run`.

| Fehlerbild | Ursache | Abhilfe |
|---|---|---|
| „GitHub ist nicht erreichbar“ bzw. Zeitlimit | Container erreichen github.com nicht (Firewall, DNS). | Ausgehend 443 zu `api.github.com` und `github.com` für App und Worker freigeben; testen mit `docker exec digitalbrain-worker-1 node -e "fetch('https://api.github.com').then(r=>console.log(r.status))"`. |
| „Ziel ist öffentlich“ | Das Repo ist (inzwischen) öffentlich. | Auf GitHub wieder privat schalten — die App schiebt nie in öffentliche Repos. |
| „GitHub lehnt das Token ab“, „Das Token darf … nicht schreiben“ bzw. „GitHub lehnt das Schreiben ab“ | Fein abgestuftes Token abgelaufen oder ohne „Contents: Read and write“ für dieses Repo. | Neues Token erzeugen und unter **Ziel ändern** eintragen. |
| „Der Branch … weicht vom letzten Stand der Sicherung ab“ | Auf GitHub wurde in den Sicherungs-Branch geschrieben. | Änderungen dort zurücknehmen oder das Ziel entfernen und neu einrichten (dann am besten mit neuem Branch oder leerem Repo). |
| „Die Person, die das Ziel eingerichtet hat, darf es nicht mehr verwalten“ | Verwaltungsrecht entzogen, Konto gesperrt oder gelöscht. | Ein heutiger Verwalter richtet das Ziel neu ein. |

## Google Kalender

| Fehlerbild | Ursache | Abhilfe |
|---|---|---|
| Kalender-Verbindungen stehen nach rund einer Woche auf „getrennt“ | Die Google-App ist im Status „Test“; Refresh-Tokens laufen dann nach 7 Tagen ab. | App veröffentlichen ([zugangsdaten.md](zugangsdaten.md#9-google-kalender), Abschnitt 9.1 Schritt 3). |
| Unter **Einstellungen** fehlt der Reiter **Kalender** | Direktes Eintragen ist nicht eingeschaltet. | Als Admin **Verwaltung → Google Kalender (direkt eintragen)** einschalten; vorher Abschnitt 9.1. |
| Google meldet „redirect_uri_mismatch“, „Zugriff blockiert“ o. Ä. | Einrichtung bei Google unvollständig. | Tabelle „Fehlerbilder“ in [zugangsdaten.md](zugangsdaten.md#94-fehlerbilder). |

## Start und Aktualisieren

| Fehlerbild | Ursache | Abhilfe |
|---|---|---|
| Portainer: „failed to deploy a stack: … removal of container … is already in progress“ | Ein zweites **Pull and redeploy**, während der alte Worker noch herunterfährt. Er darf laufende Jobs bis zu einer Minute zu Ende bringen. | Eine Minute warten, dann **einmal** **Pull and redeploy**. Bleibt ein Container übrig, dessen Name mit einer Kennung und `_` beginnt (z. B. `3f2a1b9c_digitalbrain-worker-1`), ihn unter **Containers** entfernen und noch einmal aktualisieren. |
| Nach dem Update läuft weiter der alte Stand (**Verwaltung → Laufende Version** nennt noch den alten Commit) | **Re-pull image** war aus, oder der Bau auf GitHub war noch nicht fertig. | Im Repository unter **Actions** auf den grünen Haken warten, dann **Pull and redeploy** mit **Re-pull image**. Mit dem Branch `deploy` passiert das nicht ([portainer.md](portainer.md#automatisch-aktualisieren-branch-deploy)). |
| `app` startet nicht: „port is already allocated“ | `APP_PORT` (Standard 3080) ist auf dem Host belegt. | `APP_PORT` auf einen freien Port setzen (z. B. `3081`), Ziel im Proxy anpassen. |
| Compose bricht ab mit „DATA_ROOT fehlt“, „PUBLIC_URL fehlt“, „AUTH_SECRET fehlt“ oder „POSTGRES_PASSWORD fehlt“ | Pflichtvariable leer. | In den Variablen des Stacks setzen ([variablen.md](variablen.md#pflicht)). |
| `app` wartet lange, Log „Sicherung angefordert, warte …“ | Vor Migrationen wartet die App auf den Dump (höchstens 15 Minuten). | Log von `backup` prüfen. Notfalls `BACKUP_BEFORE_MIGRATE=false`. |
| `app` endet mit „Migration fehlgeschlagen“ | Eine Migration lief nicht durch. Die Daten bleiben unverändert, vorher wurde ein Dump angelegt. | Log von `app` lesen; der Dump liegt unter `backups/`. `RUN_MIGRATIONS=false` nur zur Fehlersuche. |
| `app` endet mit „Datenbank nach 60s nicht erreichbar“ | Dienst `db` läuft nicht oder Passwort falsch. | Log von `db` prüfen. Wurde `POSTGRES_PASSWORD` nach dem ersten Start geändert, auch in der Datenbank ändern ([zugangsdaten.md](zugangsdaten.md#1-datenbank-passwort)). |
| `backup` bleibt ungesund, `app` startet nicht | Der erste Dump gelingt nicht (Datenbank, Platz auf dem Datenträger). | Log von `backup`; er versucht es jede Minute erneut. |
| Ein beendeter Container eines alten Dienstes (`init`, `backup-db`, `backup-schedule`) bleibt in der Liste | Umstieg von einem älteren Stack. | Container einmal löschen oder beim Aktualisieren **Prune services** einschalten. |
| Seiten laden, aber Knöpfe oder Editoren reagieren nicht | Content-Security-Policy blockiert etwas (Meldung in der Konsole des Browsers). | Als Not-Schalter `CSP_MODE=report-only`, dann Fehler melden. |

## Datenordner und Rechte

Auf dem Host muss nur `DATA_ROOT` existieren. Die Unterordner entstehen von
selbst:

| Ordner | Wer legt ihn an |
|---|---|
| `postgres/` | das Postgres-Image beim ersten Start (über `PGDATA`) |
| `backups/` | der Dienst `backup` bei jedem Start |
| `app/` mit `files/`, `repos/`, `drops/`, `.backup/` | `app` und `worker` beim Start (als root), danach übereignet an uid 1000 |
| `app/teilen/` | die App bei Bedarf (Teilen vom Handy) |

| Fehlerbild | Ursache | Abhilfe |
|---|---|---|
| Log „FEHLER: uid 1000 kann nicht in /srv/data/app schreiben (ACLs oder Netzlaufwerk ohne chown?)“ | Freigegebener Ordner mit ACLs (Synology) oder Netzlaufwerk, auf dem `chown` nicht wirkt. | Ordner `DATA_ROOT` für uid 1000 schreibbar machen bzw. die ACLs entfernen, oder einen lokalen Ordner nehmen. |
| Nach einer Wiederherstellung gehören Dateien root | Mit root zurückkopiert. | Nichts tun: Beim nächsten Start übereignet `app` alles uid 1000. |

## Sicherung zurückspielen

Schritt für Schritt in [sicherung.md](sicherung.md#wiederherstellen):
App und Worker anhalten, Datenbank leeren und Dump einspielen,
Datenordner zurückkopieren, wieder starten, mit `/api/health` prüfen.

## Weiter

- [portainer.md](portainer.md): Einrichtung und Aktualisieren
- [reverse-proxy.md](reverse-proxy.md): Proxy-Beispiele
- [claude-connector.md](claude-connector.md#fehlersuche): Fehler beim
  claude.ai-Connector
