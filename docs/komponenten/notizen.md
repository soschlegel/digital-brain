# Notizen

**Zweck:** Markdown-Notizen am Projekt oder an einem Topic, versioniert und
durchsuchbar.

**Seiten** (Projekt- und Topic-Ebene gleich, gemeinsame Bausteine in
`components/content/notes-pages.tsx`)
- `…/notizen` — Liste (neueste zuerst) mit Indexstatus, „Neue Notiz“.
- `…/notizen/neu`, `…/notizen/<id>/bearbeiten` — Editor
  (`note-editor.tsx`, siehe unten). Die Schnellnotiz der Übersicht bleibt
  ein einfaches Textfeld.
- `…/notizen/<id>` — Ansicht, Indexstatus mit „Neu indexieren“,
  Verschieben (Ziel: andere Orte desselben Projekts mit EDITOR-Recht),
  Löschen.
- `…/notizen/<id>/versionen[?v=N]` — Versionsliste, Version ansehen,
  „Diese Version wiederherstellen“.
- Eine Notiz an einem anderen Ort als der Adresse → 404.

**Editor** (`components/content/note-editor.tsx`, Bausteine in
`components/content/editor/`):
- Quelltext mit Markdown-Hervorhebung über **CodeMirror 6** (nur
  `@codemirror/state|view|commands|language|lang-markdown`, `@lezer/highlight`;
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
- Ansichten **Text / Geteilt / Vorschau** (`editor/view-mode.ts`, im
  Browser gemerkt). Schmale Bildschirme (< 1024 px) kennen kein „Geteilt“ —
  dort Text mit Umschalter zur Vorschau. In „Geteilt“ scrollen Text und
  Vorschau synchron: Die Vorschau trägt an den obersten Blöcken die
  Quellzeile (`data-line`, gesetzt nach rehype-sanitize), dazwischen wird
  interpoliert. **Vollbild** als Überlagerung über die Seite. Darunter Wort-
  und Zeichenzahl.

**Darstellung:** `components/content/markdown.tsx` — react-markdown mit
remark-gfm (Tabellen, Aufgabenlisten, Durchgestrichenes) und
rehype-sanitize. Rohes HTML wird nie übernommen; externe Links öffnen in
neuem Tab mit `rel="noopener noreferrer nofollow"`, interne (`/…`) im selben.
Optional löst ein `resolveUrl` Adressen auf (genutzt für relative Pfade in
Repo-Markdown, siehe [git.md](git.md)); was er ablehnt, wird zu Text bzw.
zum Alternativtext.

**Dienste** (`lib/content/notes.ts`, alle mit `Actor`, Rechte über
`lib/access`, AuditLog in derselben Transaktion, danach Indexierung):

| Funktion | Recht | Hinweis |
|---|---|---|
| `listNotes(actor, { projectId, topicId? })` | VIEWER | `topicId` fehlt/null = nur Notizen direkt am Projekt |
| `getNote(actor, noteId)` | VIEWER | inkl. `role`, `canEdit`, Autoren |
| `createNote(actor, { projectId, topicId?, title, content? })` | EDITOR | Version 1 |
| `updateNote(actor, noteId, { title?, content?, baseVersion? })` | EDITOR | neue Version nur bei Änderung; `baseVersion` veraltet → `ConflictError` |
| `deleteNote(actor, noteId)` | EDITOR | samt Versionen und Chunks |
| `moveNote(actor, noteId, { topicId: string \| null })` | EDITOR alt + neu | nur innerhalb des Projekts; Chunks wechseln sofort mit |
| `listNoteVersions(actor, noteId)` | VIEWER | neueste zuerst |
| `getNoteVersion(actor, noteId, version)` | VIEWER | |
| `restoreNoteVersion(actor, noteId, version)` | EDITOR | legt eine NEUE Version mit dem alten Stand an |

Audit-Aktionen: `note.create`, `note.update`, `note.move`, `note.delete`,
`note.restore`. Echtzeit-Ereignisse (in der Transaktion): `note.created`,
`note.updated`, `note.moved` (alter und neuer Ort), `note.deleted` — Listen,
Detailseite und Übersicht laden sich daraufhin neu, der Editor zeigt nur einen
Hinweis (siehe [server-worker-ereignisse.md](server-worker-ereignisse.md)). Server Actions: `app/(app)/projekte/content-actions.ts`.

**Regeln:** Titel 1–200 Zeichen, Inhalt bis 1 Mio. Zeichen, Zeilenenden
werden zu `\n`. Die aktuelle Fassung ist immer auch als `NoteVersion`
gespeichert (`Note.version` = neueste Nummer). Speichern sperrt die Zeile
(`FOR UPDATE`), damit Versionen fortlaufend bleiben. Löschen dürfen
EDITOR (wie Ändern).

**Tests:** `tests/db/content-rag.db.test.ts`, `tests/content/editor-format.test.ts`
(Werkzeugleiste, Listen-Einrückung, Zählung), `e2e/inhalte.spec.ts`,
`e2e/notiz-editor.spec.ts` (Werkzeugleiste und Kürzel, Listen, Esc+Tab,
Ansichten samt Merken und Schmal, Vollbild, synchrones Scrollen, keine
fremden Hosts). Eingaben in den Editor in E2E-Specs über
`e2e/support/editor.ts` (`fillNote`, `typeInNote`, `expectNoteText`).
