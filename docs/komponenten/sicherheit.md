# Sicherheits-Kopfzeilen (CSP & Co.)

**Zweck:** Eingeschleustes HTML/Skript (XSS) soll nichts ausführen können,
die App lässt sich nicht fremd einbetten, Geräte-APIs bleiben gesperrt.

## Sicherheit auf einen Blick

Diese Seite beschreibt die Kopfzeilen. Die übrigen Schutzschichten stehen
bei ihren Bereichen:

| Schicht | Wo beschrieben |
|---|---|
| Anmeldung nur für Eingeladene, Datenbank-Sitzungen, Rückkehr-Adresse geprüft | [anmeldung.md](anmeldung.md) |
| Zweiter Faktor (TOTP), Sperre nach Fehlversuchen, Wiederherstellungscodes gehasht | [mfa.md](mfa.md) |
| Rechte an genau einer Stelle, Unsichtbares als 404 mit demselben Wortlaut wie Unbekanntes | [rechte.md](rechte.md) |
| Ändernde Anfragen mit Sitzungs-Cookie nur mit eigenem `Origin` (CSRF), Ausnahmen einzeln begründet, per Test erzwungen | [http.md](http.md) |
| Private Projekte: Admins ohne Mitgliedschaft sehen nur Name, Eigentümer, Datum (Schutz in der App, keine Verschlüsselung) | [unten](#private-projekte-und-ihre-grenze), [projekte-topics.md](projekte-topics.md#private-projekte) |
| API-Keys nur als Hash, Scopes, sofortiger Widerruf | [api-keys.md](api-keys.md) |
| Repo-Zugriffstokens: nur Hash, eigene Akteur-Art (überall sonst abgelehnt), nur Git an einem Repo, Minimum aus Token-Recht und Rolle der Person bei jedem Aufruf, Ablauf Pflicht (höchstens ein Jahr), fremdes Repo = dieselbe 404 wie unsichtbar, Fehlversuche begrenzt, nie als Bearer an MCP, nie im Log oder AuditLog | [git.md](git.md#zugriffstokens), [rechte.md](rechte.md) (Regel 9) |
| Geheimnisse verschlüsselt (AES-256-GCM, Schlüssel aus `AUTH_SECRET`) | `lib/crypto/secret-box.ts`, [../betrieb/sicherung.md](../betrieb/sicherung.md#auth_secret-geändert-oder-verloren) |
| Begrenzungen (Anmeldung, Suche, Uploads, Fehlversuche bei Git und MCP), Client-Adresse nach `TRUST_PROXY` | [betrieb.md](betrieb.md#begrenzungen-und-client-adresse), [../betrieb/reverse-proxy.md](../betrieb/reverse-proxy.md#trust_proxy) |
| Markdown ohne rohes HTML, rehype-sanitize; Mermaid nur als Bild | [notizen.md](notizen.md), [grafiken.md](grafiken.md) |
| Auslieferung von Dateien: nur Harmloses inline, eigene CSP mit `sandbox` | [dateien.md](dateien.md) |
| HTML-Dateien ausführen: nur nach Klick, im Rahmen ohne eigene Herkunft und ohne Netz | [unten](#html-vorschau) |
| Git nur mit Argumentlisten, Spiegel nur `https://` zu öffentlichen Adressen | [git.md](git.md) |
| Links: Abruf der Zielseiten nur eingeschaltet, nur öffentliche Adressen (SSRF-Schutz), Seitentext nie als HTML | [unten](#ausgehende-abrufe-von-zielseiten), [links.md](links.md#zielseiten-abrufen) |
| MCP: Origin-Prüfung, Daten-Markierungen gegen Prompt-Injection, kein Löschen | [mcp.md](mcp.md) |
| MCP-Binärdateien: Upload-Adresse ohne Anmeldung nur mit einmaligem Token (nur Hash gespeichert, 10 min, atomar eingelöst, immer dieselbe 404, Fehlversuche begrenzt, Akteur frisch aus dem Key); Laden von Adressen nur mit Zielseiten-Schalter **und** Key-Fähigkeit, SSRF-Schutz wie beim Link-Abruf | [unten](#binärdateien-per-mcp), [mcp.md](mcp.md#binärdateien) |
| KI-Endpunkte: nur Admin, Heimnetz-Adressen bewusst erlaubt, Schlüssel verschlüsselt, keine Werkzeuge fürs Modell, Ausgabe nie als HTML | [unten](#ausgehende-anfragen-an-ki-endpunkte), [llm.md](llm.md) |
| Teilen-Ziel: nichts Dauerhaftes vor Bestätigung | [mobil-pwa.md](mobil-pwa.md) |
| Öffentliche Teilen-Links: Standard aus, Abruf nur über den Hash, Token sonst nur verschlüsselt und nur für den Ersteller sichtbar (Auszug plus `AUTH_SECRET` verrät aktive Links), immer dieselbe 404, enger Lesepfad, Passwort mit Ratenbegrenzung, Dateien nur nach aktuellem Text, kein Referrer, `noindex` | [unten](#öffentliche-teilen-links), [teilen-links.md](teilen-links.md) |
| Google Kalender: eigener OAuth-Ablauf mit PKCE, nur feste Google-Hosts | [kalender.md](kalender.md) |
| Push-Erinnerungen: nur bekannte Push-Dienste der Browser, Nutzlast Ende-zu-Ende verschlüsselt | [unten](#push-mitteilungen-erinnerungen), [erinnerungen.md](erinnerungen.md) |
| Sicherung nach GitHub: nur feste GitHub-Hosts, nur private Repos, Token verschlüsselt und nie in URL oder Meldungen | [unten](#sicherung-nach-github), [github-sicherung.md](github-sicherung.md) |
| Posteingang: nur lesend, nur TLS (993/STARTTLS-Pflicht auf 143), nur öffentliche Mailserver (SSRF-Schutz wie beim Link-Abruf), Passwort verschlüsselt, Mail nur als Text, kein MCP | [unten](#posteingang-imap), [posteingang.md](posteingang.md) |
| Server und Worker nie als root | [betrieb.md](betrieb.md) |

## Seiten (`proxy.ts`, `lib/csp.ts`)
Für alle Seiten (nicht `/api`, nicht `/_next/static`) setzt der Proxy (bis Next.js 15 „Middleware“)
(Node-Laufzeit) je Anfrage eine neue Nonce und schickt die Richtlinie auf
der Anfrage mit (Next.js hängt die Nonce an seine Skripte) und auf der
Antwort an den Browser. Ohne Sitzung erreichbar sind nur `/login`,
`robots.txt` und die PWA-Dateien (`/manifest.webmanifest`, `/sw.js`,
`/offline.html`, `/icons/…`; ohne Nutzerdaten, siehe
[mobil-pwa.md](mobil-pwa.md)), die Rechtstexte und — eng — die Seite
öffentlicher Teilen-Links `/s/<token>` samt den Einträgen eines geteilten
Topics `/s/<token>/eintrag/<art>/<id>` (die Unterpfade
`…/datei/<id>`, `…/vorschau/<id>` und `…/zugang` sowie `/s/vorschau/<ticket>`
sind Route-Handler mit eigenen Kopfzeilen und laufen am Proxy vorbei, siehe [unten](#öffentliche-teilen-links)). Dazu:

- `Strict-Transport-Security: max-age=31536000` — nur wenn `AUTH_URL`
  (`PUBLIC_URL`) mit `https://` beginnt (sonst sperrte sich eine
  http-Installation im LAN aus), ohne `includeSubDomains`.
- `Permissions-Policy`: Kamera, Ort, Zahlung, USB, Seriell,
  Bluetooth, HID, MIDI, Bewegungssensoren aus (Zwischenablage bleibt).
  Mikrofon nur für die eigene Herkunft (`microphone=(self)`): Diktieren in
  der Schnelleingabe ([schnelleingang.md](schnelleingang.md#diktieren), Web
  Speech API); eingebettete fremde Seiten bekommen es nie, und der Browser
  fragt trotzdem erst nach der Erlaubnis. **Beim Diktieren verarbeitet der
  Erkennungsdienst des Browsers (bei Chrome: Google) die Sprache; die App
  selbst speichert keine Aufnahme** und bekommt nur den erkannten Text ins
  Feld. Die CSP braucht dafür keine Freigabe (kein `connect-src`): Mit dem
  Dienst spricht der Browser selbst, nicht die Seite.
- `Cross-Origin-Opener-Policy: same-origin` (Anmeldung über
  Weiterleitungen, keine Popups).
- Weiterhin global (`next.config.mjs`): `X-Frame-Options: DENY`,
  `Referrer-Policy: same-origin`, `X-Content-Type-Options: nosniff`.

Richtlinie (Produktion):

| Direktive | Wert | Grund |
|---|---|---|
| `script-src` | `'self' 'nonce-…' 'strict-dynamic' 'wasm-unsafe-eval'` | nur Skripte mit Nonce und was sie nachladen; WebAssembly für Excalidraw-Schriften (kein JS-`eval`) |
| `style-src` | `'self' 'unsafe-inline'` | React-`style`-Attribute, Excalidraw/Mermaid setzen Stile |
| `img-src` | `'self' data: blob: https:` | Mermaid-SVG als Data-URL, QR-Code, Excalidraw-/Transfer-Bilder; externe Bilder in Markdown-Notizen (gab es schon immer) |
| `font-src` | `'self' data:` | Excalidraw-Schriften über die eigene Route |
| `connect-src` | `'self' ws(s)://<host> data: blob:` | Route-Handler, WebSocket `/api/ws` (ausdrücklich für ältere Safari), Excalidraw lädt Bilder aus Data-/Blob-URLs |
| `worker-src` | `'self' blob:` | Excalidraw-Worker; pdf.js-Worker (`/api/pdfjs/…`); Service Worker `/sw.js` (PWA) |
| `manifest-src` | `'self'` | Web-App-Manifest |
| `frame-src` | `'self'` | [HTML-Vorschau](#html-vorschau). **Nie um fremde Adressen erweitern:** Nur das hindert das HTML daran, seinen Rahmen nach außen zu lenken |
| `object-src`, `base-uri` | `'none'` | |
| `form-action` | `'self'` + github.com, accounts.google.com | Server Actions, OAuth-Weiterleitung ohne JS |
| `frame-ancestors` | `'none'` | nicht einbettbar |
| | `upgrade-insecure-requests` | nur bei https |

Der Host für `ws(s)://` kommt aus `X-Forwarded-Host`/`Host` und wird streng
geprüft (sonst entfällt er). Im Dev-Server zusätzlich `'unsafe-eval'` und
`ws:`/`wss:` (HMR).

**Bewusst blockiert, ohne dass etwas bricht** (E2E geprüft): die
esm.sh-Ausweichadressen der Excalidraw-Schriften (Chromium meldet sie beim
Anlegen der Schriften; sie verlassen den Browser nie) und `eval`-Proben von
zod und der Emscripten-Schriftzerlegung im Grafik-Editor bzw. in der
Grafik-Übersicht, wenn der Browser dort eine fehlende Excalidraw-Vorschau
zeichnet (sie weichen aus;
eine Freigabe nur für den Editor ginge nicht, weil die CSP eines Dokuments
nach clientseitiger Navigation bestehen bleibt).

**PDF-Betrachter (pdf.js):** braucht keine Änderung der Seiten-Richtlinie.
pdf.js 6 nutzt kein `eval` (die Option `isEvalSupported` gibt es nicht mehr),
WebAssembly-Dekoder fallen unter das vorhandene `'wasm-unsafe-eval'`, der
Worker kommt aus derselben Herkunft (`worker-src 'self'`), Schriften über
`FontFace` aus Binärdaten. Der Worker hat eine eigene Richtlinie aus seiner
Skript-Antwort (`default-src 'none'; script-src 'self' 'wasm-unsafe-eval';
connect-src 'self'`, mit `CSP_REPORT=log` auch `report-uri`). E2E geprüft:
keine Verstöße ([dateien.md](dateien.md)).

**API:** keine Seiten-Richtlinie. Auslieferungen von Dateien/Transfer/Repos
setzen eine eigene CSP (`sandbox`; PDF keine, der Betrachter des Browsers braucht
Skripte), siehe [dateien.md](dateien.md). Einbetten lässt sich davon nichts, auch
nicht von der App selbst: Es gilt das globale `X-Frame-Options: DENY`. Einzige
Ausnahme ist die HTML-Vorschau. Ein Route-Handler kann den Wert nicht ändern,
`next.config.mjs` geht vor.

## HTML-Vorschau

Hochgeladenes HTML gilt immer als nicht vertrauenswürdig, egal wer es
hochgeladen hat. Ausgeführt wird es nur auf Knopfdruck
([dateien.md](dateien.md#html-vorschau)) und nur so:

| Schicht | Wirkung |
|---|---|
| `<iframe sandbox="allow-scripts" allow="" referrerpolicy="no-referrer">` | eigene, undurchsichtige Herkunft (`null`): kein Zugriff auf Cookies, Speicher und Seite der App; keine Fenster, Formulare, Downloads, Umlenken der Hauptseite; keine Browser-Funktionen (Kamera, Vollbild …) |
| `sandbox allow-scripts` auch in der Kopfzeile | dasselbe, wenn jemand die Adresse direkt öffnet |
| `default-src 'none'`, erlaubt nur Inline-Skript und -Stil, `data:`/`blob:` für Bilder und Medien, `data:` für Schriften | keine Anfragen, weder an die App noch nach außen |
| `frame-src 'self'` der **umgebenden Seite** | Der Rahmen lässt sich nicht auf eine fremde Adresse lenken. Die Richtlinie des HTML selbst kann das nicht verhindern. Deshalb fehlt der Knopf, wenn `CSP_MODE` nicht `enforce` ist |
| `X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'` | nur die App bettet ein (überschreibt das globale `DENY`) |
| keine postMessage-Schnittstelle, nichts in der Adresse außer Datei-Id und Fassung | das HTML erfährt nichts über Person oder Sitzung |
| `private, no-store`; der Service Worker fasst `/api/` nicht an und speichert Navigationen nie | keine Kopie bleibt liegen |

Die Werte stehen an einer Stelle: `HTML_PREVIEW_HEADERS` in `lib/csp.ts`. Nur
`X-Frame-Options` und `Referrer-Policy` wiederholt `next.config.mjs` für diese
Adressen, weil Next seine globalen Kopfzeilen nicht durch die eines Route-Handlers
ersetzt (ein Test hält beide gleich). Nie
`allow-same-origin` ergänzen: Zusammen mit `allow-scripts` hebt es die
Abschottung ganz auf.

**Rahmen auf eine Adresse der App lenken** erlaubt `frame-src 'self'`. Es bringt
nichts: Seiten der App lassen sich nicht einbetten (`frame-ancestors 'none'`),
und weil die Navigation von einer fremden Herkunft (`null`) ausgeht, gilt sie als
nicht angemeldet; `/api/…` antwortet 401. Chromium und Firefox lassen dafür das
Sitzungs-Cookie (`SameSite=Lax`) weg. WebKit schickt es mit, deshalb verwirft der
Server die Cookies solcher Anfragen selbst: `Sec-Fetch-Site: cross-site` und ein
Rahmen als Ziel (`dropCookiesInForeignFrame` in `lib/http/origin.ts`, aufgerufen in
`server.ts` vor allen Wegen). Lesen könnte das HTML die Antwort ohnehin nicht, es
ist dann schon ersetzt; ohne die Regel könnte es aber `GET`-Adressen im Namen der
angemeldeten Person auslösen.

**Teilen-Links: kein Token im Rahmen.** Das HTML kann seine eigene Adresse lesen
(`location.href`). Stünde dort `/s/<token>/…`, hätte es den ganzen Link, bei
einem geteilten Topic also alles darin. Hinausschicken ließe es sich über die
Lücken unten oder, direkt geöffnet, durch Weiterleiten des eigenen Fensters.
`/s/<token>/vorschau/<id>` prüft deshalb nur (wie die Dateiroute, samt Passwort)
und leitet auf `/s/vorschau/<ticket>` weiter. Das Ticket ist signiert (HMAC,
Schlüssel wie das Zugangs-Cookie), gilt eine Minute und nur für diese Datei; beim
Einlösen gelten Widerruf, Ablauf, Schalter und Reichweite des Links noch einmal.
Wer es abfängt, bekommt nur die Datei, die er schon hat. Es enthält die internen
Ids von Freigabe und Datei, die allein nichts öffnen.

**Bekannte Grenzen:**

- Die CSP deckt nicht jeden Kanal ab: WebRTC und das Vorab-Auflösen von Namen
  (DNS-Prefetch, Preconnect) können je nach Browser trotzdem nach außen gehen.
  Mitgeben kann das HTML dabei nur, was es kennt: seinen eigenen Inhalt, seine
  Adresse und was jemand in die Vorschau eintippt.
- Direkt geöffnet (nicht im Rahmen) kann das HTML das eigene Fenster auf eine
  fremde Adresse weiterleiten. Das verhindert keine Kopfzeile. Die App verlinkt
  die Adresse deshalb nirgends.
- Das HTML kann eine Anmeldung nachahmen. Dagegen hilft nur, dass die Leiste mit
  „Läuft abgeschottet“ auch im Vollbild stehen bleibt.
- Endlosschleifen: Chromium rechnet solche Rahmen am Desktop in einem eigenen
  Prozess, in anderen Browsern kann der Tab stehen bleiben.
- Browser auf WebKit-Basis ohne `Sec-Fetch-…` (ältere Fassungen; ebenso Zugriff
  über `http` ohne `localhost`): Lenkt das HTML seinen Rahmen auf eine App-Adresse,
  kann das Cookie mitgehen. Angezeigt oder gelesen wird die Antwort trotzdem nicht.
- Echtes Safari (macOS, iOS) ist nicht geprüft, siehe unten.

**Geprüfte Browser** (30.12.2026, `e2e/html-vorschau.spec.ts`; Firefox und WebKit
nur auf Abruf, [tests.md](tests.md#html-vorschau-in-firefox-und-webkit)):

| Angriffspunkt | Chromium 159.0.8154.6 | Firefox 159.0 | WebKit 27.2 |
|---|---|---|---|
| Cookie, `localStorage`, `sessionStorage`, IndexedDB, Elternseite lesen | scheitert | scheitert | scheitert |
| `fetch` an die App und an eine fremde Adresse | scheitert | scheitert | scheitert |
| Bild von fremder Adresse und aus der App | scheitert | scheitert | scheitert |
| Skript, Kindrahmen, Beacon, WebSocket, Formular nach außen | scheitert | scheitert | scheitert |
| `window.top` umlenken, neues Fenster | scheitert | scheitert | scheitert |
| eigenen Rahmen auf eine fremde Adresse lenken | scheitert | scheitert | scheitert |
| eigenen Rahmen auf eine App-Adresse lenken | ohne Anmeldung, nicht angezeigt | ebenso | ebenso, **erst durch die Regel im Server** |
| direkt geöffnet: Speicher, `fetch`, Bild, neues Fenster | scheitert | scheitert | scheitert |
| Teilen-Link: alles oben, Token im HTML erfahren | scheitert | scheitert | scheitert |
| harmlose Datei mit CSS, Skript, SVG-Animation, Vollbild | läuft | läuft | läuft |

**Playwright-WebKit ist kein echtes Safari und kein iOS**: derselbe Browserkern in
einem eigenen Bau, hier unter Windows, mit anderer Netzschicht. Das Ergebnis ist
ein Hinweis, kein Nachweis für iPhone und Mac. Ob auch Safari das Cookie
mitschickt, ist offen; die Regel im Server schadet in keinem Fall.

## Schalter
- `CSP_MODE` = `enforce` (Standard) | `report-only` | `off` — Not-Schalter
  ohne neues Image.
- `CSP_REPORT=log` — Verstöße per `report-uri /api/csp-report` melden, der
  Server schreibt je verschiedenem Verstoß eine Zeile `[csp] …` ins Log
  (höchstens 500 je Stunde). Ohne Schalter antwortet die Route 404.
  `scripts/e2e.mjs` setzt ihn, zählt die Zeilen und lässt den Lauf bei
  unerwarteten Verstößen scheitern.

## Tests
`tests/misc/csp.test.ts` (Richtlinie, Host-Prüfung, Modus, HSTS, Berichte),
`tests/misc/bookmark-fetch.test.ts` (SSRF-Prüfung des Link-Abrufs, siehe
[links.md](links.md#zielseiten-abrufen)),
`tests/db/html-preview.db.test.ts` und `e2e/html-vorschau.spec.ts` (HTML-Vorschau,
Angriffsdatei im Rahmen und direkt geöffnet),
`e2e/sicherheit.spec.ts` (Kopfzeilen, neue Nonce je Antwort, keine
Richtlinie an der API, eingeschleustes Inline-Ereignis wird blockiert) und
der E2E-Gesamtlauf mit Auswertung aller gemeldeten Verstöße.

## Ausgehende Abrufe von Zielseiten

Ist **Zielseiten gespeicherter Links abrufen** eingeschaltet (Standard aus,
[links.md](links.md#zielseiten-abrufen)), verbindet sich der **Worker** mit
Adressen, die Nutzer (oder per API-Key ein KI-Assistent) gespeichert haben —
die klassische Lage für Server-Side Request Forgery. Schutz in
`lib/bookmarks/fetch-http.ts` (`checkTarget`, `safeFetch`), geprüft für die
gespeicherte Adresse und **jedes** Weiterleitungsziel:

| Prüfung | Wirkung |
|---|---|
| Schema `http`/`https`, keine Zugangsdaten | kein `file:`, `gopher:` …; kein Mitschicken von Geheimnissen |
| nur Standard-Port des Schemas | keine internen Dienste auf Sonderports (Datenbank, Docker-API, Router-Oberfläche) |
| keine internen Namen | `localhost`, `*.local`, `*.internal`, `*.lan`, `*.home.arpa`, Namen ohne Punkt |
| DNS: **jede** Adresse öffentlich (`isPublicAddress`, wie der Git-Spiegel) | Loopback, privat, Link-Local inkl. Cloud-Metadaten `169.254.169.254`, CGNAT, Multicast, reserviert, Dokumentation; IPv6 ULA/Link-Local; IPv4-mapped, NAT64, 6to4 mit eingebetteter IPv4; Kurzformen wie `0x7f000001` normalisiert der URL-Parser vorher |
| Verbindung nur zu den geprüften Adressen (eigener `lookup`) | kein zweites DNS — DNS-Rebinding zwischen Prüfung und Verbindung greift nicht; TLS prüft trotzdem den Hostnamen |
| Weiterleitungen von Hand, höchstens 5, jede neu geprüft | keine Umleitung ins interne Netz |
| 15 s gesamt, 3 MB **entpackt**, Abbruch beim Lesen | kein Hängenlassen, keine Speicherflut, keine gzip-Bombe |
| nur `text/html`, `application/xhtml+xml`, `text/plain`, `application/pdf` | keine Binärdaten, keine Skripte |
| GET ohne Cookies, Referer, Anmeldung; neutraler User-Agent; eigene Verbindung je Abruf | keine Daten der Nutzer oder der Instanz nach außen |

YouTube-Untertitel an Links ([links.md](links.md#youtube-untertitel)) nutzen
denselben Weg als `safeRequest` (POST an den Player-Endpunkt, eigene
Kopfzeilen und Inhaltstypen `application/json`, `text/xml`) — mit allen
Prüfungen oben und zusätzlich einer **Host-Liste** nur mit
`www.youtube.com`, die auch für jede Weiterleitung gilt; POST folgt keiner
Weiterleitung. Abrufadressen der Spuren aus der Antwort müssen https,
diesen Host und den Pfad `/api/timedtext` haben. Test-Ausnahme
`YOUTUBE_TEST_ORIGIN` wie unten, nur mit Test-Datenbank.

Der abgerufene Text ist **fremder Inhalt**: Die Oberfläche zeigt ihn nur als
Textknoten (kein HTML, keine Links daraus), MCP nur in Daten-Markierungen
mit dem Zusatz „third-party website“ und nur auf Wunsch. Steuerzeichen werden
entfernt. Ausnahme nur für Tests: `BOOKMARK_FETCH_TEST_ORIGIN` gibt genau
einen Ursprung `http://127.0.0.1:<port>` frei und wirkt nur mit einer
`_e2e`/`_test`-Datenbank. Der Abruf nutzt keine Proxy-Variablen der
Umgebung (ein Proxy würde selbst auflösen und die Prüfung umgehen). Wer
mehr will, erlaubt dem Worker-Container ausgehend nur die Ports 80/443
([../betrieb/fehlersuche.md](../betrieb/fehlersuche.md)).

**Termine und Google Kalender** ([kalender.md](kalender.md)): Der
vorausgefüllte Google-Kalender-Link ist eine Navigation in einem neuen Tab
(`noopener noreferrer`), kein eingebetteter Inhalt — die CSP bleibt
unverändert. Das direkte Eintragen verbindet sich per Link
(`/api/kalender/google/verbinden` → `accounts.google.com`, schon in
`form-action` für die Anmeldung); der Server ruft ausschließlich die festen
Adressen `oauth2.googleapis.com` und `www.googleapis.com/calendar/v3` auf
(Zeitlimit, keine Weiterleitungen). Die Ausnahme für den Test-Schein-Server
(`GOOGLE_CALENDAR_TEST_BASE_URL`) wirkt nur mit einer `_e2e`/`_test`-Datenbank
und nur für localhost.

## Binärdateien per MCP

**Laden von Adressen** (`url` bei `upload_file`/`replace_file`): Hier
verbindet sich der **Server-Prozess** (nicht der Worker) mit einer Adresse,
die ein KI-Assistent nennt. Freigabe nur, wenn der Zielseiten-Schalter an ist
**und** der Key die Fähigkeit „Darf Dateien von Adressen laden“ hat (Regel
5c, [rechte.md](rechte.md)) — ein Modell, das fremde Adressen aufruft, ist
ein möglicher Abflusskanal für Gelesenes. `safeDownload` nutzt denselben
Kern wie oben (`openSafeResponse`): alle Prüfungen der Tabelle, aber **nur
`https://`** (auch für Weiterleitungen), beliebige Inhaltstypen,
`Accept-Encoding: identity`, 45 s gesamt und `MCP_URL_UPLOAD_MAX_BYTES`
(Standard 50 MB, höchstens `MAX_UPLOAD_BYTES`) entpackt, Abbruch beim Lesen.
Der `Content-Type` der Gegenseite bestimmt nicht die Auslieferung (MIME-Typ
nach Dateiname). Rechte, Ziel und `base_version` werden **vor** dem Abruf
geprüft; Anfragegrenze 20 je 10 min und Key. Das AuditLog hält Ursprung und
Pfad fest, die Query nur als Länge (Signaturen sind Zugangsdaten).

**Upload-Adresse** (`PUT /api/mcp/upload/<token>`): der einzige schreibende
Eingang ohne Sitzung und ohne Bearer. Das Token (32 Zufallsbytes) ist die
Berechtigung: nur sein SHA-256 liegt in der Datenbank, nie im Log; gültig
10 Minuten, genau einmal (bedingtes `UPDATE`); unbekannt, abgelaufen oder
benutzt ergibt dieselbe 404, nach 20 Fehlschlägen in 10 min je Absender
ohne Datenbankzugriff. Der Akteur entsteht beim Einlösen neu aus dem Key
(Widerruf, Ablauf, gesperrter Nutzer, geänderte Scopes greifen sofort); das
Ziel prüft `lib/access` wie bei jedem Upload. Kein Cookie wird gelesen, ein
fremder `Origin` ergibt 403. Größe hart bei `MAX_UPLOAD_BYTES`, Antwort
`no-store`, `nosniff`, `no-referrer`. Wer die Adresse sieht (z. B. im
Verlauf des Assistenten), kann sie bis zum Einlösen nutzen — deshalb kurze
Frist und Einmaligkeit.

## Push-Mitteilungen (Erinnerungen)

Der **Worker** (Erinnerungen) und der **Server** („Testmitteilung senden“)
schicken Web-Push-Nachrichten an die Adresse, die der Browser beim
Einschalten angelegt hat. Diese Adresse kommt von außen — deshalb
(`lib/push/hosts.ts`, `lib/push/send.ts`, `lib/push/subscriptions.ts`):

| Prüfung | Wirkung |
|---|---|
| nur `https`, Standard-Port, keine Zugangsdaten, höchstens 1000 Zeichen | kein Ansprechen interner Dienste |
| Host nur aus der Liste: `fcm.googleapis.com`, `push.services.mozilla.com` und `*.push.services.mozilla.com`, `*.notify.windows.com`, `*.push.apple.com` | kein SSRF über erfundene Abo-Adressen; geprüft beim Speichern und vor jedem Versand |
| keine Weiterleitungen, Zeitlimit 10 s, keine Proxy-Variablen, Antwort wird verworfen | keine Umleitung, kein Hängenlassen |
| Nutzlast `aes128gcm` mit den Schlüsseln des Abos verschlüsselt, VAPID-Signatur (ES256) | der Push-Dienst sieht Geräteadresse und Größe, nie den Inhalt |
| ein Abo wechselt das Konto nur, wenn Adresse **und** beide Schlüssel (`p256dh`, `auth`) stimmen; Ablehnung mit derselben Meldung wie bei unbekanntem Push-Dienst | wer nur die Adresse kennt, kann ein fremdes Gerät nicht stumm schalten ([erinnerungen.md](erinnerungen.md#abos-tabelle-pushsubscription)) |
| privater VAPID-Schlüssel nur verschlüsselt in der Datenbank (secret-box, Zweck `push.vapid`) | |

**CSP unverändert:** Das Abo legt der Browser selbst bei seinem Push-Dienst
an (keine Verbindung der Seite, `connect-src` bleibt `'self'`), Mitteilungen
zeigt der Service Worker (`worker-src 'self'`). Test-Ausnahme
`PUSH_TEST_ORIGIN` nur mit `_e2e`/`_test`-Datenbank und nur `127.0.0.1`
([erinnerungen.md](erinnerungen.md#erlaubte-push-dienste)).

## Ausgehende Anfragen an KI-Endpunkte

Mit eingerichteten KI-Endpunkten ([llm.md](llm.md)) schicken Server
(Antworten in der Suche) und Worker (Kurzfassungen) Inhalte an die Adresse,
die ein **Admin** eingetragen hat. Anders als beim Link-Abruf sind Adressen
im eigenen Netz hier **gewollt** (ein Rechner mit Ollama oder LM Studio im
Heimnetz) — deshalb gibt es bewusst keinen SSRF-Filter auf private
Adressen. Stattdessen:

| Maßnahme | Wirkung |
|---|---|
| Nur Admins über die Web-Sitzung legen Endpunkte an und ändern Adressen (AuditLog) | Nutzer und KI-Assistenten (API-Keys) können den Server nicht auf beliebige Ziele lenken |
| Nur `http`/`https`, keine Zugangsdaten, keine Parameter in der Adresse | kein `file:` o. Ä.; Geheimnisse gehören ins Schlüsselfeld |
| Schlüssel verschlüsselt (secret-box, Zweck `llm.endpoint`), nie an den Browser, nie ins Log oder AuditLog | auch ein Datenbank-Auszug ohne `AUTH_SECRET` verrät ihn nicht |
| Zeitlimit je Anfrage, Antwortgröße begrenzt, Weiterleitungen werden nicht verfolgt, keine Proxy-Variablen | kein Hängenlassen, kein Umlenken |
| Inhalte gehen nur an den am Ort wirksamen Endpunkt (`effectiveLlm`) | Datenschutz-Zusage je Projekt/Topic |
| Inhalte im Prompt zwischen Daten-Markierungen mit Zufallskennung; **keine Werkzeuge** fürs Modell | Prompt-Injection kann nichts auslösen — es gibt nichts auszulösen |
| Ausgabe nur als Text: Kurzfassungen als Textknoten, Antworten als Markdown ohne fremde Links und Bilder | nichts wird nachgeladen, CSP unverändert |

Ein Admin, der einen fremden Dienst einträgt, sendet damit Inhalte der
zugewiesenen Orte dorthin; die Datenschutzerklärung nennt das.

## Sicherung nach GitHub

Mit einem eingerichteten Ziel ([github-sicherung.md](github-sicherung.md))
schickt der **Worker** Inhalte eines Projekts oder Topics in ein GitHub-Repo.

| Maßnahme | Wirkung |
|---|---|
| Nur feste Hosts `api.github.com` und `github.com`, nur `https`, keine Weiterleitungen (API und git), Zeitlimits | kein Umlenken auf andere Server; die Repo-Angabe wird streng zerlegt (Besitzer/Name nach GitHub-Regeln, keine Zugangsdaten, kein Port) |
| Vor dem Einrichten und vor **jedem** Push: Repo vorhanden, `private: true`, Schreibrecht des Tokens | kein Abfluss in ein öffentliches Repo, auch nicht, wenn es später öffentlich geschaltet wird |
| Einrichten nur Verwalter über die Web-Sitzung (private Projekte: nur Eigentümer), AuditLog | KI-Assistenten und Bearbeiter können kein neues Ziel setzen; „Jetzt sichern“ schickt nur dorthin, wo ein Verwalter es erlaubt hat |
| Inhalt mit den Rechten der einrichtenden Person **zum Zeitpunkt des Laufs** | wer das Verwaltungsrecht verliert, dessen Ziel sichert nichts mehr |
| Token verschlüsselt (secret-box, Zweck `github.backup`), nie an den Browser, ins Log oder AuditLog; an git nur als Kopfzeile über die Umgebung des Aufrufs, nie in URL, Argumenten oder `.git/config`; Meldungen geschwärzt | auch ein Datenbank-Auszug ohne `AUTH_SECRET` oder eine Fehlermeldung verrät es nicht |
| Push ohne Force; weicht der Branch vom letzten Stand ab, Abbruch | auf GitHub Geändertes wird nie überschrieben |
| Arbeitsordner nur aus der Ziel-Id, Pfade aus Titeln gehen nur als Daten an git | kein Schreiben außerhalb von `DATA_DIR/github-sicherung` |

Test-Ausnahmen (`GITHUB_BACKUP_TEST_API_URL` nur `http://127.0.0.1:<port>`,
`GITHUB_BACKUP_TEST_GIT_ROOT` nur absoluter Ordner) wirken nur mit einer
`_e2e`/`_test`-Datenbank. Wer GitHub vertraut, vertraut dort auch dem
Betreiber: Private Repos sind für GitHub lesbar.

## Posteingang (IMAP)

Ist der Posteingang eingeschaltet ([posteingang.md](posteingang.md)), verbindet
sich der **Server** (nicht der Worker) mit einem Mailserver, den ein Nutzer
eingetragen hat — wieder eine Lage für SSRF, dazu fremde, nicht
vertrauenswürdige Inhalte.

| Maßnahme | Wirkung |
|---|---|
| Host nur Name/IP, Ports nur 993 (TLS) und 143 (STARTTLS Pflicht), Zertifikat gegen den Hostnamen, mindestens TLS 1.2 | keine Klartext-Anmeldung, kein Ansprechen anderer Dienste über Sonderports |
| `resolvePublicHost` (wie der Link-Abruf): jede Adresse öffentlich, interne Namen gesperrt; Verbindung zur geprüften IP, SNI = Hostname | kein Zugriff aufs interne Netz, kein DNS-Rebinding |
| Ratenbegrenzung „Prüfen“ 10 in 10 min je Nutzer (nicht je Postfach — neue Benutzernamen umgehen sie nicht), Abrufe 60 in 5 min; höchstens 6 Sitzungen je Nutzer (5 Postfächer parallel + 1) | die Instanz taugt nicht zum Durchprobieren fremder Passwörter |
| Zeitlimits je Schritt und 30 s je Sitzung, danach hart geschlossen; Größen begrenzt | keine hängenden Anfragen, keine Speicherflut |
| nur `EXAMINE` und `BODY.PEEK` | die App ändert am Postfach nichts |
| Passwort verschlüsselt (secret-box, Zweck `mail.imap`), nie an den Browser, ins Log (Logger der Bibliothek aus) oder AuditLog; bei neuem Host/Benutzer neu einzugeben | weder Datenbankauszug noch Sitzungsdiebstahl leitet das Passwort an einen fremden Server |
| nur Web-Sitzung, nur eigene Postfächer (jede Abfrage filtert auf den Nutzer, fremde Postfach-Ids sind „nicht gefunden“); kein MCP | weder Admins noch KI-Assistenten lesen fremde Post |
| HTML nie als HTML: Text-Teil bzw. HTML → Text, Bilder nie geladen, Links nur http/https/mailto mit `noopener noreferrer nofollow`; in übernommenen Notizen Markdown-Bilder entschärft | keine Tracking-Pixel, kein eingeschleustes HTML; CSP unverändert |
| Kopfzeilen und Dateinamen bereinigt (Steuer- und Richtungszeichen, Pfade, Längen) | keine gefälschten Namen, kein Pfad aus der Mail |

Test-Ausnahme `MAIL_IMAP_TEST_ORIGIN`/`MAIL_IMAP_TEST_CA` nur mit
`_e2e`/`_test`-Datenbank und nur `127.0.0.1`.

## Private Projekte und ihre Grenze

Private Projekte ([projekte-topics.md](projekte-topics.md#private-projekte))
nehmen Admins die Allmacht der Instanz-Rolle (Regel 1 in
[rechte.md](rechte.md)). Geschlossen sind die Wege, auf denen ein Admin in
der App doch an Inhalte käme:

- alle Lese- und Schreibwege über `lib/access` (Seiten, Suche, MCP, Git,
  WebSocket, Export, Übersicht, Aufgaben, Erinnerungen, Kalender, Verweise),
- Benutzerverwaltung: keine Namen, Topics oder Rollen privater Projekte,
  kein Zuweisen (auch nicht an sich selbst),
- KI-Endpunkte: Ändert ein Admin Adresse oder Schnittstelle eines
  Endpunkts, stehen Orte in privaten Projekten danach auf „keine KI“ —
  sonst ließe sich der Endpunkt auf einen eigenen Server umbiegen.
- Eigentümer ändern, E-Mail-Adressen ändern (Kontoübernahme über die
  OAuth-Verknüpfung) und Privat-Schalter sind für Admins nicht möglich.

**Was bleibt (bewusst nicht gelöst):**

- Wer den Server betreibt — Datenbank, Dateien unter `DATA_DIR`,
  Sicherungen, Umgebungsvariablen wie die OAuth-Zugangsdaten —, kann die
  Daten technisch lesen. Es gibt keine Verschlüsselung der Inhalte.
- Wer einen KI-Endpunkt betreibt, den der Projektverwalter zuweist, bekommt
  die Texte, die dorthin gehen.
- Ein Admin kann Konten sperren, die Zwei-Faktor-Anmeldung zurücksetzen,
  API-Keys anderer widerrufen und die Adresse des KI-Connectors setzen.
  Das gibt keinen Einblick in Inhalte, wirkt aber auf die Nutzung (eine
  falsche Connector-Adresse würde neue Einrichtungen über einen fremden
  Server leiten).

## Öffentliche Teilen-Links

Erste Funktion, die Inhalte ohne Anmeldung ausliefert (Standard aus;
Bedrohungen und Maßnahmen als Tabelle in [teilen-links.md](teilen-links.md)).
Für die Kopfzeilen gilt:

- Seiten `/s/<token>` und `/s/<token>/eintrag/<art>/<id>`: dieselbe Seiten-CSP mit Nonce wie überall, **keine
  Ausnahme** (Mermaid und Excalidraw zeichnen wie in der App im Browser als Bild, das PDF
  zeigt der eigene Betrachter; Chromium meldet bei Excalidraw dieselben
  esm.sh-Ausweichadressen wie im Editor, siehe oben);
  zusätzlich `Referrer-Policy: no-referrer` und `X-Robots-Tag: noindex,
  nofollow` aus `next.config.mjs` (später eingetragen als der globale Wert
  `same-origin`, deshalb gilt er), `<meta name="robots">`,
  `<meta name="referrer">`; `Cache-Control` von Next.js mit `no-store`.
- `/s/<token>/datei/<id>`: Rasterbilder (mit `?abspielen=1` auch Ton und
  Video) inline mit `default-src 'none'; … sandbox`, alles andere als Download
  `application/octet-stream`; `nosniff`, `private, no-store`, `no-referrer`.
- `/s/<token>/vorschau/<id>`: Weiterleitung 303 auf `/s/vorschau/<ticket>`, dort
  HTML mit den Kopfzeilen der [HTML-Vorschau](#html-vorschau).
- `/s/<token>/zugang`: nur POST, gleiche Herkunft, Weiterleitung 303 ohne
  Inhalt.
- Kein Service Worker auf `/s/`, kein Link zur Anmeldung, keine Inhalte
  Dritter (externe Bilder werden nicht geladen).
- QR-Code der Adresse (Freigaben): im Browser mit dem Paket `qrcode` als
  `data:`-Bild erzeugt — kein fremder Dienst, keine Änderung der CSP.