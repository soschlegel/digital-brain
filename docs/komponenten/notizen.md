# Notizen

**Zweck:** Markdown-Notizen am Projekt oder an einem Topic, versioniert und
durchsuchbar.

**Seiten** (Projekt- und Topic-Ebene gleich, gemeinsame Bausteine in
`components/content/notes-pages.tsx`; „Neu“ und „Bearbeiten“ in
`notes-edit-pages.tsx`). Die Trennung hat einen Grund: Was eine Seite über
Client-Komponenten statisch importiert, lädt der Browser dort mit, auch wenn es
nie erscheint. Liste, Ansicht und Versionen kommen so ohne Editor und
Markdown-Darstellung im Browser aus (26 statt 91 KB gzip seitenspezifisch).
- `…/notizen[?seite=N]` — Liste (neueste zuerst, 100 je Seite,
  [Listen blättern](oberflaeche.md#listen-blättern)) mit Indexstatus, „+ Notiz“ im
  gemeinsamen Kopf ([oberflaeche.md](oberflaeche.md#kopf-eines-reiters)), am
  Projekt dazu der Hinweis auf Notizen in Topics;
  mit Bearbeitungsrecht „Auswählen“ für mehrere auf einmal verschieben
  (Auswahlmodus, [oberflaeche.md](oberflaeche.md#auswahlmodus)). Ist der
  Ort ein Eingang: Etikett „neu“, Umschalter „Neu (n) | Alle“
  (`?eingang=neu`), im Auswahlmodus „Als gesichtet markieren“, auf der
  Detailseite unter „Mehr“ der Abschnitt „Eingang“ ([schnelleingang.md](schnelleingang.md#eingang-durchsehen)).
- `…/notizen/neu`, `…/notizen/<id>/bearbeiten` — Editor
  (`note-editor.tsx`, siehe unten). Die Schnellnotiz der Übersicht bleibt
  ein einfaches Textfeld.
- `…/notizen/<id>` — Ansicht, Inhalt zuerst: oben eine Zeile mit
  „← Notizen“ und den Knöpfen „Bearbeiten“, „Versionen“, „Mehr“
  (`components/content/more-menu.tsx`, Aufklappmenü auf `<details>`:
  Indexstatus mit „Neu indexieren“, Verschieben — Ziel: alle Orte mit
  EDITOR-Recht, auch in anderen Projekten; beim Projektwechsel Rückfrage
  mit der Zahl der Verweise/Anhänge, die im alten Projekt bleiben
  ([projekte-topics.md](projekte-topics.md#verschieben)) —, „Checkliste“
  (Schalter, nur mit Schreibrecht, [aufgaben.md](aufgaben.md#checklisten)), Löschen mit Rückfrage), darunter
  Titel (größte Überschrift der Seite, `DETAIL_TITLE`; bei Checklisten mit Etikett „Checkliste“) und Stand. Wartet der Index oder ist er fehlgeschlagen, steht ein
  kleines Abzeichen neben den Knöpfen (`IndexHint`; am Handy nur bei
  `FAILED`). Erkannte Termine als eine aufklappbare Zeile
  ([kalender.md](kalender.md)). **Am Handy** (< 640 px) beginnt der Text
  direkt unter dem Titel: „Versionen“ und die Zeile zum Stand fallen aus
  dem Kopf und stehen unter „Mehr“ im Abschnitt „Details“ (`details` von
  `ContentMoreMenu`, nur schmal sichtbar: Rollen-Etikett, Stand, „Alle
  Versionen“); erkannte Termine, KI-Kurzfassung, „Verwendet in“ und darunter
  „Ähnliches“ ([aehnliches.md](aehnliches.md), nachgeladen) rücken
  per `order` unter den Text. Die Seite trägt `data-compact-head`, damit
  der Orts-Kopf darüber am Handy Rollen-Etikett sowie Anheften/Ausblenden
  weglässt ([projekte-topics.md](projekte-topics.md)). Ab Tablet-Breite
  bleibt alles wie zuvor. Überschriften
  tragen Anker `abschnitt-…` (`lib/content/heading-anchor.ts`, Option
  `headingIds` der Markdown-Komponente) — Sprungziele der Suche. Dieselbe
  Kopfzeile mit „Mehr“ hat die Seite eines Links ([links.md](links.md)).
  **Öffentlich teilen** (nur bei eingeschalteter Funktion): Abschnitt im
  Menü „Mehr“ → `/oeffentlich-teilen/notiz/<id>`, Etikett „Öffentlich geteilt
  · bis …“ unter dem Stand für alle Leser; Verschieben beendet öffentliche
  Links (die Rückfrage nennt das, auch innerhalb des Projekts), Löschen
  ebenso ([teilen-links.md](teilen-links.md)).
- `…/notizen/<id>/versionen[?v=N]` — Versionsliste, Version ansehen,
  „Diese Version wiederherstellen“. Die Liste zeigt die neuesten 200
  Versionen (`NOTE_VERSIONS_SHOWN`); gibt es mehr, steht darunter, dass
  ältere nicht aufgeführt sind. Sie bleiben über `?v=N` und MCP
  `list_note_versions` (geblättert, ohne Obergrenze) erreichbar.
- Eine Notiz an einem anderen Ort als der Adresse → 404.

## Notizen-Ansicht

`/notizen` (`app/(app)/notizen/page.tsx`, Punkt „Notizen“ der Seitenleiste
und am Handy der unteren Leiste): alle lesbaren Notizen in drei Spalten.

- **Adresse trägt den Zustand** (`lib/content/note-browser-url.ts`, rein):
  `?ort=<projekt>` (Notizen direkt am Projekt) bzw. `?ort=<projekt>/<topic>`,
  `&notiz=<id>`, `&sort=titel` (sonst zuletzt geändert), `&eingang=neu`
  (nur Neues, wirkt nur an einem Eingang), `&seite=2`
  (50 je Seite, die Spalte ist schmal; [Listen blättern](oberflaeche.md#listen-blättern)
  — das frühere `anzahl` („Mehr laden“, bei 500 zu Ende) wird übergangen).
  Eine geöffnete Notiz bleibt beim Blättern offen. Alles sind Links bzw. ein
  GET-Formular — Zurück/Vor, Neuladen und geteilte Links funktionieren, die
  Seite geht ohne JavaScript. Server-Komponente; geladen werden nur der Baum,
  der gewählte Ort und die gewählte Notiz. Kaputte Angaben (`ort` nicht im
  Format, `notiz` keine Id) → 404 statt still etwas anderes.
- **Baum** (`components/notes-browser/note-tree.tsx`): Projekte als
  `<details>`, offen nur das gewählte (Ort aus der Adresse, ohne Ort das
  Projekt der geöffneten Notiz; ohne JavaScript aufklappbar), darunter die
  sichtbaren Topics mit Zahl der Notizen und „Direkt am Projekt“ (nur mit
  Projektrolle ≥ VIEWER und nur, wenn dort Notizen liegen, die Person dort
  steht oder das Projekt keine Topics hat); „+ Topic“ nur am offenen Projekt
  für Verwalter → `/projekte/<slug>?neu=topic#topics` (Formular offen).
  Symbol des Projekts auf der Farbkachel. Ein gewählter Ort zählt als
  Besuch (`VisitTracker` liest `ort`, [oberflaeche.md](oberflaeche.md#neues-seit-deinem-letzten-besuch)). Suchfeld „Alle
  Notizen durchsuchen“ = GET-Formular auf `/suche?q=…&typ=NOTE`: die
  vorhandene Suche (Bedeutung und Wortlaut, Rechte, Auszüge) statt eines
  zweiten, schwächeren Titelfilters.
- **Liste** (`note-list.tsx`): Titel, zwei Zeilen Auszug, relative Zeit,
  offene Aufgaben, Anhänge (Verweise der Notiz auf Dateien), Sortierung,
  „+ Notiz“ (EDITOR am Ort → vorhandene Seite `…/notizen/neu`), darunter die
  Seitenleiste (`Pager`, `compact`). Ohne Ort: zuletzt geänderte Notizen aller lesbaren Orte mit
  Ortsangabe. Neue Notizen in einem Eingang tragen „neu“ hinter dem Titel, am
  Eingang selbst steht „Neu (n) | Alle“ darüber
  ([schnelleingang.md](schnelleingang.md#eingang-durchsehen)). Mit
  Bearbeitungsrecht am gewählten Ort „Auswählen“ für Verschieben,
  Archivieren und am Eingang „Gesichtet“ (derselbe
  [Auswahlmodus](oberflaeche.md#auswahlmodus) wie in den Listen; nicht in der
  Liste aller Orte).
- **Notiz:** dieselbe Komponente wie die Notizseite (`NotePage`) mit
  `backHref: null` (der Rücksprung steht im Kopf) und `listHref` (nach dem
  Löschen zurück in die Liste; `safeReturn` der Server Actions lässt
  `/notizen[?…]` zu). „Bearbeiten“ und „Versionen“ führen auf die
  vorhandenen Seiten unter `/projekte/…`.
- **Breiten** (`components/notes-browser/columns.tsx`): unter `md` nur die
  tiefste Ebene (Baum → Liste → Notiz) mit Zurück-Knopf oben; `md` bis `xl`
  Liste und Notiz, der Baum über „Projekte und Topics zeigen“ (einziger
  Client-Zustand) bzw. offen, solange keine Notiz gewählt ist; ab `xl` drei
  Spalten. Baum und Liste kleben beim Scrollen (`sticky`, eigene
  Scrollleiste; nach Blättern oder Ortswechsel steht die Liste wieder oben,
  `listKey`; bewusst kein React-`key`, der beendete den Auswahlmodus).
- **Echtzeit:** ein `LiveRefresh` für `note.*` ohne Ortsfilter — der Server
  stellt nur Ereignisse lesbarer Orte zu; Baum, Zahlen, Liste und Notiz
  laden neu.
- **Kosten** (`lib/content/note-browser.ts`): Baum = `listVisibleProjects`
  (zwei Abfragen) + **eine** `groupBy (projectId, topicId)` über `Note` mit
  dem Lesefilter `readableWhereOfViews` (Index `projectId, topicId`).
  Liste = eine Abfrage mit `LEFT(content, 600)` (nie der ganze Text) und
  `LIMIT`/`OFFSET`, daneben ein `count(*)`, dazu je eine `groupBy` für offene Aufgaben und
  Datei-Verweise der angezeigten Notizen und je eine Sammelabfrage für die eigenen
  Wiedervorlagen und den Eingang-Status (Etiketten; keine Abfrage je Zeile). Auszug: `markdownToPlain` aus
  `lib/rag/excerpt.ts`, gekürzt auf 180 Zeichen.
- **Rechte:** ausschließlich `lib/access` — Baum aus den Sichten, Liste
  eines Orts über `requireContentRole`, Liste aller Orte mit den Listen aus
  `scopeOfViews`, Notiz über `getNote` (unsichtbar → 404, auch per
  direkter Adresse und wenn `ort` und `notiz` nicht zusammenpassen).
- Die Notizseiten unter `/projekte/…/notizen` bleiben unverändert.

![Notizen-Ansicht im dunklen Design: Baum mit Zählern, Liste des Topics, Notiz](../../public/hilfe-bilder/notizen-spalten-dunkel.png)

**Editor** (`components/content/note-editor.tsx`, Bausteine in
`components/content/editor/`):
- Quelltext mit Markdown-Hervorhebung über **CodeMirror 6** (nur
  `@codemirror/state|view|commands|language|lang-markdown|autocomplete`, `@lezer/highlight`;
  eigener kleiner React-Rahmen statt `@uiw/react-codemirror`). Geladen wird
  er erst im Browser per dynamischem Import (`editor/codemirror.ts`, eigener
  Chunk, ca. 520 KB roh / 180 KB gzip — darin auch die HTML/JS/CSS-Grammatiken,
  die `@codemirror/lang-markdown` mitbringt, obwohl der Editor sie nicht
  nutzt). Bis dahin und falls das Laden scheitert, arbeitet ein einfaches
  Textfeld mit denselben Befehlen (`editor/source-editor.tsx`). Kein `eval`,
  keine Nachladeadressen — läuft unter der CSP und offline; Farben über die
  CSS-Variablen der App (hell/dunkel).
- Werkzeugleiste (`editor/toolbar.tsx`): fett, kursiv, durchgestrichen,
  Inline-Code, Überschrift 1–3, Aufzählung, nummerierte Liste,
  Aufgabenliste, Zitat, Link, Codeblock, Tabelle, Trennlinie. Die Befehle
  sind reine Funktionen auf Text + Auswahl (`editor/format.ts`; zweites
  Anwenden hebt Hervorhebungen und Zeilenpräfixe wieder auf).
- Kürzel: Strg+B/I/E/K (fett, kursiv, Code, Link), Strg+S speichert, Enter
  setzt Listen/Zitate fort, Tab/Umschalt+Tab rückt Listeneinträge um die
  Markerbreite ein/aus. **Tastatur-Ausweg:** Esc, danach Tab verlässt den
  Editor (Tab-Fokus-Modus von CodeMirror; Strg+M schaltet ihn dauerhaft).
  Das Eingabefeld heißt „Inhalt (Markdown)“ (aria-label).
- **`@`-Vorschläge:** Steht vor dem Cursor ein begonnenes `@Wort` (wie der
  Aufgaben-Parser: kein Buchstabe, keine Ziffer, kein `._%+-` davor — also
  keine E-Mail-Adresse), zeigt `@codemirror/autocomplete` die Mitglieder des
  Ortes. Geladen einmal je Editor beim ersten `@` über
  `GET /api/notizen/erwaehnungen?projectId=&topicId=` (Sitzung, `EDITOR` am
  Ort über `requireContentRole`, Ratenbegrenzung `lookup`; liefert nur
  Anzeigename und einzufügendes Wort, keine E-Mail-Adressen oder Ids).
  Auswahl mit Pfeilen + Enter, Tippen/Klicken; Esc schließt. Eingefügt wird
  `@<Wort> ` — ein Wort, das `resolveMentions` genau dieser Person zuordnet
  (`lib/tasks/mention-suggest.ts`: erstes Wort des Namens, sonst Name ohne
  Leerzeichen, sonst Teil der E-Mail vor dem @; wer so nicht eindeutig ist,
  fehlt in der Liste). Am Handy (grober Zeiger) Einträge mindestens 44 px
  hoch. Im Ersatz-Textfeld gibt es die Liste nicht.
- Ansichten **Text / Geteilt / Vorschau** (`editor/view-mode.ts`, im
  Browser gemerkt). Schmale Bildschirme (< 1024 px) kennen kein „Geteilt“ —
  dort Text mit Umschalter zur Vorschau. In „Geteilt“ scrollen Text und
  Vorschau synchron: Die Vorschau trägt an den obersten Blöcken die
  Quellzeile (`data-line`, gesetzt nach rehype-sanitize), dazwischen wird
  interpoliert. Darunter Wort- und Zeichenzahl.
- **Editor-Kopf** (`data-testid="editor-head"`): Ansicht, Speicherstatus
  und Vollbild-Knopf. Breit rechts neben der Werkzeugleiste (Status vor den
  Ansichten), Knöpfe Speichern/Schließen unten wie bisher. **Schmal**
  (< 640 px) löst sich die Zeile auf (`display: contents`), der Kopf steht
  über der Werkzeugleiste und haftet beim Scrollen unter der oberen Leiste
  (`sticky`; der hohe Spaltencontainer ist sein Elternteil). Darin
  zusätzlich **Fertig** (speichert Ausstehendes und geht zur Ansicht, wie
  „Schließen“, das unten schmal entfällt) bzw. beim Anlegen **Anlegen**
  (unten schmal ausgeblendet; der lange Hinweis „Noch nicht angelegt …“
  auch). „Speichern“ unten tritt schmal zurück (kein zweiter Hauptknopf).
  **Kopf der Seite schmal:** nur der Name des Orts (`data-editor-head`);
  Rücksprung, Reiter und sichtbare Überschrift fallen weg, „Titel“ steht als
  Platzhalter im Feld, das „?“ daneben. Vollbild schmal nur als Symbol (Name bleibt für Bildschirmleser).
  Im Vollbild haftet nichts (kein Seiten-Scroll).
- **Vollbild** (`components/fullscreen.tsx`, gemeinsam mit Grafiken und
  PDF-Betrachter): Überlagerung über das ganze Fenster (`fixed`, über
  Seitenleiste und unterer Leiste, sichere Ränder frei, Seite dahinter scrollt
  nicht). Sie umfasst Hinweise (Änderung von anderswo, abgebrochene
  Uploads), Titel, Werkzeugleiste, Text und Vorschau in voller Resthöhe,
  Status und die Knöpfe (Speichern/Schließen bzw. Anlegen/Abbrechen) — alles
  bleibt erreichbar. Umschalten wechselt nur Klassen; CodeMirror wird nicht
  neu aufgebaut (Text, Undo, Cursor bleiben). **Esc:** außerhalb des
  Textfelds beendet es das Vollbild, sofern kein Dialog die Taste behandelt
  (`preventDefault`, z. B. der Verweis-Dialog). Im Textfeld gehört ein
  einzelnes Esc weiter dem Tastatur-Ausweg (Esc, dann Tab) bzw. der offenen
  `@`-Liste; erst ein zweites Esc innerhalb von 1 s beendet das Vollbild.
  Knopf mit `aria-pressed`, im Vollbild `aria-keyshortcuts="Escape"`.

**Bilder, Dateien und Verweise** (`editor/attachments.ts`,
`editor/reference-picker.tsx`):
- Bild aus der Zwischenablage einfügen, Dateien in den Text ziehen oder
  „Bild/Datei“ wählen → Upload über den vorhandenen Datei-Dienst
  (`PUT /api/files`, gleiche Rechte- und Größenprüfung) in **denselben Ort**
  (Projekt bzw. Topic der Notiz), Ordner **„Notizen-Anhänge“**. Gibt es den
  Namen dort schon, wird durchnummeriert („bild (2).png“); Bilder aus der
  Zwischenablage heißen „Bild-<Datum>-<Zeit>.png“. Während des Hochladens
  steht ein Platzhalter im Text, darunter der Fortschritt; danach der
  Verweis auf die stabile interne Adresse `/api/files/<id>/content`:
  Rasterbilder eingebettet (`![name](…)`), alles andere (auch SVG) als Link.
  Scheitert der Upload, verschwindet der Platzhalter und die Meldung bleibt
  stehen. Auch beim Anlegen einer neuen Notiz möglich (der Ort steht fest).
  **Abgebrochene Uploads:** Wird die Seite während des Hochladens verlassen,
  kann der Platzhalter (automatisch gespeichert) im Text stehen bleiben.
  Beim Öffnen des Editors entfernt `stripOrphanPlaceholders` alle
  Platzhalter (samt dadurch leerer Zeile) — beim Öffnen läuft nie ein
  Upload — und ein Hinweis nennt die betroffenen Dateinamen; das
  automatische Speichern schreibt den bereinigten Stand als neue Version.
- Anzeige: Vorschau und gerenderte Notiz laden das Bild über die
  Auslieferungsroute — Rechte wie bei jeder Datei (wer die Datei nicht
  lesen darf, sieht kein Bild; im Normalfall gleicher Ort, also gleiche
  Rechte), inline nur Rasterbilder (SVG nie), `nosniff` + Sandbox-CSP.
- **Löschen/Verschieben der Notiz:** Anhänge sind eigenständige Dateien;
  Löschen der Notiz lässt sie stehen, Verschieben nur die nicht mitwandernden.
  Die Verweise bleiben gültig, weil sie die Datei-Id nutzen; nach dem
  Verschieben in ein Topic mit anderen Rechten gilt für das Bild weiterhin
  das Recht am Ort der Datei. Aufräumen geschieht von Hand in „Dateien“.
  **Mitwandern** (über „Mehr“, Auswahlmodus der Liste, MCP `move_items`;
  nicht MCP `move_item`): Anhänge im Ordner „Notizen-Anhänge“ am alten Ort, die nur
  diese Notiz verwendet, wandern mit (gesammelt abschaltbar); gemeinsam genutzte
  und am Ziel gleichnamige bleiben
  ([projekte-topics.md](projekte-topics.md#mehrere-auf-einmal)).
- **Verweis einfügen** (früher „Notiz verlinken“): Dialog mit Suche über
  Notizen, Dateien, Links und Grafiken (nur lesbare, derselbe Ort zuerst),
  fügt einen Markdown-Link auf die stabile Adresse `/verweis/<art>/<id>` ein,
  Bilder eingebettet. Darstellung mit Art-Symbol, „Verwendet in“ auf den
  Detailseiten, Verweistabelle und MCP: [verweise.md](verweise.md).

**Speichern** (`editor/autosave.ts`, Route `PUT /api/notizen/<id>`):
- **Neue Notiz:** Sie entsteht erst mit „Anlegen“ (Server Action, Titel
  nötig) — vorher wird nichts automatisch gespeichert. Danach geht es auf
  die Ansicht; „Bearbeiten“ öffnet den Editor mit automatischem Speichern.
  Ungespeicherte Eingaben warnen beim Verlassen.
- **Bearbeiten:** automatisch 2 s nach der letzten Eingabe (Titel und
  Inhalt) mit `autosave: true`, zusätzlich sofort beim Verbergen/Verlassen
  der Seite (`visibilitychange`/`pagehide`, `fetch` mit `keepalive` bis
  ~60 KB Rumpf; darüber normaler Aufruf, der beim Schließen verloren gehen
  kann — dann warnt `beforeunload`). „Speichern“ bzw. Strg+S speichert
  explizit (feste Version), „Schließen“ speichert Ausstehendes und geht zur
  Ansicht. Status sichtbar: „Gespeichert · Version n“, „Nicht gespeichert“,
  „Speichert …“, „Offline — …“ (wird beim Wiederverbinden nachgeholt),
  „Konflikt“, Fehler. Warnung beim Verlassen, solange etwas ungespeichert ist.
- **Konflikt** (409, `baseVersion` veraltet — zweiter Tab, anderer Nutzer,
  MCP): Das automatische Speichern hält an, nichts wird überschrieben. Der
  Hinweis bietet „Neu laden (verwirft deinen Stand)“ und „Meinen Stand als
  Kopie sichern“ (`POST /api/notizen`, neue Notiz `<Titel> (Kopie)` am
  selben Ort, Link „Kopie öffnen“). Den Live-Hinweis (Ereignis
  `note.updated` mit höherer Version) zeigt der Editor schon vorher;
  eigene Speicherungen lösen ihn nicht aus.
- **Versionen zusammenfassen** (wie bei Grafiken): Ist die letzte Version
  selbst automatisch gespeichert (`NoteVersion.autosave`), vom selben Autor
  und vor weniger als 10 Minuten **angelegt** (`NOTE_AUTOSAVE_COALESCE_MS`),
  ersetzt ein automatischer Stand sie (Inhalt, Titel, `updatedAt`). Die
  Versionsnummer steigt trotzdem (die ersetzte Zeile bekommt die neue
  Nummer), damit `baseVersion` jede Änderung erkennt; in der Versionsliste
  entstehen Lücken. Explizites Speichern, Wiederherstellen und alles über
  API-Keys (MCP) legen immer eine feste Version an (API-Keys auch mit
  `autosave: true`); explizites Speichern ohne Änderung macht eine eigene
  automatische letzte Version fest. Die Versionsliste zeigt den Zeitpunkt
  der letzten Änderung und markiert automatische Stände. Das AuditLog folgt
  derselben Regel: Der ersetzende Stand schreibt den Eintrag `note.update`
  fort ([betrieb.md](betrieb.md#protokoll-auditlog)).
- **Indexierung:** Automatische Stände stellen den Index-Job **verzögert**
  ein (`requestIndex(…, { delayMs: 20 s })`, `NOTE_AUTOSAVE_INDEX_DELAY_MS`).
  Über den dedupeKey `index:NOTE:<id>` (höchstens ein offener Job) gehen
  weitere Stände in diesem wartenden Job auf; er lädt die Notiz erst beim
  Lauf. Die Suche hinkt so höchstens ~20 s (plus Laufzeit) nach. Explizites
  Speichern zieht einen wartenden Job auf „jetzt“ vor.

**Darstellung:** `components/content/markdown.tsx` — react-markdown mit
remark-gfm (Tabellen, Aufgabenlisten, Durchgestrichenes) und
rehype-sanitize. Rohes HTML wird nie übernommen; externe Links öffnen in
neuem Tab mit `rel="noopener noreferrer nofollow"`, interne (`/…`) im selben.
Optional löst ein `resolveUrl` Adressen auf (genutzt für relative Pfade in
Repo-Markdown, siehe [git.md](git.md)); was er ablehnt, wird zu Text bzw.
zum Alternativtext. **Lesebreite:** Absätze, Listen und Zitate sind auf etwa
75 Zeichen (`max-w-[75ch]`) begrenzt, damit Text auf breiten Schirmen lesbar
bleibt; Tabellen, Code, Bilder und Diagramme bleiben voll breit. Das gilt
überall, wo die Komponente rendert (Notiz, Editor-Vorschau, öffentliche
Teilen-Seite, Hilfe). Listen sind nicht begrenzt
([oberflaeche.md](oberflaeche.md#inhaltsbreite)). Nur die
gelesene Notiz (Prop `taskBox`) stellt erledigte Aufgaben in ein
eingeklapptes Archiv „Erledigt (n)“ unter ihrer Liste
([aufgaben.md](aufgaben.md)). Lange Einträge mit Kästchen haben überall einen
hängenden Einzug.

Für Notizen (Ansicht, Versionen, Editor-Vorschau), das README und
Markdown-Dateien der Repo-Ansicht sowie die Vorschau von Markdown-Dateien
unter „Dateien“ zusätzlich (dort serverseitige Hervorhebung, relative Pfade
im Repo weiter über `resolveUrl`):
- `diagrams`: ` ```mermaid `-Blöcke als Diagramm (`mermaid-block.tsx`) — wie
  im Grafik-Editor nur im Browser geladen (`securityLevel: "strict"`, ohne
  HTML-Beschriftungen), SVG als Data-URL im `<img>`, nie als HTML.
  Entprellt (300 ms). Fehler im Block zeigen eine Meldung (und die letzte
  gültige Fassung bzw. den Quelltext); die Seite bricht nicht. Vor dem
  Laden steht der Quelltext da.
- `renderCode`: Codeblöcke mit Syntaxhervorhebung (shiki, Themen
  github-light/-dark wie `CodeView`, Grenzen 200 KB/5000 Zeilen,
  unbekannte Sprache → reiner Text). Gerenderte Notiz: serverseitig
  (`code-block-server.tsx`). Live-Vorschau: zuerst reiner Text, die Farben
  kommen entprellt (400 ms) über `POST /api/notizen/hervorheben`
  (gesammelt bis 30 Blöcke, zwischengespeichert; Sitzung, Herkunft,
  Größe geprüft) — der Browser lädt kein shiki, das Tippen blockiert nie.
- Beides ersetzt nur Codeblöcke **nach** rehype-sanitize (Text und Sprache
  aus dem bereinigten Baum); das Sanitizing bleibt unverändert wirksam.

**Dienste** (`lib/content/notes.ts`, alle mit `Actor`, Rechte über
`lib/access`, AuditLog in derselben Transaktion, danach Indexierung):

| Funktion | Recht | Hinweis |
|---|---|---|
| `pageNotes(actor, { projectId, topicId? }, { page?, archived?, inbox? })` | VIEWER | eine Seite (`ListPage`: `items`, `total`, `page`, `pages`); `topicId` fehlt/null = nur Notizen direkt am Projekt; liest über `listNotesAtPlaces` |
| `getNote(actor, noteId)` | VIEWER | inkl. `role`, `canEdit`, Autoren (eine Abfrage mit der Notiz, zurück erst nach der Rechteprüfung) |
| `searchNoteTitles(actor, { query?, projectId?, limit? })` | lesbar | Titelsuche für Notiz-Links |
| `createNote(actor, { projectId, topicId?, title, content? })` | EDITOR | Version 1 |
| `updateNote(actor, noteId, { title?, content?, baseVersion?, autosave? })` | EDITOR | neue Version nur bei Änderung; `baseVersion` veraltet → `ConflictError` |
| `saveNote(actor, noteId, …)` | EDITOR | wie `updateNote`, liefert `{ note, changed, coalesced }` (Editor) |
| `deleteNote(actor, noteId)` | EDITOR | samt Versionen und Chunks |
| `moveNote(actor, noteId, { topicId: string \| null })` | EDITOR alt + neu | nur innerhalb des Projekts; Chunks wechseln sofort mit |
| `listNoteVersions(actor, noteId)` | VIEWER | neueste zuerst, höchstens 200 |
| `pageNoteVersions(actor, noteId, { skip?, take? })` | VIEWER | `{ items, total }`, neueste zuerst, Standard 200 |
| `listNotesAtPlaces(actor, { projectId, topicIds, skip, take })` | VIEWER je Ort (`readableWhereAtPlaces`) | MCP `list_notes`: eine Abfrage über mehrere Orte, `{ items, total }`, neueste Änderung zuerst, bei Gleichstand nach Id |
| `getNoteVersion(actor, noteId, version)` | VIEWER | |
| `restoreNoteVersion(actor, noteId, version)` | EDITOR | legt eine NEUE Version mit dem alten Stand an |

**Aufgaben-Index:** `createNote`, `saveNote` (bei Änderung) und `moveNote`
rufen in ihrer Transaktion je einmal `syncNoteTasks` (lib/tasks) auf; die
gelesene Notiz zeigt Checkboxen anklickbar (Markdown-Prop `taskBox`), siehe
[aufgaben.md](aufgaben.md).

Audit-Aktionen: `note.create`, `note.update`, `note.move`, `note.delete`,
`note.restore`. Echtzeit-Ereignisse (in der Transaktion): `note.created`,
`note.updated`, `note.moved` (alter und neuer Ort), `note.deleted` — Listen,
Detailseite und Übersicht laden sich daraufhin neu, der Editor zeigt nur einen
Hinweis (siehe [server-worker-ereignisse.md](server-worker-ereignisse.md)). Server Actions: `app/(app)/projekte/content-actions.ts`
(anlegen, verschieben, löschen, wiederherstellen). Route-Handler (Sitzung,
`Origin` muss passen ([http.md](http.md)), Rumpf JSON, begrenzt auf `NOTE_SAVE_REQUEST_MAX_BYTES`,
Ratenbegrenzung „save“): `PUT /api/notizen/<id>` `{ title?, content?,
baseVersion, autosave? }` → `{ version, changed, coalesced }` bzw. 409;
`POST /api/notizen` `{ projectId, topicId?, title, content }` → 201 `{ id }`.

**Regeln:** Titel 1–200 Zeichen, Inhalt bis 1 Mio. Zeichen, Zeilenenden
werden zu `\n`. Die aktuelle Fassung ist immer auch als `NoteVersion`
gespeichert (`Note.version` = neueste Nummer). Speichern sperrt die Zeile
(`FOR UPDATE`), damit Versionen fortlaufend bleiben. Löschen dürfen
EDITOR (wie Ändern).

## Archiv

Notizen lassen sich einzeln archivieren (Regel 7b,
[rechte.md](rechte.md#archivierte-topics-notizen-und-links-regel-7a7b)):
`setEntryArchived`/`archiveMany` (lib/content/archive.ts). Archivierte
Notizen sind für alle nur lesbar (`requireNote` → `requireEntryRole`;
`getNote` liefert `canEdit: false`), fehlen in `pageNotes`/
`listNotesAtPlaces` (Filter `archived`: exclude | only | include, Standard
exclude), in der Notizen-Ansicht (Zähler, Liste, „Zuletzt geändert“) und
stehen unter „Archiv (n)“ der Notizen-Liste (`?archiv=1`). Ihre Kästchen
fehlen unter „Aufgaben“, in „Heute“ und in Erinnerungen; die Notiz selbst
zeigt sie (nicht abhakbar). Export: `archived: true` im Kopf. Liegt die
Notiz in einem archivierten Topic, gilt dessen Archiv (Regel 7a). Details:
[projekte-topics.md](projekte-topics.md#topics-notizen-und-links-einzeln).

## Bild-Vollbild

`components/lightbox.tsx` (`LightboxHost`, einmal im App-Layout) zeigt ein
Bild per Klick, Enter oder Leertaste als Überlagerung: dunkler Grund, Bild
füllt die Fläche (`object-contain`), oben „Original öffnen“ (neuer Tab, nicht
bei `data:`/`blob:`) und „×“. Schließen per Escape (vor anderen
Esc-Behandlungen, z. B. Editor-Vollbild), Knopf oder Klick neben das
sichtbare Bild; Fokus bleibt in der Überlagerung (Tab kreist) und kehrt zum
Bild zurück. `role="dialog"`, `aria-modal`, Name aus dem Alternativtext.
Kein `touch-action: none` — Pinch-Zoom bleibt beim Browser.

Teilnahme über das Attribut `data-lightbox` (`lightboxProps` in
`lib/lightbox.ts`, ohne "use client", damit Server-Komponenten es setzen
können); der Host hört per Ereignisdelegation, deshalb kein Client-Code je
Bild und kein Inline-Skript (CSP). In Markdown (Notiz, Editor-Vorschau,
Markdown-Dateien, Hilfe) markiert `rehypeLightboxImages` nach
rehype-sanitize nur Bilder, die **nicht** in einem Link stehen — sonst hat
der Link Vorrang; markierte Bilder bekommen `cursor-zoom-in` und
`tabIndex=0`. Außerdem: Bildvorschau einer Datei, Bilder im Transfer und auf
der Teilen-Seite. Tests: `e2e/bilder-app.spec.ts`.

**Datenmodell:** `NoteVersion.autosave`, `NoteVersion.updatedAt` (Migration
`20261130100000_note_version_autosave`; bestehende Versionen gelten als fest).
`Note.checklist` (Migration `20270101100000_note_checklist`, Standard false):
Eigenschaft der Notiz, keine Inhaltsversion — `setNoteChecklist` ändert weder
Version noch `updatedAt`, schreibt `note.checklist` ins AuditLog
([aufgaben.md](aufgaben.md#checklisten)).
`NoteReference` (interne Verweise des aktuellen Stands, beim Anlegen und
Speichern in derselben Transaktion gepflegt; [verweise.md](verweise.md)).
Stichworte (`SourceTag`, [stichworte.md](stichworte.md)): Etiketten unter dem
Titel (am Handy unter dem Text), keine Inhaltsversion; `#wort` und eine Zeile
„Stichworte: …“ gleicht `syncTextTags` beim Anlegen und Speichern (auch
automatisch gespeicherten Ständen) in derselben Transaktion ab. Die
Notizenliste und die Notizen-Ansicht zeigen die Stichworte dezent.
„Später wieder zeigen“ ([wiedervorlage.md](wiedervorlage.md)): Abschnitt im
Menü „Mehr“ (Leserecht genügt) und ein Etikett „Wieder ab …“ unter den
Stichworten (am Handy unter dem Text); persönlich, keine Inhaltsversion.
Liste und Notizen-Ansicht tragen dafür das kleine Etikett „ab 1.3.“.

**Tests:** `tests/db/content-rag.db.test.ts`, `tests/db/version-limits.db.test.ts`
(Obergrenze der Versionslisten, Blättern bis zur ältesten), `tests/db/notes-autosave.db.test.ts`
(Zusammenfassen: gleicher Autor, Zeitfenster, explizit/fest, anderer Autor,
API-Key, Wiederherstellen, Konflikt nach dem Ersetzen, Audit, verzögerter
Index-Job), `tests/db/notes-links.db.test.ts` (Titelsuche: nur lesbar,
Topic-Rolle NONE, eigenes Projekt zuerst), `tests/content/attachments.test.ts`
(Verweise, Namen, Entschärfen, verwaiste Platzhalter), `tests/content/editor-bundle.test.ts`
(Lese-Seiten, Aufgaben und Suche importieren weder Editor noch
Markdown-Darstellung für den Browser), `tests/content/highlight-code.test.ts`
(Sprachen, unsinnige Angaben), `tests/content/editor-format.test.ts`
(Werkzeugleiste, Listen-Einrückung, Zählung), `e2e/inhalte.spec.ts`,
`e2e/live.spec.ts` (Live-Hinweis und Konflikt beim automatischen Speichern),
`tests/db/note-browser.db.test.ts` (Baum zählt nur Lesbares: gesperrtes
Topic, nur einzelne Topics, privat; Liste mit Auszug, Aufgaben, Sortierung,
Seiten, gesperrter Ort → nicht gefunden; Zähler der Abschnittsleiste),
`tests/content/note-browser-url.test.ts` (Adresse lesen und schreiben,
kaputte Angaben, Auszug), `e2e/notizen-ansicht.spec.ts` (Baum mit Zählern,
Ort → Liste → Notiz, Neuladen, Sortierung, Zurück, zweiter Nutzer ohne
Recht auch per direkter Adresse, Handy-Ebenen),
`e2e/notiz-editor.spec.ts` (Werkzeugleiste und Kürzel, Listen, Esc+Tab,
Ansichten samt Merken und Schmal, Vollbild, synchrones Scrollen, keine
fremden Hosts; automatisch speichern → neu laden → eine zusammengefasste
Version, Strg+S macht fest; Konflikt mit zweitem Kontext und Kopie;
offline nachholen; Warnung und Speichern beim Verlassen; Bild per
Einfügen und Ziehen → Vorschau und gerenderte Notiz, PDF als Link, Dateien
im Anhang-Ordner; verwaister Upload-Platzhalter entfernt und gemeldet;
Notiz-Verweis über den Dialog „Verweis einfügen“; Mermaid-Diagramm und
Fehlermeldung, Codeblock hervorgehoben in Vorschau und gerenderter Notiz,
eingeschleustes HTML im Diagramm wirkungslos; Hervorhebungs-Route nur
angemeldet und gleiche Herkunft), `e2e/vollbild.spec.ts` (Vollbild deckt
das Fenster, Textfeld wird höher, Esc-Regeln mit Tastatur-Ausweg, Anlegen
und Speichern im Vollbild, Inhalt bleibt). Eingaben in den Editor in E2E-Specs über
`e2e/support/editor.ts` (`fillNote`, `typeInNote`, `expectNoteText`).
