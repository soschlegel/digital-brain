# Grafiken (Mermaid, Excalidraw)

**Zweck:** Diagramme an Projekten und Topics — Mermaid als Text (auch für
KI über MCP gedacht) und Excalidraw zum freien Zeichnen, beide versioniert.

## Seiten

- `/projekte/<p>/grafiken` bzw. `/projekte/<p>/topics/<t>/grafiken` —
  Übersicht der Grafiken **genau an diesem Ort** als Karten mit Vorschau,
  24 je Seite (`DIAGRAM_PAGE_SIZE`, `?seite=N`,
  [Listen blättern](oberflaeche.md#listen-blättern)): weniger als in den
  Zeilenlisten, weil der Browser jede Mermaid-Vorschau zeichnet; geht bei zwei
  und drei Spalten auf
  (mit Bearbeitungsrecht Auswahlmodus, Kästchen oben links auf der Karte,
  [oberflaeche.md](oberflaeche.md#auswahlmodus));
  anlegen (Titel, Art, bei Mermaid eine Vorlage), umbenennen, verschieben
  (an ein anderes Topic, ans Projekt oder in ein anderes Projekt —
  [projekte-topics.md](projekte-topics.md#verschieben); Versionen und
  Vorschaubild wandern mit, danach öffnet sich die Grafik am neuen Ort),
  löschen. Ist der Ort ein Eingang: Etikett „neu“, „Neu (n) | Alle“
  (`?eingang=neu`), „Als gesichtet markieren“ im Auswahlmodus, auf der Karte
  unter „Bearbeiten“ und auf der Seite der Grafik unter „Mehr“
  ([schnelleingang.md](schnelleingang.md#eingang-durchsehen)); offene
  Editoren stört das nicht (Version bleibt gleich).
- `…/grafiken/<id>` — Editor bzw. Ansicht mit Versionsliste. Am Handy
  ohne Rollen-Etikett im Orts-Kopf (`data-compact-head`); „nur lesen“
  steht weiter in der Zeile zum Stand. „Mehr“ erscheint nur mit Inhalt: am
  Eingang und, wo öffentliche Links erlaubt sind, „Öffentlich teilen …“
  ([teilen-links.md](teilen-links.md)).
  `?version=N` zeigt eine ältere Version (nur lesen, „Wiederherstellen“).
  Liegt die Grafik inzwischen an einem anderen Ort, wird umgeleitet.

## Verhalten

- **Mermaid:** Quelltext links, Live-Vorschau rechts (mobil untereinander),
  entprellt. Bei Syntaxfehlern erscheint die Meldung über der letzten
  gültigen Vorschau. Vorlagen: Ablauf, Sequenz, ER, Mindmap, Gantt,
  Zustände (`lib/diagrams/templates.ts`). Speichern per Knopf oder Strg+S;
  Warnung beim Verlassen mit ungespeicherten Änderungen. Export SVG/PNG.
  Mermaid wird nur im Browser geladen (dynamischer Import) mit
  `securityLevel: "strict"`, ohne HTML-Beschriftungen, Thema hell/dunkel
  nach Systemeinstellung. Das erzeugte SVG wird **nie inline** eingesetzt,
  sondern als Data-URL in ein `<img>` (keine Skripte, kein DOM-Zugriff).
  Die Syntax prüft nur der Browser; der Server behandelt den Quelltext als
  Text.
- **Excalidraw:** nur clientseitig (`next/dynamic`, `ssr: false`, samt
  CSS). Speichern per Knopf/Strg+S und automatisch 2 s nach der letzten
  Änderung; Status sichtbar („Gespeichert (Version n)“, „Ungespeicherte
  Änderungen“, „Speichert…“, Fehler). Änderungen, die Excalidraw beim Laden
  selbst meldet, zählen erst nach der ersten Eingabe — Öffnen erzeugt keine
  Version. Gespeichert wird die Szene als JSON (`serializeAsJSON`, nur
  nicht gelöschte Elemente und nur benutzte eingebettete Bilder). Export
  PNG/SVG. **Schriften** kommen aus der App (`/api/excalidraw-assets/fonts/…`,
  aus `node_modules/@excalidraw/excalidraw/dist/prod/fonts`, gesetzt über
  `window.EXCALIDRAW_ASSET_PATH`) — kein CDN, offline lauffähig. Die
  UI-Schrift (Assistant) bündelt Next aus dem Paket-CSS.
- **Vollbild** (beide Editoren, `components/fullscreen.tsx`, gemeinsam mit
  Notiz-Editor und PDF-Betrachter): Knopf „Vollbild“/„Vollbild beenden“
  (`aria-pressed`) vorn in der Leiste. Der Editor wird zur Überlagerung über
  das ganze Fenster (über Seitenleiste und unterer Leiste, sichere Ränder frei,
  Seite dahinter scrollt nicht); Hinweis bei Änderung von anderswo,
  Speichern, Export und Status bleiben darin. Nur die Klassen wechseln —
  Editor und Excalidraw-Szene werden nicht neu aufgebaut, Ungespeichertes
  bleibt. Mermaid: Quelltext und Vorschau nebeneinander in voller Resthöhe
  (schmal untereinander je zur Hälfte). **Esc:** Mermaid beendet sofort.
  Excalidraw behandelt Esc selbst und hält die Taste immer an; deshalb
  entscheidet der Editor in der Capture-Phase anhand des Zustands vor der
  Taste: Läuft eine Eingabe (Text, neues Element, Linie, Zuschneiden), ist
  ein Menü/Popup/Dialog/Kontextmenü offen oder ein anderes Werkzeug als
  „Auswahl“ aktiv, oder steht der Fokus in einem Textfeld, gehört Esc der
  Zeichnung; sonst beendet es das Vollbild. Eine bloße Auswahl zählt nicht
  (Esc hebt sie in Excalidraw nicht auf).
- **Vorschau in der Übersicht:** Mermaid wird im Browser gerendert (als
  `<img>`); Excalidraw zeigt ein PNG, das der Browser beim Speichern erzeugt
  (max. 480 px Kante). Der Server prüft es (PNG-Signatur, IHDR, ≤ 300 KB,
  ≤ 1024 px) und liefert es nur über `/api/grafiken/<id>/vorschau` als
  `image/png` mit `nosniff` aus. Wiederherstellen oder Änderungen ohne
  Vorschau (z. B. MCP) verwerfen sie. **Fehlt sie**, zeichnet der Browser
  des nächsten Betrachters sie selbst (`excalidraw-preview.ts`,
  `excalidraw-thumb.tsx`: aktuellen Stand über `GET /api/grafiken/<id>`
  laden, `exportToBlob`, eine Grafik nach der anderen, je Grafik/Version
  höchstens einmal je Seitenaufruf). Mit Schreibrecht am Ort (Übersicht)
  bzw. beim Öffnen im Editor wird das Bild über
  `PUT /api/grafiken/<id>/vorschau` `{ version, preview }` gespeichert
  (Herkunft, JSON, Größe, PNG geprüft; Grenze „save“). Der Dienst
  (`setDiagramPreview` mit `forVersion` und `onlyIfMissing`) nimmt es nur für
  genau die gezeichnete Version und nur, solange keine Vorschau da ist —
  keine neue Version, kein Ereignis, `updatedAt` bleibt; so entsteht keine
  Schleife über die Live-Aktualisierung und niemand überschreibt ein
  vorhandenes Bild. Betrachter ohne Schreibrecht sehen das gezeichnete Bild
  nur (kein Speichern). Leere Zeichnungen zeigen „Leere Zeichnung“.
- **Versionen:** jede inhaltliche Speicherung erhöht `Diagram.version` und
  legt eine `DiagramVersion` (Inhalt, Titel, Autor, Zeitpunkt) an.
  Identischer Inhalt (nach Normalisierung) erzeugt keine. Umbenennen und
  Verschieben erzeugen keine Version. Wiederherstellen legt eine **neue**
  Version mit dem alten Inhalt an. Speichern mit veralteter Basis
  (`baseVersion`) → 409 statt stillem Überschreiben.
- **Automatische Stände zusammenfassen** (Excalidraw): Der Editor schickt
  beim Speichern nach einer Zeichenpause `autosave: true`. Ist die letzte
  Version selbst automatisch gespeichert (`DiagramVersion.autosave`), vom
  selben Autor und vor weniger als 10 Minuten **angelegt**
  (`AUTOSAVE_COALESCE_MS`), wird sie **ersetzt** (Inhalt, `updatedAt`)
  statt eine neue anzulegen — ein langes Zeichnen ergibt so höchstens eine
  Version je 10 Minuten. Die Versionsnummer steigt trotzdem (die ersetzte
  Zeile bekommt die neue Nummer), damit `baseVersion` jede Änderung erkennt
  (zweiter Tab, MCP); in der Versionsliste entstehen dadurch Lücken.
  Explizites Speichern (Knopf, Strg+S), Wiederherstellen, Mermaid und
  Änderungen über API-Keys legen immer eine neue Version an (API-Keys auch
  mit `autosave: true`). Explizites Speichern ohne Änderung macht eine
  eigene automatische letzte Version zur festen. Die Versionsliste zeigt
  den Zeitpunkt der letzten Änderung und markiert automatische Stände. Der
  Eintrag `diagram.update` im AuditLog wird ebenso fortgeschrieben
  ([betrieb.md](betrieb.md#protokoll-auditlog)).

- **Live:** Jede Änderung meldet ein Echtzeit-Ereignis (`lib/diagrams/events.ts`,
  in der Transaktion, nur Art, Ids, Version und Ort): `diagram.created`,
  `diagram.updated` (neue Version, Wiederherstellen, Umbenennen — dann mit
  unveränderter Version), `diagram.moved` (je einmal alter und neuer Ort),
  `diagram.deleted`. Grafik-Übersicht, Startseite und die Nur-Lese-Ansicht
  (VIEWER bzw. ältere Version) laden sich daraufhin neu (`LiveRefresh`). Die
  Editoren (Mermaid, Excalidraw) überschreiben nie: Sie zeigen bei höherer
  Version bzw. Umzug/Löschen den Hinweis „wurde inzwischen geändert“ mit
  „Neu laden“ (`remote-change.tsx`); Speichern meldet über `baseVersion` den
  Konflikt. Eigene Speicherungen lösen keinen Hinweis aus (Version höchstens
  die gespeicherte bzw. Ereignis während des Speicherns).

## Grenzen und Prüfung (`lib/diagrams/content.ts`)

Titel 1–200 Zeichen. Mermaid ≤ 200 000 Zeichen (Zeilenenden vereinheitlicht).
Excalidraw ≤ 15 MB JSON, ≤ 20 000 Elemente; zod prüft grob das Format
(`type: "excalidraw"`, Elemente mit `id`/`type`, eingebettete Dateien nur
als `data:image/…;base64`) und reduziert den AppState auf
`viewBackgroundColor`, `gridSize`, `gridStep`, `gridModeEnabled`,
`lockedMultiSelections`. HTTP-Rumpf beim Speichern begrenzt
(`SAVE_REQUEST_MAX_BYTES`, sonst 413).

## Rechte

Alles über `lib/access` (`requireContentRole`) am Ort der Grafik:
lesen (Liste, Inhalt, Versionen, Vorschau) ab `VIEWER`; anlegen, ändern,
umbenennen, verschieben (Quelle **und** Ziel), löschen, wiederherstellen ab
`EDITOR`. Löschen von Grafiken ist Inhaltsbearbeitung (EDITOR), nicht
Verwaltung. API-Key mit `READ` liest nur. Unsichtbar → 404, zu wenig Recht
→ 403. VIEWER bekommen die Nur-Lese-Ansicht; der Server lehnt Speichern
unabhängig von der Oberfläche ab.

Speichern läuft über einen Route-Handler (`PUT /api/grafiken/<id>`), weil
Excalidraw-Szenen das 1-MB-Limit von Server Actions sprengen. Schutz gegen
Cross-Site-Anfragen: `Origin` muss zum Host passen, Rumpf muss JSON sein
([http.md](http.md)).

## Dienste (`lib/diagrams/service.ts`) — auch für MCP

Jede Funktion nimmt einen `Actor`, prüft Rechte, validiert mit zod und
schreibt Änderungen samt AuditLog (`diagram.create|update|restore|rename|
move|delete`) und Echtzeit-Ereignis in einer Transaktion.

| Funktion | Recht | Ergebnis |
|---|---|---|
| `pageDiagrams(actor, { projectId, topicId? }, { page? })` | VIEWER | eine Seite (`ListPage<DiagramSummary>`) mit dem, was die Karte zeigt: Vorschau-Kennzeichen und `mermaidSource` nur für die Grafiken dieser Seite; Excalidraw-Szenen liest sie nie |
| `listDiagramsAtPlaces(actor, { projectId, topicIds, skip, take })` | VIEWER je Ort (`readableWhereAtPlaces`) | MCP `list_diagrams`: eine Abfrage über mehrere Orte, `{ items, total }` (ohne Vorschau-Kennzeichen) |
| `getDiagram(actor, id)` | VIEWER | `DiagramDetail` (mit `content`, `role`, `canEdit`) |
| `createDiagram(actor, { projectId, topicId?, title, kind, content?, template? })` | EDITOR | `DiagramSummary` (Version 1) |
| `updateDiagramContent(actor, id, { content, baseVersion?, previewPng?, autosave? })` | EDITOR | `{ version, changed, coalesced }` |
| `renameDiagram(actor, id, title)` | EDITOR | — |
| `moveDiagram(actor, id, topicId \| null)` | EDITOR (Quelle + Ziel) | — |
| `deleteDiagram(actor, id)` | EDITOR | — |
| `listDiagramVersions(actor, id)` | VIEWER | `DiagramVersionSummary[]` (neueste zuerst) |
| `getDiagramVersion(actor, id, version)` | VIEWER | `DiagramVersionDetail` |
| `restoreDiagramVersion(actor, id, version)` | EDITOR | `{ version, changed }` |
| `getDiagramPreview(actor, id)` / `setDiagramPreview(actor, id, png \| null, { forVersion?, onlyIfMissing? })` | VIEWER / EDITOR | PNG-Bytes bzw. gespeichert ja/nein (nur Excalidraw) |

Für MCP: Mermaid-Grafiken mit `createDiagram({ kind: "MERMAID", content })`
anlegen und mit `updateDiagramContent` ändern (`baseVersion` mitgeben, um
gleichzeitige Änderungen im Browser nicht zu überschreiben).

## Suche (Andockstelle RAG)

Die Detailseite zeigt unter „Verwendet in“ den Abschnitt „Ähnliches“
([aehnliches.md](aehnliches.md)).

`diagramIndexText({ title, kind, content })` (`lib/diagrams/index-text.ts`,
rein) liefert `{ title, text }` — Mermaid: Titel + Quelltext; Excalidraw:
Titel + Texte der nicht gelöschten Textelemente (und Rahmennamen) — oder
`null`, wenn nichts zu indexieren ist. `afterDiagramChange({ type:
"upsert" | "delete", diagramId, projectId, topicId })` in `service.ts` wird
nach jeder Änderung aufgerufen und tut vorerst nichts; hier hängt das
RAG-Paket den Index-Job an.

## Datenmodell

`Diagram` (`kind`, `title`, `content` als Text, `version`, `previewPng`
(Bytes, optional — Migration `20261128170000_diagram_preview`),
`createdById`) und `DiagramVersion` (`version`, `title`, `content`,
`authorId`, `autosave`, `updatedAt` — Migration
`20261129100000_diagram_version_autosave`; bestehende Versionen gelten als
fest). Löschen kaskadiert auf die Versionen.

## Dateien

`lib/diagrams/` (Dienste, Prüfung, Vorlagen, Indextext, HTTP-Hilfen),
`lib/diagrams/events.ts` (Echtzeit-Ereignisse),
`components/diagrams/` (Übersicht, Editoren, Versionsliste, Hinweis bei
Änderungen von anderswo, Server Actions), `app/api/grafiken/[diagramId]/` (Speichern und aktueller Stand,
`versionen`, `vorschau` lesen und nachholen), `app/api/excalidraw-assets/fonts/` (Schriften), Seiten unter
`…/grafiken/` und `…/grafiken/[diagramId]/`.

## Tests

`tests/diagrams/diagrams-pure.test.ts` (Normalisierung, Grenzen,
Vorschauprüfung, `diagramIndexText`), `tests/db/diagrams.db.test.ts`
(Versionierung, identischer Inhalt, Konflikt, Wiederherstellen, VIEWER,
Topic-Rolle NONE, API-Key READ/WRITE, Verschieben, Löschen, Audit),
`tests/db/diagram-preview.db.test.ts` (Vorschau nachholen: nur passende
Version, nur wenn fehlend, keine Version, `updatedAt` bleibt, Rechte),
`e2e/grafiken-vorschau.spec.ts` (Änderung ohne Vorschau: Leser sieht sie
gezeichnet ohne Speichern, Bearbeiter speichert sie in Übersicht und
Editor ohne neue Version; Route lehnt Leser, fremde Herkunft und veraltete
Version ab),
`tests/db/diagram-events.db.test.ts` (Ereignisse: Reihenfolge, Ort, keine
Inhalte, keine bei unverändertem Inhalt), `e2e/grafiken-live.spec.ts`
(drei Kontexte: Liste und Startseite live, Nur-Lese-Ansicht folgt, Editor
zeigt nur Hinweis und meldet beim Speichern den Konflikt, Löschen),
`tests/db/diagrams-autosave.db.test.ts` (Zusammenfassen: gleicher Autor,
Zeitfenster, explizit/fest, anderer Autor, API-Key, Wiederherstellen,
Konflikt nach dem Ersetzen, Audit),
`e2e/grafiken.spec.ts` (Mermaid inkl. Fehler, Vorlagen, Export und
Wiederherstellen; Excalidraw zeichnen, speichern, neu laden, Export,
automatische Stände zusammengefasst und durch Speichern festgesetzt,
Vorschau-Route, keine Anfragen an fremde Hosts, Schriften lokal; VIEWER
nur lesen, Server lehnt Speichern und fremde Herkunft ab),
`e2e/vollbild.spec.ts` (Mermaid und Excalidraw: Vollbild deckt das Fenster
auch am Handy, Inhalt bleibt beim Umschalten, Esc-Regeln, Speichern im
Vollbild).

Mermaid-Editor, Ansicht: Umschalter Quelltext / Geteilt / Vorschau
(`mermaid-view`); bei „Vorschau“ füllt das Bild die Fläche, im Vollbild das
ganze Fenster. Der Zustand ist nur im Browser, nicht gespeichert.
