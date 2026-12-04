# Aufgaben

**Zweck:** Aufgaben aus Notizen sammeln und abhaken (Issue #40). Eine
Aufgabe ist eine GFM-Aufgabenzeile `- [ ] …` bzw. `- [x] …` in einer Notiz;
**die Notiz bleibt die einzige Wahrheit**. Die Tabelle `Task` ist nur ein
Index, der beim Speichern abgeglichen wird.

**Bausteine** (`lib/tasks/`):
- `parse.ts` (rein): `parseTasks` (Listenzeichen `-`/`*`/`+`/`1.`/`1)`,
  eingerückt, im Zitat; ohne Codeblöcke ``` und ~~~; leere `- [ ]` zählen
  nicht), `setTaskLineDone` (ändert genau das Zeichen zwischen den
  Klammern), `appendTaskLine`, `extractMentions`, `resolveMentions`,
  `reconcileTasks`, `lineOrigin`.
- `sync.ts`: `syncNoteTasks(db, note, { at })` gleicht den Index einer Notiz
  ab. Aufgerufen in der Transaktion von `createNote`, `saveNote` (nur bei
  Änderung) und `moveNote` (`lib/content/notes.ts`, je ein Aufruf) — der
  Index ist also nie neuer oder älter als der gespeicherte Text.
- `backfill.ts`: Worker-Job `tasks.backfill` (eingeplant in
  `lib/maintenance/periodic.ts`: beim Start sofort, dann alle 6 Stunden)
  zieht alle Notizen ohne oder mit veraltetem `NoteTaskState` nach —
  idempotent, Bestand also nicht in der SQL-Migration.
- `service.ts`: `listTasks`, `listOverviewTasks`, `setTaskDone`,
  `createTask`, `noteTasksByLine`, `listTaskTargetNotes`.
- `groups.ts` (rein): Gruppen Überfällig/Heute/Nächste 7 Tage (morgen bis
  heute + 7, gleitend statt Kalenderwoche — sonst stünde sonntags der
  Montag unter „Später“)/Später/Ohne Datum/Erledigt in Europe/Berlin,
  gezählt in Kalendertagen.

**Datenmodell** (Migration `20261204100000_aufgaben`, rein ergänzend):
`Task` (Notiz, Position, Zeile, Text, normalisierter Text, erledigt,
`dueDate` als Datum + `dueTime`, `dueText`, `dueRef`, `mentions`,
`assigneeIds`) und `NoteTaskState` (Notiz → abgeglichene Version). Ort und
Rechte kommen über die Notiz — Verschieben und Löschen ziehen von selbst mit
(Fremdschlüssel mit Cascade). Beim Verschieben (auch in ein anderes
Projekt) gleicht `syncNoteTasks` in derselben Transaktion neu ab: `@Name`
wird nach den Mitgliedern des neuen Orts zugeordnet.

**Stabile Kennung:** keine sichtbaren Marker im Text. Beim Abgleich bekommt
jede neue Aufgabenzeile die Id einer bisherigen: (1) gleicher normalisierter
Text in Reihenfolge (übersteht Einfügen, Umstellen, Duplikate, Abhaken), (2)
sonst die ähnlichste übrige (Dice über Zeichenpaare ≥ 0,5, bei Gleichstand
die nähere Position — übersteht Umformulieren und Tippfehler). Grenzen: Ein
völlig neu geschriebener Text ist eine neue Aufgabe (Kalender-Merker zur
alten Id passen dann nicht mehr); werden zwei ähnliche Aufgaben in einem
Schritt umgestellt *und* umformuliert, können die Ids tauschen.

**Fälligkeit und Bezugszeitpunkt:** erste Zeitangabe der Zeile über
`lib/dates` ([kalender.md](kalender.md)). Bezug ist der Zeitpunkt, an dem
die Textstelle entstand: beim Speichern „jetzt“, solange dieselbe Textstelle
(`dueText`) erkannt wird aber der gespeicherte `dueRef` — „Milch morgen“ →
„Milch kaufen morgen“ verschiebt nichts. Beim Nachziehen des Bestands gilt
die älteste Version einer ununterbrochenen Reihe, die die Zeile enthält
(höchstens 200 Versionen; zusammengefasste automatische Stände tragen den
Zeitpunkt ihrer Anlage, bis zu 10 Minuten zu früh).

**Zuständigkeit:** `@Name` wird Mitgliedern des Ortes zugeordnet
(`listPlaceMembers` in `lib/access`: Eigentümer, Projekt- und Topic-Mitglieder
mit mindestens Lesen; Admins nur als Mitglied; Gesperrte nie). Verglichen mit
Anzeigename (ohne Leerzeichen), seinem ersten Wort und dem Teil vor dem @ der
E-Mail, ohne Groß-/Kleinschreibung und Akzente — nur eindeutig. Beim
Tippen von `@` im Notiz-Editor schlägt eine Liste die Mitglieder des Ortes
vor und fügt ein Wort ein, das genau so eindeutig zugeordnet wird
(`lib/tasks/mention-suggest.ts`, Route `/api/notizen/erwaehnungen`, Details
in [notizen.md](notizen.md)). Das Feld „Neue Aufgabe“ hat keine Liste.
**Erinnerungen** (Web-Push, „Heute“ auf der Übersicht) bekommt die
zugewiesene Person, auf Wunsch auch für nicht zugewiesene Aufgaben ihrer
Orte — siehe [erinnerungen.md](erinnerungen.md).

**Abhaken** (`setTaskDone`): EDITOR an der Notiz. Die Zeile wird im
aktuellen Text gesucht (gespeicherte Zeile mit gleichem Text, sonst die eine
Zeile mit gleichem Text); fehlt sie oder ist sie nicht eindeutig →
`ConflictError` „inzwischen geändert“. Gespeichert über `saveNote` mit
`baseVersion` (bei gleichzeitiger Änderung ein zweiter Versuch mit frischem
Stand) und `autosave: true`: Mehrere Häkchen derselben Person innerhalb von
10 Minuten werden eine automatische Version (sonst überschwemmten Häkchen
die Versionsliste); über API-Keys immer eine feste Version. Audit
`task.done`/`task.reopen` zusätzlich zu `note.update`. Live-Aktualisierung
über `note.updated` (Aufgaben ändern sich nur mit ihrer Notiz).

**Anlegen** (`createTask`): Zeile `- [ ] Text` am Ende der gewählten Notiz
des Ortes (direkt unter eine abschließende Aufgabenliste, sonst nach einer
Leerzeile) oder der ältesten Notiz „Aufgaben“ des Ortes; fehlt sie, wird sie
angelegt. Text eine Zeile, höchstens 500 Zeichen, getipptes `- [ ]` fällt weg.

**Seiten:**
- Reiter **Aufgaben** (`…/aufgaben[?wer=meine][&erledigt=1]`, nach
  „Notizen“; am Handy in der wischbaren Reiterleiste): Schnelleingabe (nur
  EDITOR; eingeklappt hinter „+ Aufgabe“, offen bei leerer Liste —
  [projekte-topics.md](projekte-topics.md)), Filter Alle/Meine, Erledigte zeigen/ausblenden, Gruppen nach
  Fälligkeit, je Aufgabe Checkbox (nur mit Schreibrecht), Fälligkeit
  (überfällig rot), Zuständige, Link zur Notiz an der Zeile
  (`#aufgabe-z<Zeile>`, Ziel hervorgehoben). Projekt-Ebene: Projekt und
  alle sichtbaren Topics (Topic vor dem Notiztitel); Topic-Ebene: nur dieses.
- Gelesene Notiz: Checkboxen anklickbar (Markdown-Prop `taskBox`,
  `components/content/markdown-tasks.tsx`: rehype-Plugin nach
  rehype-sanitize setzt Sprungmarke und Quellzeile), im Editor bleibt es Text.
- Übersicht: **Heute** (heute fällig, überfällig, als Nächstes —
  [erinnerungen.md](erinnerungen.md)) und darunter **Offene Aufgaben** (8,
  meine zuerst, darin fällige oben, ohne die unter „Heute“).

**Rechte:** Lesen über `readableWhere` (lib/access) direkt in der Abfrage
über die Notiz; Topic-Rolle NONE → keine Aufgaben von dort, Topic-Liste 404.
Abhaken/Anlegen EDITOR (VIEWER: `AccessDeniedError`). API-Keys: READ liest,
WRITE schreibt (Minimum aus Scope und Nutzerrecht).

**MCP** (`mcp/tools/tasks.ts`): `list_tasks` (Ort, Status, `mine`,
`due_until`; Texte im `dataBlock`), `create_task`, `set_task_done` (beide nur
mit Schreibrecht).

**Tests:** `tests/tasks/parse.test.ts` (Parser, Abhaken, Mentions,
Zuordnung, Abgleich bei Einfügen/Umstellen/Umbenennen/Duplikaten, Herkunft,
Gruppen), `tests/tasks/markdown-tasks.test.ts`, `tests/db/tasks.db.test.ts`
(Index, stabile Id, Bezug, Abhaken mit Konflikt und Zusammenfassen, Rechte
VIEWER/NONE/API-Key, Sammel-Notiz, Zuständigkeit und Verschieben, Bestand),
`tests/db/mcp-kalender.db.test.ts` (MCP), `e2e/aufgaben.spec.ts`.
