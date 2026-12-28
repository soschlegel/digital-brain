# Aufgaben

**Zweck:** Aufgaben aus Notizen sammeln und abhaken (Issue #40). Eine
Aufgabe ist eine GFM-Aufgabenzeile `- [ ] …` bzw. `- [x] …` in einer Notiz;
für die Aufgabe selbst (Text, Häkchen, Fälligkeit, Zuständige) **bleibt die
Notiz die einzige Wahrheit**. Die Tabelle `Task` ist nur ein Index, der beim
Speichern abgeglichen wird. Daneben kann eine Aufgabe eine
[Anmerkung](#anmerkungen) tragen — eigener Text in eigener Tabelle, den der
Index-Abgleich nie löscht — und mit Projekten oder Topics
[verknüpft](#verknüpfte-projekte) sein, ebenfalls in eigener Tabelle.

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
  idempotent, Bestand also nicht in der SQL-Migration. Danach
  `recheckDueDates`: jede Aufgabe mit erkanntem Datum wird mit ihrem gemerkten
  Bezug (`dueRef`) neu gelesen; weicht das Ergebnis ab (geänderte Regel),
  werden nur Fälligkeit, Vorschlag und `@Name` angepasst (`updateMany` nur,
  wenn Text und Bezug noch dieselben sind). So wurde auch der
  [Bestand umgestellt](#umstellung-des-bestands). Notiztext, Versionen und
  Kalender-Merker bleiben. Ohne Regeländerung ändert der Lauf nichts.
- `due.ts` (rein, auch im Browser): `readTaskDates` trennt markierte
  Fälligkeit, Vorschlag und `@Name`; `markSuggestedDue`, `withDue`
  ([unten](#fälligkeit)). `due-suggestions.ts`: Vorschläge übernehmen und
  ablehnen.
- `service.ts`: `listTasks` (die ersten `limit`, Standard 500; mit `noteId`
  **alle** Kästchen der Notiz, sonst wäre das 501. nicht abhakbar),
  `listTasksWindow` (Ausschnitt und Gesamtzahl, MCP), `pageTasks` (Reiter),
  `listOpenTasksOfRender` (offene Aufgaben für
  „Heute“ und die Übersicht, je Seitendarstellung einmal), `listOverviewTasks`, `setTaskDone`,
  `createTask`, `noteTasksByLine`, `listTaskTargetNotes` (die 50 zuletzt
  geänderten Notizen und die Zahl aller; fehlt eine, sagt es das Formular);
  `toTaskItems`
  (Zeilen → Anzeige, auch für die Sammelseite).
- `collection.ts` und `collection-filter.ts`: Sammelseite `/aufgaben`
  ([unten](#sammelseite)).
- `remarks.ts`, `remark-text.ts`: Anmerkungen ([unten](#anmerkungen)).
- `display.ts` (rein): `taskDisplayText` — Anzeigetext in Listen ohne die
  markierte Zeitangabe (unten, „Anzeige“).
- `groups.ts` (rein): Gruppen Überfällig/Heute/Nächste 7 Tage (morgen bis
  heute + 7, gleitend statt Kalenderwoche — sonst stünde sonntags der
  Montag unter „Später“)/Später/Ohne Datum/Erledigt in Europe/Berlin,
  gezählt in Kalendertagen.

**Datenmodell** (Migration `20261204100000_aufgaben`, rein ergänzend; dazu
`Note.checklist`, unten):
`Task` (Notiz, Position, Zeile, Text, normalisierter Text, erledigt,
`dueDate` als Datum + `dueTime`, `dueText`, `dueRef`, Vorschlag
`suggestDate`/`suggestTime`/`suggestText`/`suggestDismissed` (Migration
`20270114100000_aufgaben_faelligkeit_vorschlag`), `mentions`, `assigneeIds`) und `NoteTaskState` (Notiz → abgeglichene Version). Ort und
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

**Fälligkeit und Vorschläge:** siehe [Fälligkeit](#fälligkeit).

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

**Anzeige in Listen** (`taskDisplayText`): Relative Zeitwörter veralten
(„Schornsteinfeger anrufen @morgen“ hieße am Fälligkeitstag noch „morgen“).
Weil die Fälligkeit als Datum daneben steht, zeigen Listen (Reiter,
Sammelseite, Übersicht samt „Heute“-Kachel und „Als Nächstes“) den Text
ohne die markierte Fundstelle `dueText` (samt `@`) und die Füllwörter davor
(„bis“, „am“ …) und leeren Klammern. Nur wenn es ein Datum gibt und die
Fundstelle genau einmal im Text steht; bleibt nichts übrig, bleibt der Text.
Der Notiztext ändert sich nicht (ganzer Text als `title`, die Checkbox nennt
ihn im zugänglichen Namen). Erinnerungen per Push zeigen weiter den ganzen
Text.

**Abhaken** (`setTaskDone`): EDITOR an der Notiz. Die Zeile wird im
aktuellen Text gesucht (gespeicherte Zeile mit gleichem Text, sonst die eine
Zeile mit gleichem Text); fehlt sie oder ist sie nicht eindeutig →
`ConflictError` „inzwischen geändert“. Gespeichert über `saveNote` mit
`baseVersion` (bei gleichzeitiger Änderung ein zweiter Versuch mit frischem
Stand) und `autosave: true`: Mehrere Häkchen derselben Person innerhalb von
10 Minuten werden eine automatische Version (sonst überschwemmten Häkchen
die Versionsliste); über API-Keys immer eine feste Version. Audit
`task.done`/`task.reopen` je Häkchen zusätzlich zu `note.update` (das wie
die Version fortgeschrieben wird). Live-Aktualisierung
über `note.updated` (Aufgaben ändern sich nur mit ihrer Notiz).

**Abhaken in der Oberfläche** (`components/tasks/task-checkbox.tsx`): Am
Handy ist die Trefferfläche 44 × 44 px (`<label>` um das 20-px-Kästchen,
negative Ränder halten die Zeilenhöhe) — in Listen und in der gelesenen
Notiz. In Listen ist der Zeilentext die Beschriftung der Checkbox
(`TaskTextToggle`): Am Handy hakt ein Tipp darauf ab (der Text ist dort kein
Link), breit öffnet ein Klick die [Detailansicht](#anmerkungen) (Markieren
bleibt möglich, abgehakt wird dabei nie); ohne Schreibrecht ist er überall
ein Link dorthin. **Rückgängig**
(`components/tasks/task-undo.ts`): Nach erfolgreichem Abhaken in einer
Liste (`TaskRow`, nicht in der Notiz) erscheint unten „Erledigt · <Text> ·
Rückgängig“ (Text ab 60 Zeichen gekürzt) über den allgemeinen
Meldungs-Baustein (`showToast`, [oberflaeche.md](oberflaeche.md#meldungen)):
6 Sekunden, angehalten bei Zeiger oder Fokus darauf, × schließt; ein Host im
App-Layout (die Zeile ist nach dem Neuladen weg), eine stets vorhandene
Live-Region. Wird die Aufgabe über die Checkbox wieder geöffnet, schließt
`dismissTaskDone` genau diese Meldung. Rückgängig ruft dieselbe Server
Action mit „offen“ — Rechte wie beim Abhaken; scheitert es (z. B. Zeile
inzwischen geändert), steht der Fehler in einer neuen Meldung (9 s).
**Eine Ladung je Klick:** Die neue Seite (samt Zählern der Navigation und
„Heute“) kommt mit der Antwort der Server Action; das eigene Live-Ereignis
lädt nicht noch einmal, ein Fehler dagegen holt den aktuellen Stand
([server-worker-ereignisse.md](server-worker-ereignisse.md#eigene-änderungen)).
Gilt auch für „+ Eintrag“, Anmerkungen und das Anlegen („+ Aufgabe“ im Reiter
und auf `/aufgaben`, Schnelleingabe der Übersicht; `ownFormAction`).
**Verbindungsabbruch** (`components/connection.ts`): Kommt die Server Action
nicht durch, steht statt der Fehlerseite eine Meldung an Ort und Stelle
(`role="alert"`) — am Kästchen „Keine Verbindung – nicht gespeichert. Bitte
erneut versuchen.“ (in Listen unter der Zeile), das vorläufige Häkchen geht
zurück; bei „Rückgängig“ eine neue Meldung, wieder mit „Rückgängig“.
Eingegebener Text bleibt stehen. Ob der Server doch gespeichert hat, ist dann
ungewiss: Den Stand holt die Live-Aktualisierung, die Meldung am Kästchen
verschwindet mit ihm. Beim Anlegen (nicht wiederholbar) bittet die Meldung,
erst in der Liste nachzusehen. Eine Anmerkung, deren Text genau so schon
gespeichert ist, meldet beim zweiten Versuch keinen Konflikt.

**„+ Eintrag“ in der gelesenen Notiz** (`addTaskToList`,
`lib/tasks/list-append.ts`, Client `components/tasks/task-list-add.tsx`):
Unter jeder Aufgabenliste (mindestens ein direkter Eintrag mit Checkbox;
`ul` und `ol`), die nicht selbst in einer Aufgabenliste steckt, steht ein
Feld „+ Eintrag“ — unter den offenen Einträgen, vor dem Archiv „Erledigt
(n)“ (`rehypeTaskListAdd` merkt die Quellzeile der Liste vor,
`rehypeTaskArchive` setzt den Platzhalter; Markdown-Prop `taskListAdd`).
Nur mit `canEdit` (also nicht im archivierten Projekt, nicht für VIEWER),
nicht in Editor-Vorschau, Versionen, Teilen-Seite. Enter oder „Hinzufügen“
hängt `- [ ] Text` ans Ende der **obersten Ebene genau dieser Liste** (nach
dem letzten Eintrag samt Unterpunkten und Fortsetzungszeilen), mit
Zitat-Präfix, Einrückung und Listenzeichen der Liste (nummeriert: nächste
Nummer; lockere Liste mit Leerzeile); LF/CRLF bleiben. Die Liste ist über
ihre erste Zeile (1-basiert) und deren Wortlaut (`listAnchor`, Häkchen
zählen nicht) bestimmt; der Server prüft beides gegen den aktuellen Text,
sucht bei verschobener Zeile den Wortlaut (nur eindeutig, nie im
Codeblock) und meldet sonst `ConflictError` — nichts wird geschrieben, der
Text bleibt im Feld (kein Neuladen, sonst verschwände das Feld mit einer
gelöschten Liste). Eingabe mit zod (eine Zeile, keine Steuerzeichen,
höchstens 500 Zeichen nach `cleanNewTaskText`; Text steht nie am
Zeilenanfang, Markdown-Zeichen darin bleiben Text der Aufgabe). Rechte über
`requireContentRole` (EDITOR, Archiv). Gespeichert wie das Abhaken
(`saveNote` mit `baseVersion`, `autosave: true`, ein zweiter Versuch bei
gleichzeitiger Speicherung). Das Feld wird sofort geleert und bleibt
fokussiert (am Handy bleibt die Tastatur offen); mehrere Einträge laufen
nacheinander (Warteschlange). Scheitert einer, kommt sein Text zurück ins
Feld; steht dort schon Neues, darunter in eine Liste mit „Erneut hinzufügen“
und „Verwerfen“.

**Anlegen** (`createTask`): Zeile `- [ ] Text` am Ende der gewählten Notiz
des Ortes (direkt unter eine abschließende Aufgabenliste, sonst nach einer
Leerzeile) oder der ältesten Notiz „Aufgaben“ des Ortes; fehlt sie, wird sie
angelegt. Als Checkliste geführte Notizen stehen nicht zur Wahl und zählen
auch nicht als Sammel-Notiz, sonst wäre die neue Aufgabe gleich ausgeblendet;
nur ausdrücklich über `noteId` (MCP) bleiben sie ein Ziel. Text eine Zeile, höchstens 500 Zeichen, getipptes `- [ ]` fällt weg.
Wege dorthin: Reiter „Aufgaben“ (Ort fest, Notiz wählbar), Sammelseite
`/aufgaben` („+ Aufgabe“ mit Ortswahl, `createTaskAtAction`) und die
Schnelleingabe der Übersicht mit „Aufgabe“ (`createQuickTask` in
`lib/overview/service.ts`, [uebersicht.md](uebersicht.md)) — beide letzten
immer in die Sammel-Notiz des gewählten Orts, Ziel-Format und Cookie
`db_schnellnotiz_ziel` wie die Schnellnotiz, Eingaben mit zod; Schreibrecht
und Archiv prüft `createTask` über `requireContentRole` (EDITOR).
Denselben Weg nutzt das Übernehmen eines KI-Aufgabenvorschlags (Stufe 2,
[llm.md](llm.md#funktion-d-termine-und-aufgaben-vorschlagen)): bei Notizen
in dieselbe Notiz, bei Dateien und Links in „Aufgaben“ am selben Ort.

**Seiten:**
- Reiter **Aufgaben** (`…/aufgaben[?wer=meine][&erledigt=1|nur][&seite=N]`, nach
  „Notizen“; am Handy in der wischbaren Reiterleiste): Schnelleingabe (nur
  EDITOR; eingeklappt hinter „+ Aufgabe“, offen bei leerer Liste —
  [projekte-topics.md](projekte-topics.md)), Umschalter Offen/Erledigt/Alle und
  Alle/Meine (`components/tasks/segmented.tsx`, derselbe Baustein wie auf der
  Sammelseite; Adresse in `lib/tasks/place-filter.ts`: `erledigt=1` = Alle,
  `erledigt=nur` = Erledigt), Gruppen nach Fälligkeit, darin dieselbe
  Zeilenliste wie auf der Sammelseite (Issue #135; vorher ein Kartenraster).
  100 je Seite; bei mehreren Seiten steht hinter den Gruppen „(n auf dieser
  Seite)“. „Meine zuerst“ innerhalb gleicher Fälligkeit gilt je Seite, über
  alle Seiten führt der Filter „Meine“.
  Der Ort in der Zeile führt in die Notiz an die Zeile der Aufgabe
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
  Abhaken (Seite lädt neu) es nicht zuklappt. React-Schlüssel: Kästchen
  nach Aufgaben-Id, Archiv nach Listenzeile — react-markdown zählt
  Schlüssel je Tag (`li-0` …), sonst erbte der nachrückende Eintrag Zustand
  und vorläufiges Häkchen des abgewanderten. Nur mit `taskBox`, also nicht
  in Editor-Vorschau, Versionen, Teilen-Seite, Dateien und Suche.
  **Hängender Einzug** (überall, wo Markdown Kästchen zeigt): Einträge mit
  Kästchen rücken um dessen Spalte ein, das Kästchen um dasselbe Maß zurück
  (Konstanten in `markdown-tasks.tsx`; am Handy in der gelesenen Notiz 32,
  sonst 24 px) — Folgezeilen, weitere Absätze und Unterlisten stehen bündig
  mit dem Text. Unterlisten und ihr Archiv brauchen deshalb keinen eigenen
  Einzug. **Punkte und Nummern** (`taskListClass`): Einträge ohne Kästchen
  behalten ihren Punkt (in der Kästchen-Spalte), nummerierte Aufgabenlisten
  ihre Nummern (eigene Spalte vor den Kästchen); der Text steht in beiden
  Fällen bündig mit dem der Aufgaben. Aufgabenlisten und „+ Eintrag“ sind wie
  andere Listen auf 75 Zeichen begrenzt, damit das Zeichen der Anmerkung
  rechts in jeder Listenart in derselben Spalte steht.
- **Zeile** (`TaskRow`, immer in einer `RowList`; überall gleich): Checkbox,
  Text, darunter links Fälligkeit, Zuständige, Sperrgrund und Ort (Link zur
  Notiz), rechts an fester Stelle „In den Kalender“ (nur offene Aufgaben mit
  Datum) und die Detailansicht („Details“ bzw. „Anmerkung“ mit farbiger
  Sprechblase). Auffällig ist nur der Aufgabentext: Alles darunter ist
  gedämpft, Links sind am Unterstrich bei Zeiger oder Fokus zu erkennen, der
  Kalender ist auch breit ein Symbol mit zugänglichem Namen und Tooltip. Den
  Sperrgrund nennt jede Liste (`lockOf`: archiviert vor Leserecht). Am Handy
  einzeilig: Ort gekürzt, Sperrgrund nur als Schloss (Text für
  Bildschirmleser), Detailansicht nur als Symbol (wie der Kalender
  44 × 44 px); die Ortszeile ist 44 px hoch und ersetzt den unteren
  Innenabstand — etwa 80 px je Aufgabe.
- Übersicht: **Heute** (heute fällig, überfällig, als Nächstes —
  [erinnerungen.md](erinnerungen.md)) und darunter **Offene Aufgaben** (8,
  meine zuerst, darin fällige oben, ohne die unter „Heute“) mit Link „Alle
  Aufgaben“ auf die Sammelseite.
- Übersicht von Projekt und Topic: **Offene Aufgaben** (die ersten 5,
  Reihenfolge wie `listTasks`) mit derselben Zeile (`TaskRow`),
  Kalender-Knöpfen und Checkbox nach Schreibrecht am Ort der Aufgabe
  (`components/places/place-overview.tsx`).

**Rechte:** Lesen über `readableWhere` (lib/access) direkt in der Abfrage
über die Notiz; Topic-Rolle NONE → keine Aufgaben von dort, Topic-Liste 404.
Abhaken/Anlegen EDITOR (VIEWER: `AccessDeniedError`). API-Keys: READ liest,
WRITE schreibt (Minimum aus Scope und Nutzerrecht).

**MCP** (`mcp/tools/tasks.ts`): `list_tasks` (Ort, Status, `mine`,
`due_until`, `include_checklists`; Texte im `dataBlock`, Checklisten-Einträge
mit `[checklist]`; Fälligkeit nur aus `@Datum`, sonst `dueSuggestion`),
`create_task` (`due` schreibt die Markierung), `set_task_done` (beide nur mit
Schreibrecht); Anmerkungen siehe [unten](#anmerkungen), Verknüpfungen
[hier](#verknüpfte-projekte). Das Merkmal der Notiz lesen und setzen `list_notes`,
`get_note`, `create_note`, `update_note` ([mcp.md](mcp.md)).

**Tests:** `tests/tasks/parse.test.ts` (Parser, Abhaken, Mentions,
Zuordnung, Abgleich bei Einfügen/Umstellen/Umbenennen/Duplikaten, Herkunft,
Gruppen), `tests/tasks/markdown-tasks.test.ts` (Checkboxen, Archiv:
gemischt, ganz erledigt, verschachtelt, `ol`, Leerzeilen, ohne `taskBox`;
Feld „+ Eintrag“: Platz vor dem Archiv, nur oberste Aufgabenliste, nicht
ohne Kästchen oder Renderer; hängender Einzug),
`tests/db/place-overview.db.test.ts` (Zeile und Schreibrecht in der
Projekt- und Topic-Übersicht),
`tests/db/tasks.db.test.ts`
(Index, stabile Id, Bezug, Abhaken mit Konflikt und Zusammenfassen, Rechte
VIEWER/NONE/API-Key, Sammel-Notiz, Zuständigkeit und Verschieben, Bestand,
„+ Eintrag“: Liste, Version, Eingaben, Konflikt, Rechte),
`tests/tasks/list-append.test.ts` („+ Eintrag“ als Textoperation: CRLF/LF,
Dateiende, zwei Listen, verschachtelt, nur Erledigte, Zitat, Nummern,
locker, Markdown-Zeichen, Konflikte), `e2e/listeneintrag.spec.ts`,
`tests/db/mcp-kalender.db.test.ts` (MCP), `e2e/aufgaben.spec.ts`;
Alltagsweg: `tests/tasks/display.test.ts` (Zeitwort ausblenden),
`tests/db/tasks.db.test.ts` (Schnelleingabe „Aufgabe“: Ort, Datum, Rechte,
Rückgängig), `tests/db/archive.db.test.ts` (archiviert),
`tests/misc/preferences.test.ts` (untere Leiste), `e2e/aufgabenweg.spec.ts`
(Schnelleingabe, „+ Aufgabe“, Rückgängig, Zeilentext am Handy);
Sammelseite: `tests/tasks/collection-filter.test.ts` (Adresse lesen/bauen, `checklisten`),
`tests/tasks/place-filter.test.ts` (Adresse des Reiters),
`tests/db/tasks-collection.db.test.ts` (nur Lesbares, Filter, ausgeblendet/
archiviert, Sperren, Seiten, nach Projekt), `e2e/aufgaben-seite.spec.ts`
(Filter in der Adresse, Zurück-Knopf, abhaken, Konflikt, gesperrt, Handy:
Leiste, eingeklappte Filter, Trefferfläche, Rückgängig); Checklisten:
`tests/db/checklist.db.test.ts` (Schalter ohne Version mit Audit, Rechte
VIEWER/Archiv, Filter in Listen, Sammelseite, Zähler, „Heute“,
Erinnerungen, MCP, Hinweis, Abhaken/„+ Eintrag“, Export, Nachziehen
falscher Fälligkeiten), `e2e/checkliste.spec.ts`.

## Fälligkeit

Issue #154, Entscheidung des Eigentümers vom 27.12.2026: Fällig ist eine
Aufgabe nur mit einem **markierten** Datum. Vorher zählte das erste erkannte
Datum der Zeile; Versionsnummern, „heute“ in Statuszeilen und
Entscheidungsdaten wurden so zu Fälligkeiten.

**Regeln** (`readTaskDates` in `lib/tasks/due.ts`):
- `@` direkt gefolgt von einer Zeitangabe, die `lib/dates` versteht
  ([kalender.md](kalender.md)): `@27.12.`, `@morgen um 15 Uhr`, `@nächsten
  Freitag`, `@bis Freitag`. Der Treffer muss genau hinter dem `@` beginnen;
  das erste markierte Datum zählt. Nicht in E-Mail-Adressen (vor dem `@` steht
  ein Wortzeichen) und nicht in Inline-Code.
- Ein markiertes Datum darf **vorbei** sein (`@27.12.` am 28.12. ist
  überfällig): Ohne Hinweis gar keine Fälligkeit zu setzen, obwohl jemand sie
  ausdrücklich schreibt, wäre schlimmer als bei unmarkierten Daten zu raten.
- **`@Wort` als Datum oder Person** (`@Sonntag`, `@August`): Heißt ein Mitglied
  des Ortes so (`isMemberName`, auch mehrdeutig), ist es die Person, sonst das
  Datum. Der bloße Monat ist sein Erster, im laufenden Monat der letzte Tag; Kurzformen
  („@Jan“) sind nie ein Monat. `@` + Ziffer ist nie eine Person. Eine
  Markierung zählt nicht als `@Name` (`mentions`), die Aufgabe bleibt also
  „nicht zugewiesen“.
- **Bezugszeitpunkt** (`dueRef`, für Fälligkeit und Vorschlag): der Zeitpunkt,
  an dem die Textstelle entstand — beim Speichern „jetzt“, solange derselbe
  Kern (`dueCore`: ohne `@` und „bis“, „am“ …) erkannt wird aber der
  gespeicherte. „Milch @morgen“ → „Milch kaufen @morgen“ verschiebt nichts, und
  ein `@` vor einem alten „morgen“ meint weiter den Tag von damals. Beim
  Nachziehen des Bestands gilt die älteste Version einer ununterbrochenen
  Reihe, die die Zeile enthält (höchstens 200 Versionen; zusammengefasste
  automatische Stände tragen den Zeitpunkt ihrer Anlage, bis zu 10 Minuten zu
  früh).

### Vorschläge

Ohne markiertes Datum ist das erste unmarkierte ein **Vorschlag**
(`suggestDate`, `TaskItem.suggestion`; nicht bei erledigten). Er zählt nirgends
als Fälligkeit (Gruppen, „Heute“, Zähler, Erinnerungen, Kalender-Knopf,
`due_until`).

- **Übernehmen** (`resolveDueSuggestions`, `accept`): schreibt das `@` in die
  Zeile, hinter Wörter wie „bis“ („bis @Freitag“). Ergäbe das nicht denselben
  Tag und dieselbe Uhrzeit — ein Mitglied heißt „Sonntag“ —, steht dort das
  ausdrückliche Datum. Gespeichert wie Abhaken (`saveNote`, zusammengefasste
  Version), je Notiz einmal, AuditLog `task.due_accept`.
- **„Kein Fälligkeitsdatum“** (`dismiss`): `suggestDismissed` im Index, für
  alle; Notiz und Version bleiben, AuditLog `task.due_dismiss`, Ereignis
  `note.updated` mit unveränderter Version. Gilt, solange derselbe Kern erkannt
  wird; ein anderes Datum wird neu vorgeschlagen. Verschwindet die Zeile, ist
  die Ablehnung weg (anders als eine Anmerkung).
- **Rechte:** EDITOR an der Notiz, nicht im Archiv (`requireWritableNote`).
  Leser sehen den Vorschlag ohne Knöpfe. Die Oberfläche schickt den gezeigten
  Tag mit; weicht er ab, gibt es einen `ConflictError`. Bei mehreren hält eine
  Notiz mit Konflikt oder Sperre die übrigen nicht auf (`skipped`).
- **Oberfläche:** `DueSuggestion` in jeder `TaskRow`, auf der Detailansicht und
  in der gelesenen Notiz unter der Aufgabe (`rehypeTaskNotes`, Markdown-Prop
  `taskNotes`; nicht in Checklisten). Sammelseite: Zeile „n Aufgaben nennen ein
  Datum ohne @“ mit **Vorschläge (n)** (`?vorschlaege=1`, nur offene, nach
  erkanntem Tag sortiert) und „Alle übernehmen“/„Alle verwerfen“ je Seite mit
  Rückfrage. Gezählt werden die lesbaren am gewählten Ort (mit „Meine“),
  nach denselben Regeln für Checklisten, Archiv und ausgeblendete Projekte.
  „Heute“ nennt Vorschläge bis heute mit Link dorthin (`todayOverview.suggested`,
  ruhige Ansicht `hasSuggestedToday` ohne Zahl).
- **Eingabefelder** (`DueHint`: „+ Aufgabe“, Schnelleingabe, „+ Eintrag“):
  „Fällig morgen, Di 29.12.?“ unter dem Feld; ein Tipp setzt das `@` in den
  Text. Ob ein `@Wort` ein Mitglied meint, entscheidet erst der Server.

**Fälligkeit vorgeben** (`createTask` mit `due`, KI-Vorschläge; `withDue`):
markiert denselben Tag im Text oder hängt „bis @TT.MM.JJJJ“ an.

### Umstellung des Bestands

Die Migration ergänzt nur Spalten. Beim ersten Start danach liest
`tasks.backfill` jede Aufgabe mit bisheriger Fälligkeit neu: „bis Freitag“ wird
zum Vorschlag für **denselben** Tag (gleicher Bezug), auch wenn er schon vorbei
ist. Zeilen, in denen zufällig schon ein `@` vor dem Datum stand, bleiben
fällig. Notizen und Versionen ändern sich nicht. Bis der Lauf durch ist
(Sekunden bis wenige Minuten), zeigen Listen noch die alte Fälligkeit, erinnert
wird aber schon nicht mehr daran. Der Lauf schreibt die Zahl ins Worker-Log.
Eine Mitteilung gibt es nicht; sichtbar sind die Vorschläge an den Aufgaben, auf
der Sammelseite und unter „Heute“.

**Tests:** `tests/tasks/due.test.ts` (Regeln, Übernehmen, Vorgeben),
`tests/db/task-due.db.test.ts` (Index, Mitglied, Rechte, Konflikt, Filter,
Umstellung, Erinnerungen), `tests/tasks/markdown-tasks.test.ts`,
`tests/db/mcp-kalender.db.test.ts`, `e2e/faelligkeit.spec.ts`.

## Anmerkungen

Wunsch des Eigentümers (Dezember 2026): aus der Liste direkt in die Aufgabe
statt in die Notiz, und dort Text, der mitwächst — erst eine Idee, später
Einzelheiten mit Doku und Verweisen, auch auf Projekte. Entschieden für eine
**eigene Tabelle** statt eingerückter Zeilen in der Notiz: Die Notiz bleibt
kurz, der Preis ist die Bindung an eine Zeile, die sich ändern kann (unten,
„Verwaist“).

**Datenmodell** `TaskRemark` (Migration `20270108100000_aufgaben_anmerkung`,
rein ergänzend): `noteId` (Kaskade; Ort und Rechte über die Notiz), `taskId`
(eindeutig, **SetNull**), `taskText` (Wortlaut der Aufgabe, folgt ihr beim
Abgleich), `content` (Markdown, höchstens 100 000 Zeichen, nie leer),
`version`, angelegt/geändert von. `updatedAt` meint nur den Inhalt.
Anmerkungen haben **keinen Versionsverlauf**; `version` dient nur der
Konfliktprüfung.

**Dienste** (`lib/tasks/remarks.ts`): `getTaskDetail` (Aufgabe samt
Anmerkung), `saveTaskRemark` (anlegen/ändern; leer = löschen),
`listOrphanRemarks`, `assignOrphanRemark`, `deleteOrphanRemark`,
`listRemarksOfTasks`. Regeln:
- `baseVersion` ist Pflicht (0 = es gab keine); weicht sie ab →
  `ConflictError`. Die Oberfläche schickt zusätzlich die Id mit, weil die
  Zählung nach Leeren und Neuanlegen wieder bei 1 beginnt.
- Geschrieben wird unter der Zeilensperre der Notiz, wie `saveNote` samt
  Abgleich — die Aufgabe kann nicht gleichzeitig verschwinden.
- Notiztext, Notizversion und `Note.updatedAt` ändern sich nie. AuditLog
  `task.remark`, `task.remark_delete`, `task.remark_assign`
  (`entityType` `TaskRemark`, ohne Inhalt). Ereignis `note.updated` mit
  unveränderter Version (wie der Checklisten-Schalter): Listen und
  Detailseiten laden neu, der Editor ignoriert es.
- Rechte: lesen ab VIEWER, schreiben ab EDITOR; archiviertes Projekt, Topic
  oder archivierte Notiz → nur lesen (`requireEntryRole`).

**Verwaist:** Verschwindet die Zeile (gelöscht oder so umformuliert, dass
der Abgleich sie als neue Aufgabe zählt), löscht `syncNoteTasks` nur die
`Task`-Zeile; die Anmerkung bleibt mit `taskId = null` an der Notiz. Die
gelesene Notiz zeigt sie unter „Anmerkungen ohne Aufgabe“
(`components/tasks/orphan-remarks.tsx`, nur wenn es welche gibt) mit altem
Wortlaut, Inhalt, „Zuordnen“ (Aufgaben derselben Notiz ohne Anmerkung) und
„Löschen“ mit Rückfrage. Löschen der Notiz löscht ihre Anmerkungen mit.
**Wieder anhängen** (`reattachRemarks` in `sync.ts`, Issue #140): Legt der
Abgleich eine neue Aufgabe an, deren normalisierter Text genau dem gemerkten
Wortlaut einer verwaisten Anmerkung derselben Notiz entspricht, gehört sie ihr
wieder — in derselben Transaktion, AuditLog `task.remark_assign` mit
`automatic: true`. Das ist der Fall „Zeile ausgeschnitten, automatisch
gespeichert, wieder eingefügt“. Bei mehreren gleichen bekommt die erste
Aufgabe die älteste Anmerkung. Abweichender Text, schon vorhandene Aufgaben
und andere Notizen bleiben außen vor; dafür gibt es „Zuordnen“.

**Detailansicht** `/aufgaben/<id>` (`app/(app)/aufgaben/[id]/page.tsx`,
unbekannt oder unsichtbar → 404): Text, Checkbox, Fälligkeit, Zuständige,
Ort, „In der Notiz … zeigen“, „In den Kalender“, darunter die Anmerkung
über die Markdown-Komponente (Verweise wie in Notizen, das Recht am Ziel
prüft `/verweis/…`). Kästchen in einer Anmerkung sind keine Aufgaben. Die
Adresse gilt, solange die Aufgabe ihre Id behält.
**Bearbeiten** (`components/tasks/remark-form.tsx`, vom Browser erst beim
Öffnen geladen, angestoßen schon beim Hinzeigen; bis dahin zeigt
`remark-editor.tsx` weiter die Anmerkung, scheitert das Laden, steht dort eine
Meldung): Quelltextfeld,
Werkzeugleiste und „Verweis einfügen“ des Notiz-Editors, dazu „Projekt
verlinken“ (sichtbare Projekte und Topics als `/projekte/…`-Link — anders
als `/verweis/…` nicht stabil, wenn der Kurzname geändert wird).
Ausdrückliches Speichern, kein automatisches; kein Einfügen von Bildern.
Währenddessen ruht die Live-Aktualisierung: Entfernte jemand die Zeile,
würde die Seite sonst zur 404 und der Text ginge verloren. Bei einem
Konflikt bleibt der Text im Feld.

**Wege dorthin:** jede `TaskRow` (Reiter, Sammelseite, Übersichten) und ein
kleines Symbol rechts an jeder Aufgabenzeile der gelesenen Notiz
(`note-task-boxes.tsx`), farbig, wenn es eine Anmerkung gibt.

**Suche:** Teil des Index-Texts der Notiz ([rag-suche.md](rag-suche.md)), auch
für die KI-Auswertung am Ort. Ein Treffer in einer Anmerkung nennt die Aufgabe
und führt zu ihr, verwaist zum Abschnitt der Notiz
([rag-suche.md](rag-suche.md#treffer-in-anmerkungen)). **„Verwendet in“**
zeigt am Ziel eines Verweises aus einer Anmerkung die Aufgabe
([verweise.md](verweise.md)). **Export/GitHub-Sicherung:**
`aufgaben.md` ([export.md](export.md)). **Öffentliche Links** zeigen
Anmerkungen nicht.

**MCP:** `list_tasks` liefert je Aufgabe `remark` (Version, Inhalt bis 2000
Zeichen, im `dataBlock`), mit `task_id` eine Aufgabe mit ganzer Anmerkung
(Ausschnitte zu 20 000 Zeichen über `remark_offset`); `set_task_remark`
ersetzt sie (`base_version`, leer = löschen).

Kalender und Detailansicht funktionieren auch mit reinem Leserecht (bis
Dezember 2026 endete die Detailansicht einer Aufgabe mit Datum für Leser in
einer Fehlerseite).

**Tests:** `tests/db/task-remarks.db.test.ts` (alles Obige außer der
Oberfläche), `tests/tasks/remark-text.test.ts` (Index-Text), `e2e/aufgaben-anmerkung.spec.ts`.

## Verknüpfte Projekte

Issue #139, Entscheidungen des Eigentümers vom 27.12.2026: Eine Aufgabe lässt
sich mit Projekten und Topics verknüpfen (Idee → ausgearbeitet → eigenes
Projekt), mit Rückverweis am Ziel.

**Datenmodell** `TaskPlaceLink` (Migration
`20270111100000_aufgaben_verknuepfung`, rein ergänzend): verankert wie die
Anmerkung (`noteId` mit Kaskade, `taskId` mit **SetNull**, `taskText`), Ziel
`projectId` und `topicId` (null = das Projekt selbst), beide mit Kaskade:
Gelöschtes Ziel oder gelöschte Notiz nehmen die Verknüpfung mit. Zwei
Teilindizes (wie `PlaceVisit`) erlauben je Aufgabe und Ziel nur eine. Wer
verknüpft hat, steht nur im AuditLog. `formerTaskId` (Migration
`20270112100000_verknuepfung_fruehere_aufgabe`) ist nur bei verwaisten gesetzt:
die Id der verschwundenen Aufgabe, ohne Fremdschlüssel.

**Dienste** (`lib/tasks/place-links.ts`; Schreibrecht, Zeilensperre, Audit und
Ereignis teilen sie mit den Anmerkungen in `lib/tasks/beside-note.ts`):
- `setTaskPlaceLink` (setzen/lösen, wiederholbar), `getTaskPlaceLinks`,
  `listPlaceLinksOfTasks`, `listTasksLinkedTo` (Rückverweis),
  `listOrphanPlaceLinks`, `assignOrphanPlaceLinks`, `deleteOrphanPlaceLinks`.
- **Setzen und Lösen:** EDITOR an der Notiz der Aufgabe (nicht im Archiv von
  Projekt, Topic oder Notiz) **und** Leserecht am Ziel. Unlesbares und
  unbekanntes Ziel melden denselben Fehler. Das Ziel ändert sich nicht und
  darf deshalb archiviert sein. Wer nur einzelne Topics lesen darf, kann das
  Projekt selbst nicht verknüpfen.
- **Nicht freigegeben:** Wer die Aufgabe sieht, das Ziel aber nicht lesen darf,
  bekommt nur die Zahl solcher Ziele (`notShared`) — kein Name, keine Farbe,
  kein Symbol, kein Link, keine Id. Lösen kann er sie folglich nicht
  ([rechte.md](rechte.md#nicht-freigegebene-verknüpfungen-von-aufgaben)).
- Notiztext, Notizversion und `updatedAt` bleiben. AuditLog `task.link`,
  `task.unlink`, `task.link_assign` (`entityType` `TaskPlaceLink`, Ziel nur als
  Id). Ereignis `note.updated` mit unveränderter Version.
- **Ereignis fürs Ziel** `task.linked` (`lib/tasks/events.ts`), je Ziel eins:
  beim Setzen und Lösen, wenn die Zeile verschwindet oder zurückkommt, beim
  Zuordnen und Löschen verwaister, und wenn die Notiz an einen anderen Ort
  zieht (mit dem neuen Ort). Es geht nur an Personen, die die Aufgabe **und**
  das Ziel lesen dürfen
  ([Verteilung](server-worker-ereignisse.md#echtzeitkanal-librealtimehubts-apiws)).

**Oberfläche** (`components/tasks/place-links.tsx`, `place-link-form.tsx`):
- Detailansicht, unter der Anmerkung: Zeilen mit Projektkachel und Name als
  Link, „Entfernen“ je Zeile, nicht freigegebene als graue Zeile „nicht
  freigegeben“; darunter die Ortswahl (`loadLinkChoices`, ohne schon
  verknüpfte, nichts vorbelegt) und „Verknüpfen“. Kein Etikett in
  Aufgabenlisten (entschieden).
- Übersicht des Projekts bzw. Topics: **„Verknüpfte Aufgaben“** mit `TaskRow`
  (abhaken nach Schreibrecht am Ort der Aufgabe). Nur Verknüpfungen mit genau
  diesem Ort, das Projekt sammelt die seiner Topics nicht ein. Offene zuerst,
  auch erledigte, Checklisten und archivierte Notizen (gesperrt), höchstens
  100. Nur lesbare Aufgaben; unlesbare fehlen ohne Hinweis. Ohne Aufgabe
  entfällt der Abschnitt. Offene Fenster laden von selbst neu: bei
  Änderungen an den Notizen der gezeigten Aufgaben und bei `task.linked` für
  diesen Ort (auch ohne Abschnitt, für die erste Verknüpfung). Nicht live:
  geänderte Rechte und das Löschen oder Archivieren ganzer Projekte und Topics,
  dafür gibt es kein Ereignis.

**Verwaist:** wie bei der Anmerkung. Verschwindet die Zeile, stehen ihre
Verknüpfungen in der gelesenen Notiz unter „Verknüpfungen ohne Aufgabe“,
zusammengefasst nach altem Wortlaut. Kommt sie mit gleichem Wortlaut zurück,
hängen sie wieder daran (`reattachPlaceLinks` in `sync.ts`). „Zuordnen“ nimmt
alle mit, auch nicht freigegebene (nur die Zeile ändert sich, nicht das
Ziel), und überspringt Doppelte; wer eine verwaiste Anmerkung zuordnet, nimmt
die Verknüpfungen desselben Wortlauts mit. „Löschen“ entfernt nur Ziele, die
man lesen darf. Verschwinden **mehrere Zeilen mit gleichem Wortlaut**, bleibt
über `formerTaskId` zusammen, was an derselben Zeile hing: Die erste
zurückkehrende bekommt den ältesten Satz, die nächste den folgenden, wie bei den
Anmerkungen. Grenze (ebenfalls wie dort): Welche der gleichen Zeilen welche war,
ist nicht erkennbar; hing nur an der zweiten etwas, bekommt es die erste. Vor
der Migration verwaiste gehen weiter zusammen an die erste. Die Notiz zeigt
gleichlautende zusammengefasst, „Zuordnen“ und „Löschen“ gelten für alle.

**Sonst:** Verschieben der Notiz nimmt sie mit. Suche, Export/GitHub-Sicherung
und öffentliche Links enthalten sie **nicht** — im Export stünden sonst Namen
von Projekten, die Empfänger nicht lesen dürfen.

**MCP:** `list_tasks` nennt `linkedPlaces` und `linkedNotShared`,
`set_task_link` setzt und löst ([mcp.md](mcp.md)).

**Tests:** `tests/db/task-place-links.db.test.ts`, `tests/db/realtime.db.test.ts`
(wer `task.linked` bekommt und wer nichts), `e2e/aufgaben-verknuepfung.spec.ts`.

## Checklisten

Wunsch einer Anwenderin (Dezember 2026): Von 296 offenen „Aufgaben“ hatten
4 ein Datum, über drei Viertel stammten aus Packlisten und einem
Forschungsstand — die echten gingen unter. Eine Notiz lässt sich deshalb
**als Checkliste führen** (`Note.checklist`, Migration
`20270101100000_note_checklist`, Standard false, Bestand unverändert).

- **Wirkung:** Die Kästchen bleiben im Index (`Task`) und in der Notiz
  abhakbar („+ Eintrag“, Archiv „Erledigt (n)“, `setTaskDone`,
  `noteTasksByLine` wie bisher). Gefiltert wird an **einer** Stelle über die
  Relation zur Notiz: `NOT_CHECKLIST` in `lib/tasks/service.ts` — in
  `listTasks`/`listTasksWithIndex` (Standard `includeChecklists: false`,
  mit `noteId` immer eingeschlossen), damit in Reiter, Übersicht
  („Offene Aufgaben“, „Heute“), Zählern der Navigation, Erinnerungen/Push
  und MCP; dazu Sammelseite (`listTaskCollection`) und Zähler der
  Abschnittsleiste (`placeCounts`). Kein Löschen von Tasks, Umschalten ist
  sofort in beide Richtungen wirksam.
- **Schalter** (`setNoteChecklist` in `lib/content/notes.ts`, Server Action
  `setNoteChecklistAction`): unter „Mehr“ → „Checkliste“ der gelesenen
  Notiz mit kurzer Erklärung und Hilfelink, nur mit `canEdit` (EDITOR, nicht
  im Archiv — `requireContentRole`). Eigenschaft, keine Inhaltsversion:
  Version und `updatedAt` bleiben (`updatedAt` ist auch Bezug der
  Zeit-Erkennung und Sortierung), AuditLog `note.checklist`, Ereignis
  `note.updated` mit unveränderter Version (Listen laden neu, der Editor
  ignoriert gleiche Versionen).
- **Etikett** „Checkliste“ (`components/tasks/checklist-badge.tsx`) neben
  dem Titel der Notiz und in der Notizliste des Orts; in der
  Notizen-Ansicht „Checkliste · n offen“ statt „n Aufgaben“.
- **Reiter „Aufgaben“ und Sammelseite:** ausgeblendet, darunter „n Einträge
  aus Checklisten ausgeblendet. Einblenden“ (`?checklisten=1`, in der
  Adresse wie die übrigen Filter; zählt nicht als einschränkender Filter).
  Die Zeile steht außerhalb des eingeklappten Filterbereichs, also auch am
  Handy sichtbar. Eingeblendete Einträge tragen „(Checkliste)“ hinter dem
  Notiztitel. Entschieden gegen einen eingeklappten Bereich „Checklisten“
  im Reiter: Gruppen nach Fälligkeit plus ein zweiter Listentyp wären
  uneinheitlich mit der Sammelseite; ein Umschalter ist dort wie hier
  derselbe.
- **Hinweis „Packliste oder Sammlung?“** (nur Sammelseite, Grundansicht
  offener Aufgaben, Checklisten ausgeblendet): Notizen mit mindestens
  `CHECKLIST_HINT_MIN` (15) offenen Kästchen **ohne Datum** (auch ohne Vorschlag), höchstens
  drei, mit Link; nur lesbare Orte. Nie automatisch umgestellt. Bewusst
  nicht in der Notiz selbst: Dort stünde er ohne Möglichkeit zum Wegklicken
  auch bei gewollt langen Aufgabenlisten dauerhaft; auf der Sammelseite
  erscheint er genau dort, wo die Flut auffällt.
- **Export/GitHub-Sicherung:** YAML-Kopf `checklist: true`, in `tasks.md`
  eigener Abschnitt ([export.md](export.md)). Es gibt keinen Import.

## Archivierte Notizen und Topics

Zweiter zentraler Filter neben der Checkliste: `NOT_ARCHIVED_NOTE`
(lib/tasks/service.ts) — Kästchen einzeln archivierter Notizen erscheinen
nirgends außer in der Notiz selbst (`noteId`); Abhaken, „+ Eintrag“ und
`createTask` in diese Notiz scheitern mit `ArchivedEntryError` (über
`saveNote`). Eine archivierte Sammel-Notiz „Aufgaben“ zählt nicht, dann
entsteht eine neue. Aufgaben archivierter Topics (`ACTIVE_TOPIC_WHERE`)
fehlen in allen Listen über mehrere Orte (Projekt-Reiter, Übersicht,
„Heute“, Zähler, Erinnerungen, MCP `list_tasks` ohne Topic); mit gewähltem
Topic erscheinen sie, gesperrt (`lock: "archived"`). Sammelseite: wie
archivierte Projekte, außer mit gewähltem Topic oder „Einbeziehen“.
Tests: `tests/db/teilarchiv.db.test.ts`.

## Sammelseite

`/aufgaben` (`app/(app)/aufgaben/page.tsx`, Issue #103): alle lesbaren
Aufgaben über Projekte und Topics hinweg. Hauptpunkt „Aufgaben“ der
Navigation (nach „Heute“, Standard an; am Handy in der unteren Leiste und in
der Schublade), Seite im Schnellwechsler über `availableNavItems`.

- **„+ Aufgabe“** (nur mit Schreibrecht irgendwo): eingeklappt, Text und
  Ort (`PlacePicker`, nur beschreibbare Orte); vorbelegt mit dem gefilterten
  Projekt bzw. Topic, sonst dem zuletzt benutzten Ort, sonst dem ersten.
- **Filter am Handy** (`FilterPanel` in `components/tasks/filter-select.tsx`):
  hinter dem Knopf „Filter“ neben „+ Aufgabe“ eingeklappt, die Zahl
  aktiver Filter (`activeFilterCount`: Projekt, Topic, Status, Meine,
  Fälligkeit — nicht Gruppierung) steht am Knopf; `aria-expanded`. Der
  Zustand bleibt beim Filtern (gleiche Seite). Ab 640 px immer offen, ohne
  Knopf.

- **Filter in der Adresse** (`lib/tasks/collection-filter.ts`, rein):
  `projekt`, `topic` (nur mit Projekt), `status=offen|erledigt|alle`,
  `wer=meine`, `faellig=ueberfaellig|heute|woche|ohne`, `gruppe=projekt`,
  `alle-projekte=1`, `vorschlaege=1`, `seite`. Tolerant gelesen (Kaputtes → Standard),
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
  Projektname. Seiten zu 100, zu hohe Seite → letzte
  ([Listen blättern](oberflaeche.md#listen-blättern)). „Nächste 7 Tage“ = heute bis heute + 7 (wie die Gruppen).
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
  Listenmuster (`TaskRow`), Ort „Projekt › Topic · Notiz“,
  Kalender-Knöpfe wie in den übrigen Listen, Live-Aktualisierung über
  `TASK_EVENTS`. Leerzustand erklärt Aufgaben bzw. bietet „Filter
  zurücksetzen“.
