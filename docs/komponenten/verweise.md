# Verweise aus Notizen

**Zweck:** Notizen verweisen auf andere Inhalte — Notizen, Dateien, Links
(Modell Bookmark) und Grafiken —, und jeder dieser Inhalte zeigt, in
welchen Notizen er verwendet wird („Verwendet in“). Issue #42.

**Adressen** (`lib/content/reference-parse.ts`, rein, im Server und im
Browser genutzt):
- Eingefügt wird ein normaler Markdown-Link auf die **stabile Adresse**
  `/verweis/<notiz|datei|link|grafik>/<id>`. Die Seite
  `app/(app)/verweis/[art]/[id]` prüft das Leserecht (über
  `resolveReferences` → `readableWhere`) und leitet auf die aktuelle
  Detailseite um — der Verweis überlebt Umbenennen und Verschieben (auch in
  ein anderes Topic oder Projekt). Unsichtbares oder Gelöschtes → normale
  404-Seite. Beim Verschieben in ein anderes Projekt bleiben verwiesene und
  eingebettete Inhalte, wo sie sind; die Rückfrage nennt ihre Zahl
  (`countNoteReferencesInto`, nur Lesbares — [projekte-topics.md](projekte-topics.md#verschieben)).
  Eigene Anhänge einer Notiz wandern mit (einzeln und gesammelt); dafür dient
  die Tabelle `NoteReference` dazu, gemeinsam genutzte zu erkennen
  ([projekte-topics.md](projekte-topics.md#mehrere-auf-einmal)).
- Bilder werden weiterhin eingebettet: `![name](/api/files/<id>/content)`
  (wie die Anhänge des Editors).
- Erkannt werden außerdem die älteren Adressen: `/api/files/<id>/content`,
  `/api/grafiken/<id>/vorschau`, `/projekte/<p>[/topics/<t>]/<notizen|
  dateien|links|grafiken>/<id>[/…]` (z. B. aus dem früheren
  „Notiz verlinken“), und absolute Adressen nur mit der Herkunft aus
  `AUTH_URL`/`PUBLIC_URL`. Ignoriert: umzäunte und eingerückte Codeblöcke,
  Inline-Code, externe Adressen, Ordner- und Listenansichten,
  `/notizen/neu`, Pfade mit `..`, `//` oder Backslash. Doppelte zählen einmal,
  der Selbstverweis einer Notiz gar nicht.
- `findReferenceSpans` liefert dieselben Verweise mit Position (auch
  Doppelte) — genutzt vom Export, der sie auf relative Pfade im ZIP
  umschreibt ([export.md](export.md)).

**Editor: Dialog „Verweis einfügen“** (`components/content/editor/
reference-picker.tsx`, ersetzt „Notiz verlinken“): Suche über Titel bzw.
Dateiname (Links auch über die Adresse), Filter Alles / Notizen / Dateien /
Links / Grafiken, Treffer mit Art-Symbol, Ort und Gruppen „Hier“ (derselbe
Ort), „Im Projekt“, „Andere Projekte“; Zeilen mindestens 44 px hoch. Fokus
beim Öffnen mit der Maus im Suchfeld, mit dem Finger (`pointer: coarse`)
auf dem Dialog selbst (`tabIndex=-1`; Esc, Tab und `aria-label` bleiben),
damit die Bildschirmtastatur Filter und Treffer nicht verdeckt; ein
getippter Buchstabe springt ins Suchfeld (`focusSearchOrList` wie bei der
Ortswahl).
Route `GET /api/verweise/suche?q=&projectId=&topicId=&noteId=&type=` (Sitzung,
Ratenbegrenzung `lookup` 300/min je Nutzer, höchstens 30 Treffer,
`REFERENCE_HITS_MAX` — sind es so viele, sagt der Dialog es;
`lib/content/reference-search.ts`, Rechte über `readableWhere`). Der frühere
`GET /api/notizen/suche` (`searchNoteTitles`) bleibt bestehen, der Editor
nutzt ihn nicht mehr.

**Darstellung** (`components/content/markdown.tsx`): Interne Links, die der
Parser erkennt, bekommen das Strichsymbol ihrer Art (`KindIcon`: Notiz, Datei, Link,
Grafik) und `data-ref-type` — allein aus der Adresse, ohne Datenbank.
Gilt überall, wo Markdown gerendert wird (Notiz, Versionen, Vorschau im
Editor, Markdown-Dateien). Keine Titel fremder Inhalte: Angezeigt wird nur
der Linktext, den die Notiz selbst enthält. Keine aufklappbare Vorschau.

**„Verwendet in“** (`components/content/used-in.tsx`) auf den Detailseiten
von Datei, Link, Grafik und Notiz: Notizen mit Verweis, nur lesbare
(`listReferencingNotes` mit `readableWhere`), zuletzt geänderte zuerst,
höchstens 50. Darunter Aufgaben, deren [Anmerkung](aufgaben.md#anmerkungen)
hierher verweist (`listReferencingRemarks`, ebenso nach Leserecht an der
Notiz): Link zur Detailansicht der Aufgabe, bei einer verwaisten Anmerkung zum
Abschnitt „Anmerkungen ohne Aufgabe“ der Notiz. Daneben **„Verweis kopieren“**: kopiert den fertigen
Markdown-Verweis in die Zwischenablage (Rückfall: Text zum Markieren).

**Datenmodell:** `NoteReference` (`noteId` → Note mit Kaskade, `targetType`
`NOTE|FILE|BOOKMARK|DIAGRAM`, `targetId` ohne Fremdschlüssel, `createdAt`;
Schlüssel aus allen drei Spalten, Index auf `targetType, targetId`).
Migration `20261203100000_note_reference`, rein ergänzend.
- Gepflegt in `createNote` und `saveNote` (`lib/content/notes.ts`) in
  derselben Transaktion — nur wenn sich der Inhalt ändert; automatisch
  gespeicherte Stände zählen wie feste. Wiederherstellen läuft über
  `updateNote`. Es gilt immer der **aktuelle** Stand, nicht ältere Versionen.
- **Aus Anmerkungen:** `TaskRemarkReference` (`remarkId` → TaskRemark mit
  Kaskade, sonst wie oben; Migration `20270109100000_anmerkung_verweise`),
  gepflegt in `saveTaskRemark`. Eigene Tabelle statt Herkunftsspalte, weil
  das Speichern der Notiz deren Zeilen ersetzt und beide sonst denselben
  Schlüssel hätten. Verweise auf die eigene Notiz zählen nicht. Mitgezählt
  auch beim Sammel-Verschieben (gemeinsam genutzte Anhänge, „verweist
  darauf“) und in „Ähnliches“ (schon verbunden); die Hinweise auf Verweise,
  die eine *verschobene* Notiz mitnimmt, zählen nur ihren Text.
- Verwaiste Zeilen beider Tabellen (Ziel gelöscht, Notiz bleibt) entfernt der Aufräumlauf
  `maintenance.cleanup` (älter als eine Stunde). Bis dahin zeigen sie nichts
  an: „Verwendet in“ hängt an der Detailseite des Ziels, und
  `resolveReferences` findet Gelöschtes nicht.

**Bestand nachziehen:** Nicht in der Migration (der Parser lebt in
TypeScript). Der Worker stellt beim Start den Job
`content.note-references.backfill` ein, wenn die InstanceSetting
`noteReferences.parserVersion` nicht der aktuellen
`REFERENCE_PARSER_VERSION` entspricht (dedupeKey je Version). Der Job
berechnet alle Notizen samt Anmerkungen neu (Stapel nach Id, jede Notiz in eigener
Transaktion mit Zeilensperre) und setzt danach die Version. Idempotent,
gleichzeitiges Speichern unkritisch. Erkennt der Parser künftig mehr (Version
2: Verweise aus Anmerkungen):
Version erhöhen, der Bestand wird beim nächsten Worker-Start neu berechnet.
Bis der Job durch ist, fehlen bei alten Notizen die Rückverweise.

**MCP:** `get_note` liefert `references` (Art, Id, `accessible`; Titel und
Adresse nur, wenn der Key das Ziel lesen darf) und `usedIn`; `get_file`,
`get_link`, `get_diagram` liefern `usedIn` (nur lesbare Notizen; bei einem
Verweis aus einer Anmerkung zusätzlich `task` mit Id und Text, `url` führt
dann zur Aufgabe) — jeweils
auch als Zeile im Text. Keine neuen Werkzeuge.

**Tests:** `tests/content/reference-parse.test.ts` (Adressmuster,
Codeblöcke, externe Adressen, Doppelte, fertiges Markdown),
`tests/db/references.db.test.ts` (Tabelle bei Anlegen/automatischem
Speichern/Ändern/Löschen, Rechte der Rückverweise mit Topic-Rolle NONE,
fremdem Projekt und API-Key, Auflösen ohne Titel, stabile Adresse nach dem
Verschieben, Auswahl-Suche mit Reihenfolge und Rechten, Bestand idempotent,
Aufräumen, MCP-Ausgabe), `tests/db/task-remarks.db.test.ts` und
`tests/db/move-many.db.test.ts` (aus Anmerkungen), `e2e/verweise.spec.ts` (Datei/Link/Grafik über den
Dialog einfügen, Art-Symbol, Ziel öffnen, „Verwendet in“ erscheint und
verschwindet, zweiter Nutzer ohne Leserecht, Kopieren und Verschieben,
Dialog im Mobilprofil), `e2e/notiz-editor.spec.ts` (Notiz über den Dialog).
