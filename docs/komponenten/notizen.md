# Notizen

**Zweck:** Markdown-Notizen am Projekt oder an einem Topic, versioniert und
durchsuchbar.

**Seiten** (Projekt- und Topic-Ebene gleich, gemeinsame Bausteine in
`components/content/notes-pages.tsx`)
- `…/notizen` — Liste (neueste zuerst) mit Indexstatus, „Neue Notiz“.
- `…/notizen/neu`, `…/notizen/<id>/bearbeiten` — Editor
  (`note-editor.tsx`): Titel, Markdown, Live-Vorschau (breit nebeneinander,
  schmal per Umschalter).
- `…/notizen/<id>` — Ansicht, Indexstatus mit „Neu indexieren“,
  Verschieben (Ziel: andere Orte desselben Projekts mit EDITOR-Recht),
  Löschen.
- `…/notizen/<id>/versionen[?v=N]` — Versionsliste, Version ansehen,
  „Diese Version wiederherstellen“.
- Eine Notiz an einem anderen Ort als der Adresse → 404.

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

**Tests:** `tests/db/content-rag.db.test.ts`, `e2e/inhalte.spec.ts`.
