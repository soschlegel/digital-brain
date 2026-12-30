# Dateien

**Zweck:** Dateien am Projekt oder an einem Topic ablegen, in Ordnern
ordnen, versionieren, herunterladen, durchsuchen.

**Seiten** (Bausteine in `components/content/files-pages.tsx`)
- `…/dateien[?ordner=a/b][&seite=N]` — Ordnerpfad (Brotkrumen), Unterordner
  (nur auf der ersten Seite, sie stehen vor den Dateien), Dateien des Ordners,
  100 je Seite ([Listen blättern](oberflaeche.md#listen-blättern)),
  mit Größe/Version/Suchstatus (der Suchstatus ohne eigene Spalte unter dem
  Namen und nur, solange er nicht fertig ist: „wird für die Suche
  vorbereitet“, „nicht durchsuchbar“, „Fehler“ — so bleibt keine leere
  Spalte stehen und beim Fertigwerden springt nichts); Größen überall in
  deutscher Schreibweise aus `lib/format-bytes.ts` („1,5 KB“, „100 MB“ —
  Server, Hochladen, Transfer und Git nutzen dieselbe Funktion);
  „Ordner anlegen“ öffnet einen (zunächst leeren, nur in der Adresse
  bestehenden) Unterordner — er entsteht mit der ersten Datei, das sagt der
  leere Zustand. Upload-Feld (`file-upload.tsx`): Auswahl oder Drag &
  Drop („hierher ziehen“ nur bei Maus, `hide-on-touch`); auf Touch-Geräten
  zusätzlich „Foto aufnehmen“ (`capture="environment"`, öffnet die
  Kamera-App wie im Transfer; Name „Foto JJJJ-MM-TT HH-MM-SS.jpg“, weil
  Kamerafotos sonst immer gleich heißen und der zweite am vorhandenen Namen
  scheitert, `cameraFileName`); mehrere Dateien nacheinander mit Fortschritt (XHR,
  `upload-client.ts`, auch vom Notiz-Editor genutzt: Anhänge landen dort
  im Ordner „Notizen-Anhänge“ am Ort der Notiz, siehe [notizen.md](notizen.md)).
- Im Ordner „Sprachnotizen“ eines Eingangs liegen Aufnahmen der früheren
  Sprachnotiz (bis Dezember 2026); neue entstehen dort nicht mehr — die
  Schnelleingabe diktiert jetzt direkt als Text
  ([schnelleingang.md](schnelleingang.md#diktieren)).
- `…/dateien/<id>[?version=N]` — aufgebaut wie Notiz und Link: oben
  Ordnerpfad und Knöpfe, darunter Name und Stand, dann gleich die
  Vorschau. Knöpfe: „Herunterladen“, „Neue Version“ (aufklappbares Feld,
  `MenuDetails`; Drag & Drop/Auswahl → neue Version, Name bleibt; am Handy
  am Rand der Knopfzeile ausgerichtet) und „Mehr“ (`ContentMoreMenu`:
  Suchindex mit „Neu indexieren“, Später wieder zeigen, Umbenennen, Verschieben — Ordner und/oder
  Ort, auch in ein anderes Projekt ([projekte-topics.md](projekte-topics.md#verschieben));
  gleicher Name im Zielordner → abgelehnt; die Ablage nach SHA-256 kennt
  keinen Ort, Inhalt und Versionen bleiben unberührt —, Eingang, Löschen). Wartet der Index oder ist er
  fehlgeschlagen, steht daneben der Hinweis `IndexHint` (am Handy nur bei
  einem Fehler). Am Handy fehlt das Rollen-Etikett im Orts-Kopf
  (`data-compact-head`), es steht unter „Mehr“; die Zeile mit Größe,
  Version und Typ bleibt sichtbar. Darunter
  Versionen (jede herunterladbar, mit Vorschau über „Ansehen“ →
  `?version=N`, Hinweis „Du siehst Version N“ mit Weg zurück).
- Vorschau: Text/Markdown/Code serverseitig (erste 512 KB, Kodierung wie bei
  der Indexierung; Quelltext mit shiki-Hervorhebung und Zeilennummern über
  `CodeView` aus dem Git-Bereich, ohne Hervorhebung ab 200 KB/5000 Zeilen;
  Markdown gerendert wie Notizen, mit Mermaid-Diagrammen und hervorgehobenen
  Codeblöcken, sanitisiert), Rasterbilder als `<img>` (Klick öffnet das
  Bild-Vollbild, [notizen.md](notizen.md#bild-vollbild)), PDF im eigenen
  Betrachter (unten), Audio/Video im eingebauten Player (natives
  `<audio>`/`<video>`, Range-Anfragen) mit dem Abschnitt „Transkript“
  darunter ([transkription.md](transkription.md)), sonst keine. In der Liste
  steht bei fertig transkribierten Dateien „Transkript vorhanden“. Die Liste
  hat mit Bearbeitungsrecht den Auswahlmodus ([oberflaeche.md](oberflaeche.md#auswahlmodus): Dateien des
  aktuellen Ordners auswählen und gemeinsam an einen anderen Ort
  verschieben; der Ordner bleibt, gleicher Name am Ziel → dieser Eintrag
  abgelehnt). Am Eingang: „neu“ hinter dem Namen, „Neu (n) | Alle“ —
  „Neu“ zeigt die neuen Dateien **aller Ordner** flach mit Ordnerangabe
  (Hilfsdateien wie Anhänge und Aufnahmen mit Notiz nie), dazu „Als
  gesichtet markieren“ im Auswahlmodus und unter „Mehr“ ([schnelleingang.md](schnelleingang.md#eingang-durchsehen)).
- HTML-Dateien: Quelltext wie oben, dazu der Knopf „Vorschau“
  ([HTML-Vorschau](#html-vorschau)).
- **Öffentlich teilen:** Abschnitt unter „Mehr“, Etikett unter dem Stand
  ([teilen-links.md](teilen-links.md)); ausgeliefert wird öffentlich nur die
  aktuelle Version über `/s/<token>/datei/<id>`.

**PDF-Betrachter** (`components/content/pdf-viewer.tsx`, Issue #42): Früher
ein `<iframe>` auf die Inhaltsroute. Das ging nur mit dem eingebauten
Betrachter von Desktop-Browsern; Chrome auf Android (auch als installierte
PWA) hat für eingebettete PDFs keinen (`navigator.pdfViewerEnabled` =
false) und lud die Datei beim Öffnen der Seite nur herunter. Jetzt zeichnet
**pdf.js** (`pdfjs-dist`) die Seiten selbst:
- Nur im Browser, per dynamischem Import (eigener Chunk, ca. 440 KB roh /
  130 KB gzip, nicht im First Load). Worker, CMaps, Standardschriften,
  WebAssembly-Dekoder (JPEG 2000, JBIG2, Farbprofile) und das ICC-Profil
  kommen über `GET /api/pdfjs/<version>/<pfad>` aus `node_modules/pdfjs-dist`
  (feste Liste beim ersten Aufruf eingelesen, ohne Anmeldung, unveränderlich
  gecacht; die Version muss passen, weil pdf.js Worker und Bibliothek in
  genau derselben Version verlangt). Kein CDN — läuft offline. Bewusst nicht
  ausgeliefert: die QuickJS-Sandbox für PDF-JavaScript und Quelltext-Karten.
- Sicherheit: pdf.js 6 enthält kein `eval` mehr (`isEvalSupported` gibt es
  nicht mehr); keine Scripting-Sandbox, kein XFA, keine Formular-Ebene —
  PDF-JavaScript läuft nie. Links aus dem PDF nur, wenn `http(s)`, als
  normaler Link in neuem Tab (`noopener noreferrer nofollow`); Sprünge im
  Dokument als Knopf; alles andere (`javascript:`, Datei-Aktionen) fällt
  weg. Keine Systemschriften. Der Worker bekommt eine eigene CSP über seine
  Skript-Antwort (`default-src 'none'; script-src 'self' 'wasm-unsafe-eval';
  connect-src 'self'`).
- Laden über die Inhaltsroute (Rechte dort). Die Route beantwortet
  `Range: bytes=…` mit 206 (`Accept-Ranges`, `If-Range` gegen das ETag,
  416 bei ungültigem Bereich); pdf.js holt große Dateien in Stücken zu
  256 KB und nur, was gezeigt wird (`disableAutoFetch`). Beim Laden steht
  die Größe da (mit Fortschritt). Der Service Worker fasst `/api/` und
  Range-Anfragen nicht an.
- Bedienung: Seiten untereinander; gezeichnet werden nur Seiten im und
  nahe dem sichtbaren Bereich (IntersectionObserver, 1,5 Bildschirmhöhen),
  entfernte geben ihr Canvas frei. Seitenanzeige „3 / 12“ mit vor/zurück,
  Zoom-Stufen 25–400 % (die Stelle bleibt beim Zoomen; ein Schritt ist
  immer mindestens 5 % größer bzw. kleiner, damit „+“ nicht auf einer
  Stufe knapp über der eingepassten Breite hängen bleibt), „↔“ (an die
  Breite anpassen, Standard; höchstens 200 %, weil die App die volle
  Fensterbreite nutzt und eine A4-Seite auf einem sehr breiten Monitor
  sonst nur zu einem Drittel sichtbar wäre — schmalere Seiten stehen
  mittig), Vollbild als Überlagerung (Esc; Hook `useFullscreen` aus
  `components/fullscreen.tsx`, wie die Editoren), Herunterladen,
  „Im Browser öffnen“ (neuer Tab auf die Inhaltsroute) als Rückfall.
  Schärfe: devicePixelRatio, höchstens 2 und höchstens 8 Mio. Gerätepixel je
  Seite. Textebene von pdf.js (auswählbar; CSS gekürzt in `app/globals.css`).
  Kein Pinch-Zoom im Betrachter (die Knöpfe genügen; der Browser-Zoom bleibt).
- Meldungen: kein gültiges/beschädigtes PDF, nicht ladbar (404/keine
  Berechtigung), passwortgeschützt (Eingabefeld, das Passwort bleibt im
  Browser), Betrachter nicht ladbar — jeweils mit Download als Ausweg.
- Auch genutzt von der Transfer-Ablage („Ansehen“ bei PDFs, siehe
  [transfer.md](transfer.md)) und für PDFs in Repos (Rohinhalt, siehe
  [git.md](git.md)). Keine Vorschaubilder in der Dateiliste.

**Route-Handler** (Sitzung; ändernde Anfragen nur mit eigenem
`Origin`, [http.md](http.md))
- `PUT /api/files?projectId=&topicId=&folder=&name=` — Rumpf = Inhalt
  (Datenstrom, kein Multipart). 201 mit `{ id, name, folder, size, version }`,
  413 bei Überschreitung von `MAX_UPLOAD_BYTES`.
- `PUT /api/files/<id>` — neue Version (Rumpf = Inhalt).
- `DELETE /api/files/<id>`.
- `GET /api/files/<id>/content[?version=N][&download=1]` — Auslieferung,
  mit `Range` (ein Bereich) → 206.
- `GET /api/files/<id>/vorschau[?version=N]` — HTML zum Ausführen im Rahmen,
  Kopfzeilen aus `HTML_PREVIEW_HEADERS` (`lib/csp.ts`), ohne Range und ETag.
  Kein Leserecht und unbekannt: dieselbe 404. Nicht-HTML 415, über 5 MB 413.
- `GET /api/pdfjs/<version>/<pfad>` — Dateien von pdf.js (ohne Anmeldung).
- `PUT /api/mcp/upload/<token>` — Upload-Adresse eines MCP-Upload-Tickets
  (ohne Sitzung, das einmalige Token ist die Berechtigung; Rumpf = Inhalt,
  Grenze `MAX_UPLOAD_BYTES`), Einzelheiten in [mcp.md](mcp.md#binärdateien).

**Sichere Auslieferung:** `inline` nur für Rasterbilder (kein SVG), PDF,
Audio/Video (mit echtem Typ aus der Endung, z. B. `audio/mpeg`,
`video/mp4`; Sandbox-CSP wie bei Bildern) und Text — Text, Markdown, Quelltext, HTML und SVG immer als
`text/plain; charset=utf-8`. Alles andere `attachment` als
`application/octet-stream`. Immer `X-Content-Type-Options: nosniff`;
inline zusätzlich eine CSP ohne Skripte/Nachladen (`sandbox`), PDF ohne
Sandbox (der Betrachter des Browsers braucht Skripte, „Im Browser öffnen“).
Einbetten lässt sich nichts davon (globales `X-Frame-Options: DENY`); die App
zeigt PDFs mit pdf.js, nicht im Rahmen. Als HTML liefert nur der Endpunkt der
[HTML-Vorschau](#html-vorschau) aus.
**Größe beim Herunterladen:** Next.js 16 verwirft `Content-Length` aus
Antworten von Route-Handlern und sendet „chunked“ — Browser zeigten beim
Download keine Größe/keinen Fortschritt. Die Auslieferungsrouten (Dateien,
Transfer, Repo-Rohinhalt) setzen deshalb zusätzlich die interne Kopfzeile
`X-Db-Content-Length` (`lib/http/content-length.ts`); `server.ts` macht
daraus vor dem Senden wieder `Content-Length` (nicht bei komprimierten
Antworten) und entfernt sie. Git-HTTP läuft ohnehin an Next vorbei.
Der gespeicherte MIME-Typ kommt aus der Endung (`lib/content/mime.ts`);
der Browserwert dient nur als Rückfall.

**Ablage** (`lib/content/storage.ts`): inhaltsadressiert unter
`DATA_DIR/files/<aa>/<sha256>`. Hochladen streamt in `files/tmp/<zufall>`
(SHA-256 und Größe unterwegs, Abbruch über dem Limit), dann atomares
Umbenennen. Pfade entstehen nur aus geprüften Hashes. Hochladen
(Datei an ihren Platz + Zeile anlegen) und Löschen (Verweise zählen +
entfernen) laufen unter einer Advisory-Sperre je Hash. Ein Inhalt
verschwindet erst, wenn weder eine Datei noch eine Version auf ihn zeigt.
Inhalte gelöschter Projekte/Topics (die Kaskade entfernt nur Zeilen) und
liegengebliebene Dateien unter `files/tmp` (älter als 24 h) entfernt der
Aufräumlauf im Worker (`maintenance.cleanup`, siehe [betrieb.md](betrieb.md))
— unter derselben Sperre, nur ab einer Stunde Alter.
Namen/Ordner (`lib/content/names.ts`) sind reine Datenbankwerte: ohne
Schrägstriche/Steuerzeichen, ohne `.`/`..`, Ordner normalisiert (`a/b`).
Je Ort und Ordner ist ein Name eindeutig.

**Dienste** (`lib/content/files.ts`, alle mit `Actor`):

| Funktion | Recht | Hinweis |
|---|---|---|
| `pageFiles(actor, { projectId, topicId? }, { page?, folder?, inbox? })` | VIEWER | eine Seite (`ListPage`) und `folders` (immer alle Ordner des Orts); ohne `folder` alle Dateien des Orts |
| `getFile(actor, fileId, { version? })` | VIEWER | inkl. `versions` (neueste 200, `FILE_VERSIONS_SHOWN`), `versionsTotal`, `requestedVersion` (die angefragte Fassung, auch außerhalb der 200 — Vorschau `?version=N`, MCP `get_file`), `role`, `canEdit`. Die Dateiseite nennt es, wenn ältere Versionen fehlen |
| `listFilesAtPlaces(actor, { projectId, topicIds, skip, take }, { folder? })` | VIEWER je Ort (`readableWhereAtPlaces`) | MCP `list_files`: Ort für Ort, darin nach Ordner und Name; zählt je Ort und liest nur den Ausschnitt; Ordner je Ort aus einer Abfrage |
| `createFile(actor, { projectId, topicId?, folder?, name, mimeType?, content, maxBytes?, auditDetails? })` | EDITOR | `content`: Buffer, Node- oder Web-Stream — oder eine Funktion, die ihn erst **nach** der Rechte- und Namensprüfung liefert (`ContentSource`; so geht der Abruf einer Adresse erst hinaus, wenn das Ziel stimmt); ein nicht gelesener Strom wird bei einer Absage geschlossen. `auditDetails`: Herkunft für den Audit-Eintrag |
| `replaceFile(actor, fileId, { content, name?, mimeType?, maxBytes?, baseVersion?, auditDetails? })` | EDITOR | neue Version; `baseVersion` veraltet → `ConflictError` (MCP); `content` wie oben |
| `checkNewFileTarget(actor, { projectId, topicId?, folder?, name })` / `checkReplaceTarget(actor, fileId, { baseVersion, name? })` | EDITOR | dieselben Vorabprüfungen ohne Inhalt (Upload-Tickets) |
| `renameFile(actor, fileId, name)` | EDITOR | |
| `moveFile(actor, fileId, { folder?, topicId? })` | EDITOR alt + neu | `topicId: null` = ans Projekt |
| `deleteFile(actor, fileId)` | EDITOR | samt Versionen, Chunks, unbenutzten Inhalten |
| `openFileContent(actor, fileId, { version?, range? })` | VIEWER | `{ meta, stream }` |
| `readFileContent(actor, fileId, { version?, maxBytes? })` | VIEWER | `{ meta, content: Buffer, truncated }` |

Nach `createFile` und `replaceFile` stößt `autoTranscribe` ggf. die
Transkription an (Ort mit Automatik, nur Audio/Video; Fehler dort lassen
das Hochladen nie scheitern).

Audit-Aktionen: `file.create`, `file.replace`, `file.rename`, `file.move`,
`file.delete`, `file.upload_ticket` (Upload-Adresse für MCP ausgestellt).
Über MCP hochgeladene Dateien tragen die Herkunft in den Details:
`source: "url"` mit Adresse ohne Query ([mcp.md](mcp.md#binärdateien)) bzw.
`via: "upload_ticket"` mit Ticket-Id.

**Binärdateien per MCP** ([mcp.md](mcp.md#binärdateien)):
`lib/content/url-upload.ts` (der Server lädt eine Datei von einer
öffentlichen `https://`-Adresse, Regel 5c) und
`lib/content/upload-tickets.ts` (einmalige Upload-Adresse, der Client lädt
per `PUT` hoch). Beide speichern über `createFile`/`replaceFile`. Echtzeit-Ereignisse (in der Transaktion): `file.created`,
`file.updated` (neue Version, umbenannt), `file.moved` (bei Ortswechsel alter
und neuer Ort), `file.deleted`; Liste und Detailseite laden sich daraufhin neu.

**Stichworte** ([stichworte.md](stichworte.md)): Etiketten unter dem Namen,
mit Schreibrecht „+ Stichwort“; die Liste zeigt sie unter dem Namen. Keine
neue Version (nur Audit); `createFile` nimmt optional `tags` (MCP
`upload_file`), Verschieben trägt sie mit, Löschen nimmt sie mit.

**Später wieder zeigen** ([wiedervorlage.md](wiedervorlage.md)): Abschnitt
im Menü „Mehr“ (Leserecht genügt, auch im Archiv), Etikett „Wieder ab …“
unter den Stichworten, in der Liste klein „ab 1.3.“ hinter dem Namen;
persönlich, keine neue Version. `removeIndex` nimmt sie beim Löschen mit.

**Erstauswertung und Texterkennung:** Auf der Detailseite stehen unter der
Kurzfassung (regelbasiert, KI hat Vorrang) Eckdaten, Beträge, IBANs und
erkannte Termine; gescannte PDFs und Fotos liest Tesseract
([erstauswertung.md](erstauswertung.md)). `FileOcr` hängt per Kaskade an
der Datei.

**Ähnliches:** Unter „Verwendet in“ zeigt die Detailseite nachgeladen bis zu
drei sehr ähnliche Einträge ([aehnliches.md](aehnliches.md)).

**Einstellungen:** `MAX_UPLOAD_BYTES` (Standard 104857600 = 100 MB, gilt
auch für Upload-Tickets), `MCP_URL_UPLOAD_MAX_BYTES` (Laden von Adressen
per MCP, Standard 50 MB, höchstens `MAX_UPLOAD_BYTES`).
Reverse-Proxy-Limit entsprechend setzen (auch für `/api/mcp/upload/`).

**Tests:** `tests/db/content-rag.db.test.ts` (Ablage, Versionen,
Verweiszählung), `tests/db/mcp-binaer.db.test.ts` (Laden von Adressen,
Upload-Tickets), `tests/rag/search-pure.test.ts` (Namen, Ordner,
Inline-Liste, Content-Disposition), `tests/content/format-bytes.test.ts` (Größen deutsch), `tests/misc/content-length.test.ts` (Range-Kopfzeile, Content-Length über server.ts),
`e2e/inhalte.spec.ts` (u. a. Markdown-Datei mit Mermaid und Hervorhebung),
`e2e/pdf.spec.ts` (Betrachter am Desktop und im Mobilprofil: Canvas-Pixel,
Seitenzahl, Blättern/Scrollen, Zoom, Vollbild, Download, Textebene, nur
http(s)-Links, kein PDF-JavaScript, ältere Version, Transfer, defektes PDF,
keine fremden Hosts, kein Überlauf; pdf.js-Dateien und Range-Antworten),
`tests/db/html-preview.db.test.ts` (Vorschau-Endpunkte: Kopfzeilen, Rechte,
Fassungen, Grenzen, Teilen-Link) und `e2e/html-vorschau.spec.ts` (Angriffsdatei,
Start nur nach Klick, Vollbild).

## HTML-Vorschau

`.html`/`.htm` zeigt die Seite als Quelltext; „Vorschau“ darüber führt die
Datei aus (`components/content/html-preview.tsx`). HTML gilt immer als nicht
vertrauenswürdig; warum das trotzdem geht, steht in
[sicherheit.md](sicherheit.md#html-vorschau).

- **Nie von selbst:** Der `<iframe>` entsteht erst mit dem Klick, „Quelltext“
  entfernt ihn wieder. Gilt auch für ältere Fassungen (`?version=N`).
- **Vollbild:** wie bei PDF und Editoren als Überlagerung (`useFullscreen`),
  hier zusätzlich über die Fullscreen-API am Element um den Rahmen. Grund: Liegt
  der Fokus im Rahmen, kommt Esc nicht bei der App an, der Browser beendet sein
  eigenes Vollbild trotzdem. Ohne die API (iPhone) bleibt die Überlagerung mit
  dem Knopf. Die Leiste bleibt in beiden Fällen sichtbar. Der Rahmen selbst darf
  kein Vollbild anfordern.
- **Grenze 5 MB** (`HTML_PREVIEW_MAX_BYTES`, Entscheidung des Eigentümers):
  darüber nur Quelltext und ein Hinweis; der Endpunkt lehnt mit 413 ab.
- Umlaute stimmen auch bei alten Dateien in Windows-1252: Der Endpunkt liefert
  immer UTF-8 (`decodeText`, wie der Quelltext).
- Mit `CSP_MODE=off` oder `report-only` gibt es den Knopf nicht.
- **Nicht unterstützt:** externe Bibliotheken, Schriften und Bilder (CDN),
  Formulare, neue Fenster, `alert`, Downloads aus dem HTML heraus, HTML in Notizen.
