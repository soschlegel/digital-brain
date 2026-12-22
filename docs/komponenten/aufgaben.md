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
- `service.ts`: `listTasks`, `listOpenTasksOfRender` (offene Aufgaben für
  „Heute“ und die Übersicht, je Seitendarstellung einmal), `listOverviewTasks`, `setTaskDone`,
  `createTask`, `noteTasksByLine`, `listTaskTargetNotes`; `toTaskItems`
  (Zeilen → Anzeige, auch für die Sammelseite).
- `collection.ts` und `collection-filter.ts`: Sammelseite `/aufgaben`
  ([unten](#sammelseite)).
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
Denselben Weg nutzt das Übernehmen eines KI-Aufgabenvorschlags (Stufe 2,
[llm.md](llm.md#funktion-d-termine-und-aufgaben-vorschlagen)): bei Notizen
in dieselbe Notiz, bei Dateien und Links in „Aufgaben“ am selben Ort.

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
  rehype-sanitize setzt Sprungmarke und Quellzeile; auch in Listen mit
  Leerzeilen zwischen den Einträgen, wo die Checkbox in einem Absatz steckt),
  im Editor bleibt es Text. **Archiv** (nur Anzeige, Text unverändert):
  `rehypeTaskArchive` (nach `rehypeTaskLines`, erzeugt nur feste Elemente)
  nimmt in jeder ungeordneten Liste die direkten Einträge mit Häkchen samt
  Unterpunkten heraus und stellt sie in gleicher Reihenfolge in
  `<details><summary>Erledigt (n)</summary>` direkt hinter die Liste
  (eingeklappt); verschachtelte Listen je für sich, ganz erledigte Liste →
  nur das Archiv, `ol`, Einträge ohne Checkbox und Listen ohne Erledigte
  unverändert. Darstellung `components/tasks/task-archive.tsx` (Client):
  Sprung `#aufgabe-z<Zeile>` beim Laden und bei `hashchange` klappt das
  umschließende Archiv auf und scrollt hin; Auf-/Zu-Zustand je Seite und
  Liste (`data-task-archive` = Quellzeile der Liste) nur im Speicher, damit
  Abhaken (`router.refresh()`) es nicht zuklappt. React-Schlüssel: Kästchen
  nach Aufgaben-Id, Archiv nach Listenzeile — react-markdown zählt
  Schlüssel je Tag (`li-0` …), sonst erbte der nachrückende Eintrag Zustand
  und vorläufiges Häkchen des abgewanderten. Nur mit `taskBox`, also nicht
  in Editor-Vorschau, Versionen, Teilen-Seite, Dateien und Suche.
- Übersicht: **Heute** (heute fällig, überfällig, als Nächstes —
  [erinnerungen.md](erinnerungen.md)) und darunter **Offene Aufgaben** (8,
  meine zuerst, darin fällige oben, ohne die unter „Heute“) mit Link „Alle
  Aufgaben“ auf die Sammelseite.

**Rechte:** Lesen über `readableWhere` (lib/access) direkt in der Abfrage
über die Notiz; Topic-Rolle NONE → keine Aufgaben von dort, Topic-Liste 404.
Abhaken/Anlegen EDITOR (VIEWER: `AccessDeniedError`). API-Keys: READ liest,
WRITE schreibt (Minimum aus Scope und Nutzerrecht).

**MCP** (`mcp/tools/tasks.ts`): `list_tasks` (Ort, Status, `mine`,
`due_until`; Texte im `dataBlock`), `create_task`, `set_task_done` (beide nur
mit Schreibrecht).

**Tests:** `tests/tasks/parse.test.ts` (Parser, Abhaken, Mentions,
Zuordnung, Abgleich bei Einfügen/Umstellen/Umbenennen/Duplikaten, Herkunft,
Gruppen), `tests/tasks/markdown-tasks.test.ts` (Checkboxen, Archiv:
gemischt, ganz erledigt, verschachtelt, `ol`, Leerzeilen, ohne `taskBox`),
`tests/db/tasks.db.test.ts`
(Index, stabile Id, Bezug, Abhaken mit Konflikt und Zusammenfassen, Rechte
VIEWER/NONE/API-Key, Sammel-Notiz, Zuständigkeit und Verschieben, Bestand),
`tests/db/mcp-kalender.db.test.ts` (MCP), `e2e/aufgaben.spec.ts`;
Sammelseite: `tests/tasks/collection-filter.test.ts` (Adresse lesen/bauen),
`tests/db/tasks-collection.db.test.ts` (nur Lesbares, Filter, ausgeblendet/
archiviert, Sperren, Seiten, nach Projekt), `e2e/aufgaben-seite.spec.ts`
(Filter in der Adresse, Zurück-Knopf, abhaken, Konflikt, gesperrt, Handy).

## Sammelseite

`/aufgaben` (`app/(app)/aufgaben/page.tsx`, Issue #103): alle lesbaren
Aufgaben über Projekte und Topics hinweg. Hauptpunkt „Aufgaben“ der
Navigation (nach „Heute“, Standard an; am Handy unter „Mehr“ und in der
Schublade — die untere Leiste bleibt bei drei Punkten), Seite im
Schnellwechsler über `availableNavItems`.

- **Filter in der Adresse** (`lib/tasks/collection-filter.ts`, rein):
  `projekt`, `topic` (nur mit Projekt), `status=offen|erledigt|alle`,
  `wer=meine`, `faellig=ueberfaellig|heute|woche|ohne`, `gruppe=projekt`,
  `alle-projekte=1`, `seite`. Tolerant gelesen (Kaputtes → Standard),
  Standardwerte fehlen in der Adresse; jede Filteränderung führt auf Seite 1,
  ein Projektwechsel verwirft das Topic. Umschalter als Links, Projekt,
  Topic und Fälligkeit als Auswahl (`components/tasks/filter-select.tsx`,
  `router.push` — Zurück-Knopf stellt den vorigen Filter her).
- **Abfrage** (`lib/tasks/collection.ts`, `listTaskCollection`): eine
  Ladung `listVisibleProjects`, daraus Lesefilter `readableWhereOfViews` in
  der Abfrage, Projektauswahl und Schreibrecht je Aufgabe (`canEdit` aus
  der wirksamen Rolle; `lock` = `archived` bzw. `readonly` für die gesperrte
  Checkbox mit Hinweis). Sortiert offen vor erledigt, Fälligkeit aufsteigend
  (überfällige zuerst), ohne Datum zuletzt; „Nach Projekt“ zuerst nach
  Projektname. Seiten zu 100 (`skip`/`take`, Zahl über `count`), zu hohe
  Seite → letzte. „Nächste 7 Tage“ = heute bis heute + 7 (wie die Gruppen).
  Bestehende Indizes genügen (`Task(done, dueDate)`, `Note(projectId,
  topicId)`); keine Migration.
- **Ausgeblendete und archivierte Projekte:** ohne gewähltes Projekt
  weggelassen wie auf der Übersicht (`quietProjectIds`-Regel), Zahl und
  „Einbeziehen“ (`alle-projekte=1`) unter den Filtern. Ein ausdrücklich
  gewähltes Projekt erscheint immer. Archivierte sind lesbar, nicht abhakbar
  (Regel 7; `setTaskDone` lehnt mit `ArchivedProjectError` ab).
- **Unbekannter oder unsichtbarer Ort** in der Adresse: leere Liste mit
  Hinweis (keine Auskunft, ob es ihn gibt), keine Fehlerseite.
- Gruppen nach Fälligkeit (`groupTasks`) oder je Projekt, Zeilen im
  Listenmuster (`TaskRow` mit `flat`), Ort „Projekt › Topic · Notiz“,
  Kalender-Knöpfe wie in den übrigen Listen, Live-Aktualisierung über
  `TASK_EVENTS`. Leerzustand erklärt Aufgaben bzw. bietet „Filter
  zurücksetzen“.
