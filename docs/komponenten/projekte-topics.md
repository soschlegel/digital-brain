# Projekte, Topics, Mitglieder

**Zweck:** Struktur Projekt → Topics (eine Ebene), Mitglieder mit Rollen je
Projekt und Topic, und die Verwaltung der Nutzer durch Admins ([benutzerverwaltung.md](benutzerverwaltung.md)). Alle Inhalte
(Notizen, Aufgaben, Links, Dateien, Grafiken, Repos) hängen an genau einem
Projekt und optional an einem Topic.

## Seiten

`app/(app)/…`:

| Adresse | Inhalt | Wer |
|---|---|---|
| `/` | Übersicht ([uebersicht.md](uebersicht.md)) | alle |
| `/projekte` | Liste der sichtbaren Projekte (Zeilenmuster mit Farbkachel), Formular „Neues Projekt“ hinter „+ Projekt“ (`?neu=1`: offen, Ziel von „+ Projekt“ in der Seitenleiste) | alle |
| `/projekte/<slug>` | **Übersicht** (nur Inhalt): Beschreibung, Topics (Zeilenliste), „Neues Topic“ hinter „+ Topic“ (`?neu=topic`: offen, Ziel von „+ Topic“ in der Notizen-Ansicht), „Zuletzt geändert“ und „Offene Aufgaben“ dieses Orts (`PlaceActivity`, je höchstens 6 bzw. 5; Aufgaben mit derselben Zeile wie im Reiter „Aufgaben“, abhakbar mit Schreibrecht); ist „Zuletzt geändert“ leer, steht dort „Hier ist noch nichts.“ und mit Schreibrecht (Rolle ≥ EDITOR, durch das Archiv schon gedeckelt) die Knöpfe „Neue Notiz“ (`…/notizen/neu`) und „Datei hochladen“ (`…/dateien`), `createBase`; ohne offene Aufgaben steht der Tipp „- [ ] … in einer Notiz wird zur Aufgabe“ nur mit `createBase`, sonst (Archiv, reine Leser) nur „Keine offenen Aufgaben.“; darunter „Verknüpfte Aufgaben“, wenn Aufgaben mit genau diesem Ort verknüpft sind (`LinkedTasks`, [aufgaben.md](aufgaben.md#verknüpfte-projekte)); ebenso auf der Topic-Übersicht (dort ohne „Keine Beschreibung.“) | Lesen; „+ Topic“ nur Manager |
| `/projekte/<slug>/<abschnitt>` | Inhalt: Notizen, Aufgaben, Links, Dateien, Grafiken, Repos | Lesen; Anlegen ab Editor |
| `/projekte/<slug>/profil` | Einstellungen → **Profil**: Projekt bearbeiten (Name, Kurzname, Beschreibung, Farbe, Symbol), „Sichtbarkeit“ mit Privat (nur Eigentümer), „Gefahrenbereich“ (Löschen) | nur Manager, sonst 404 |
| `/projekte/<slug>/mitglieder` | Einstellungen → **Mitglieder** | nur Manager |
| `/projekte/<slug>/ki` | Einstellungen → **KI-Auswertung** (`PlaceLlmSettings`, [llm.md](llm.md); ohne Endpunkte ein Hinweis) | nur Manager |
| `/projekte/<slug>/sicherung` | Einstellungen → **Export und Sicherung**: ZIP-Export, Sicherung nach GitHub | alle, die das Projekt sehen (GitHub ab Leserecht am Projekt) |
| `/oeffentlich-teilen/topic/<id>` | nur Topics: Einstellungen → **Öffentlich teilen** ([teilen-links.md](teilen-links.md)) | wer das Topic öffentlich teilen oder seine Links verwalten darf, nur bei eingeschalteten öffentlichen Links |
| `/projekte/<slug>/topics/<topic>[/…]` | dasselbe für das Topic (Profil ohne Farbe und Privat; „Topic löschen“ nur für Projekt-Manager) | wirksame Topic-Rolle |
| `/verwaltung` | Administration: MFA-Pflicht, Betreiber, Adresse des KI-Connectors, Google Kalender | nur Admin |
| `/verwaltung/benutzer`, `/verwaltung/benutzer/<id>` | Benutzerverwaltung: einladen, Rolle, sperren, MFA zurücksetzen; Rechte je Nutzer in allen Projekten und Topics ([benutzerverwaltung.md](benutzerverwaltung.md)) | nur Admin |
| `/verwaltung/private-projekte` | Private Projekte ohne Einblick: Name, Eigentümer, Anlagedatum, Löschen nach Namensbestätigung | nur Admin |

**Kopf von Projekt und Topic:** Farbkachel des Projekts (am Topic als
Punkt in der Brotkrume), Name, ggf. „Privat“, am Projekt „Anheften“
([oberflaeche.md](oberflaeche.md)), daneben das Etikett
„Deine Rolle: …“ (`components/role-tag.tsx`, Bezeichnungen aus
`MEMBER_ROLE_LABEL`; Projektrolle `NONE` = „nur einzelne Topics“). Für
Verwalter eines **archivierten** Projekts (wirksame Rolle auf Lesen gedeckelt,
Regel 7) steht „Verwalten (archiviert)“ (`archivedManager`; Projektkopf,
Topic-Kopf, Projektliste) — nur Anzeige, damit klar ist, dass Wiederherstellen
und Löschen erlaubt sind. Auf den
Topic-Zeilen steht es nur, wenn die Topic-Rolle von der Projektrolle
abweicht. Die Zeilen unter `/projekte` tragen
die kompakte Form (`compact`: „Rolle: Verwalten“, `NONE` = „einzelne
Topics“). **Am Handy auf Detailseiten** (Notiz, Link, Datei, Grafik:
Element mit `data-compact-head` unter dem Layout, Gruppe `group/place`)
blenden Projekt- und Topic-Kopf das Rollen-Etikett und am Projekt
Anheften/Ausblenden aus (`COMPACT_HIDE`, reines CSS über `:has`, kein
Flackern); die Rolle steht dort unter „Mehr“ (`ContentCtx.archivedManager`
für das Etikett). **Anlege-Formulare** (Projekt, Topic, Aufgabe, Link, Grafik,
Repo) stehen eingeklappt hinter „+ …“ (`components/create-disclosure.tsx`,
`<details>`, geht ohne JavaScript); ohne vorhandene Einträge offen. Nach
einer Fehlermeldung bleibt es offen — der Anfangszustand gilt nur beim
ersten Rendern, danach fasst React `open` nicht an. Ohne JavaScript lädt
die Seite nach dem Absenden neu und das Formular ist wieder zu (die
Meldung steht darin). In den Reitern sitzt der
Knopf im gemeinsamen Kopf ([oberflaeche.md](oberflaeche.md#kopf-eines-reiters)).

Am Handy stehen Anheften und Ausblenden hinter „…“ (`ProjectHeadActions`,
`project-head-more`), das Rollen-Etikett in der Zeile des Rücksprungs. Im
Notiz-Editor (`data-editor-head`, `EDITOR_HIDE`) fallen dort auch Rücksprung
und Reiterzeile weg.

**Inhalte in Topics:** Notizen, Links, Dateien, Grafiken und Repos zeigen am
Projekt nur, was direkt dort hängt („Noch keine … direkt am Projekt.“). Darunter
nennt `TopicContentsHint` (`components/content/topic-contents.tsx`,
`topic-contents`), was in Topics liegt: „6 Notizen in Topics: Garten (5) …“ mit
Links zu deren Reitern (höchstens 8, Rest → `#topics`). Zählung:
`countInTopics(view, kind)` (`lib/content/topic-counts.ts`) — eine Abfrage
(`GROUP BY topicId`) mit `readableWhereOfViews` aus der schon geladenen Sicht;
nicht lesbare und archivierte Topics sowie archivierte Einträge fehlen. Nicht
im Archiv, im Eingang „Neu“, bei gesetztem Filter und in Ordnern.
**Zähler der Leiste** (`placeCounts`) bleiben bewusst, wie sie sind, und passen
zu ihrem Reiter: „Notizen“ am Projekt = direkt am Projekt, „Aufgaben“ = alle
lesbaren Topics mit; Links, Dateien, Grafiken und Repos haben keinen.

Die **Abschnittsleiste** (links ab `xl`, darunter wischbare Reiterzeile,
[oberflaeche.md](oberflaeche.md#abschnittsleiste-von-projekt-und-topic))
steht in den Layouts `app/(app)/projekte/[projectSlug]/(projekt)/layout.tsx`
und `…/topics/[topicSlug]/layout.tsx`; welche Einträge erscheinen,
entscheidet `placeSections` aus den Rechten der Sicht (`canManage`,
Leserecht am Ort). Wer nur Topic-Rechte hat, sieht am Projekt nur die
Übersicht mit seinen Topics und „Export und Sicherung“.

**Alte Adressen:** Die Reiter-Adressen sind unverändert. Die Formulare der
früheren Übersicht hatten keine eigene Adresse; wer `/projekte/<slug>`
aufruft, landet auf der Übersicht und findet sie links unter
„Einstellungen“. Speichern im Profil führt zurück aufs Profil (bei neuem
Kurznamen unter der neuen Adresse), Löschen wie bisher auf die Liste bzw.
das Projekt. Seiten laden über
`loadProjectContent(slug)` bzw. `loadTopicContent(slug, topicSlug)`
(`app/(app)/projekte/[projectSlug]/load.ts`), die die Sichtbarkeit über
`lib/access` prüfen.

## Verhalten

- **Anlegen:** Jeder angemeldete Nutzer darf Projekte anlegen (nur per
  Web-Sitzung) und wird Eigentümer (`ownerId`). Topics legt der
  Projekt-Manager auf der Übersicht des Projekts an.
- **Kurzname** heißt in der Oberfläche „Kurzname in der Adresse“ mit
  Hilfetext darunter. Beim Anlegen (`ProjectFields` ohne `defaults`:
  Willkommen, „+ Projekt“, „+ Topic“) steht er eingeklappt unter
  „Erweitert“ (`<idPrefix>-advanced`), beim Bearbeiten offen.
- **Bearbeiten:** Name, Kurzname, Beschreibung (`ProjectFields`, für
  Projekt und Topic dieselben Felder, im Formular `PlaceEditForm`); am
  Projekt zusätzlich die **Farbe** (Radio-Gruppe, nur Namen der Palette,
  `updateProjectInput` mit `projectColorField`; fehlt das Feld, bleibt die
  Farbe — [oberflaeche.md](oberflaeche.md#projektfarben)) und das
  **Symbol** (Radio-Gruppe mit „Kein Symbol“, nur Schlüssel der festen
  Liste, `projectIconField`; fehlt das Feld, bleibt es —
  [oberflaeche.md](oberflaeche.md#projektsymbole)). Ein
  geänderter Projekt-Kurzname ändert alle Adressen darunter, auch die
  Clone-URL von Repos (`/git/<projekt>/<repo>.git`); ein Topic-Kurzname nur
  die Seitenadressen des Topics (er steht nicht in Clone-URLs). Verweise
  aus Notizen nutzen stabile Adressen `/verweis/<art>/<id>` und bleiben
  gültig ([verweise.md](verweise.md)).
- **Hinweis beim Ändern des Kurznamens:** Weicht das Feld vom
  gespeicherten Kurznamen ab (leer = bleibt), zeigt `PlaceEditForm` einen
  Hinweis unter den Feldern und fragt vor dem Speichern nach (Texte in
  `lib/projects/slug-change.ts`). Beim Projekt nennt er die Zahl der
  betroffenen Repos: `countReadableProjectRepos` (`lib/git/service.ts`)
  zählt nur Repos, die der Bearbeiter lesen darf (`readableWhere` aus
  `lib/access`) — verborgene Topics verraten so nichts. Ohne JavaScript
  speichert das Formular ohne Rückfrage.
- **Löschen:** kaskadiert in der Datenbank auf alle Inhalte, Mitglieder
  und Scopes von API-Keys. Dateien, Bare-Repos und Chunks auf der Platte
  räumt der Worker-Job `maintenance.cleanup` danach auf
  ([betrieb.md](betrieb.md)).
- **Inhalte verschieben:** zwischen Topics, ans Projekt und in ein anderes
  Projekt — Abschnitt [Verschieben](#verschieben).

## Verschieben

Notizen, Dateien, Links, Grafiken und Repos lassen sich an jeden Ort
verschieben, an dem die Person schreiben darf — auch in ein anderes
Projekt (dort direkt ans Projekt oder in ein Topic). Ganze Topics wandern
nicht (mögliche Folge).

- **Dienste:** die bisherigen `moveNote`, `moveFile`, `moveBookmark`,
  `moveDiagram`, `moveRepo` nehmen zusätzlich `projectId`. Gemeinsames in
  `lib/content/move.ts`: Ziel prüfen (`resolveCrossProjectTarget`), Zeile
  in der Transaktion sperren und Ort/Version erneut vergleichen
  (`lockAtPlace`, sonst Konflikt), Audit-Details (`moveDetails`), Zahl der
  Verweise einer Notiz ins alte Projekt (`countNoteReferencesInto`, nur
  Lesbares). Oberfläche und MCP (`move_item`, [mcp.md](mcp.md)) rufen
  dieselben Funktionen.
- **Recht:** `EDITOR` am Ursprung (wie Löschen) **und** am Ziel (wie
  Anlegen), API-Key also `WRITE` an beiden Orten. Ein Ziel ohne
  Schreibrecht — unbekannt, unsichtbar, nur lesbar, privat ohne
  Mitgliedschaft — meldet einheitlich „nicht gefunden“
  (`requireMoveTarget` in `lib/access`). Innerhalb des Projekts bleibt das
  bisherige Verhalten (Ziel nur lesbar → 403).
- **Atomar:** Inhalt (Projekt, Topic), Suchindex-Abschnitte
  (`moveIndex`), AuditLog und Ereignisse für alten und neuen Ort in EINER
  Transaktion; bei Notizen dort auch der Aufgaben-Abgleich (Zuständige nach
  den Mitgliedern des neuen Orts). Danach stellt der Dienst die
  Neuindizierung ein.
- **Wandert ohne eigenen Schritt mit** (hängt nur an der Id):
  Versionen (`NoteVersion`, `FileVersion`, `DiagramVersion`), Aufgaben
  (`Task`, `NoteTaskState`), Verweise (`NoteReference`), Termin-Merker
  (`CalendarEntry`), KI-Kurzfassungen (`SourceSummary`), Indexstatus,
  gesendete Erinnerungen (`ReminderSent`), Abruf-Daten eines Links (in
  der Zeile), Dateiinhalte (Ablage nach SHA-256, kein Ort im Pfad),
  Bare-Repo (`DATA_DIR/repos/<repo-id>.git`), Quelle/Token und Abruf-Zeitplan
  eines Spiegels (Job je Repo-Id). Die einzige Tabelle mit eigenem Ort je
  Inhalt ist `Chunk` — sie zieht `moveIndex` nach.
- **Bleibt am Ort, nicht am Inhalt:** Sicherung nach GitHub, KI-Zuweisung,
  Zielkalender, stumme Orte der Erinnerungen. Der Inhalt erscheint beim
  nächsten Lauf in der Sicherung des neuen Orts und fehlt in der des
  alten; Kurzfassungen erzeugt künftig der Endpunkt des neuen Orts.
- **Kollisionen:** Datei mit gleichem Namen im Zielordner bzw. Repo mit
  gleichem Kurznamen im Zielprojekt → Konflikt mit Meldung, nichts wird
  umbenannt. Dieselbe Link-Adresse am Ziel ist erlaubt (beim Anlegen auch
  nur ein Hinweis).
- **Verweise:** Ids bleiben, `/verweis/<art>/<id>` führt an den neuen Ort;
  wer das Ziel nicht lesen darf, bekommt wie sonst 404. Was eine Notiz
  verweist oder einbettet, bleibt, wo es ist. Ausnahme: eigene Anhänge
  einer Notiz wandern mit, einzeln wie gesammelt, in der Oberfläche wie
  über MCP („Anhänge“ unten).
- **Repos:** Beim Projektwechsel ändert sich die Clone-Adresse
  (`/git/<zielprojekt>/<kurzname>.git`); die Rückfrage nennt die neue,
  die Einstellungen danach ebenfalls (`?verschoben=projekt`).
- **Oberfläche** (`components/content/move-form.tsx`, Texte
  `lib/content/move-text.ts`): Ortswahl `PlacePicker`
  ([oberflaeche.md](oberflaeche.md#ortswahl)) mit Suche, „Zuletzt benutzt“
  und Baum; aktuelles Projekt zuerst, der aktuelle Ort fehlt (bei Dateien
  bleibt er wählbar, um nur den Ordner zu ändern), Daten aus
  `movePickerProjects`. Ohne JavaScript das bisherige native `<select>` mit
  `<optgroup>` je Projekt („Projekt (ohne Topic)“, „Topic: …“, „B ›
  Topic“) — gleicher Feldname `target`, gleiche Werte. Orte aus
  `listWritablePlaces` (`lib/access`; archivierte Projekte nie). Wechselt das Projekt, fragt das Formular vorher, wer den
  Inhalt danach sieht, nennt bei Notizen die Verweise auf Inhalte des alten
  Projekts und bei Repos die neue Clone-Adresse. Danach landet man auf dem
  Inhalt am neuen Ort (Grafiken jetzt ebenfalls auf der Detailseite).
- **Tests:** `tests/db/move-cross.db.test.ts`,
  `tests/content/move-text.test.ts`, `e2e/verschieben.spec.ts`.

### Mehrere auf einmal

`lib/content/move-many.ts`: Notizen, Dateien, Links und Grafiken gemischt
(höchstens 100 je Vorgang, Doppelte zählen einmal) an EINEN Ort; Repos nur
einzeln. Oberfläche: Auswahlmodus der Listen
([oberflaeche.md](oberflaeche.md#auswahlmodus)), Server Actions
`app/(app)/projekte/move-many-actions.ts`; MCP: `move_items`
([mcp.md](mcp.md)). Aus einem Eingang heraus verschoben = einsortiert: der
Gesichtet-Vermerk verfällt ([schnelleingang.md](schnelleingang.md#eingang-durchsehen)).

- **Keine zweite Rechte-Logik:** Die Prüfungen der Einzel-Dienste stecken
  in `planNoteMove`, `planFileMove`, `planBookmarkMove`, `planDiagramMove`
  (ändern nichts, `to: null` = liegt schon dort; Datei: gleicher Name im
  Zielordner wird schon hier gemeldet). `moveNote` & Co. rufen sie selbst
  vor der Transaktion; die Vorschau ruft dieselben. Das Ziel prüft vorab
  einmal `requireMoveTarget` (lib/access) — ohne Schreibrecht, unbekannt
  oder Topic eines fremden Projekts: der **ganze** Vorgang „nicht
  gefunden“, archiviert: `ArchivedProjectError`.
- **Vorschau** (`previewMoveMany`) und **echter Lauf** (`moveMany`) teilen
  `assessAll`: je Eintrag `move`/`here`/`rejected` mit Code (`NOT_FOUND`,
  `FORBIDDEN`, `ARCHIVED`, `CONFLICT`, `VALIDATION`, `ERROR`) und
  verständlichem Grund, dazu Folgen (`effects`). Titel nennt die Vorschau
  nur für Lesbares (Unsichtbares und Fehlendes sind nicht zu
  unterscheiden). Der echte Lauf ruft danach je Eintrag den Einzel-Dienst
  (der erneut prüft; jede Verschiebung für sich atomar); ein Fehlschlag
  wird zur Ablehnung dieses Eintrags, die übrigen laufen weiter.
- **Folgen** (Texte deutsch): Projektwechsel (wer es danach sieht), Wechsel
  im selben Projekt, wenn am alten oder neuen Topic eigene Topic-Rollen
  gelten (`topicsHaveOwnRoles` in `lib/access`; ohne Namen und Zahl), Ziel
  ist ein privates Projekt, das Ziel-Topic ist öffentlich geteilt (der Inhalt
  wird damit öffentlich), öffentliche Links erlöschen (Zahl), Anhänge
  wandern mit bzw. bleiben (mit Grund), Verweise einer Notiz auf Inhalte
  am alten Ort (beim Projektwechsel: altes Projekt), die nicht mitwandern
  („references-left“, nur Lesbares), Notizen am alten Ort, die auf den
  Eintrag verweisen und bleiben („used-in-left“). Was im selben Vorgang
  mitwandert, zählt nicht.
- **Anhänge:** Dateien, auf die die Notiz verweist (NoteReference) und
  die am alten Ort der Notiz im Ordner „Notizen-Anhänge“
  (`NOTE_ATTACHMENT_FOLDER`, lib/content/names.ts) liegen. Sie wandern mit
  (`takeAttachments`, Standard an), wenn keine andere, nicht
  mitwandernde Notiz auf sie verweist und `planFileMove` am Ziel nichts
  einzuwenden hat; gemeinsam genutzte (`shared`), ausgeschaltete (`off`)
  und am Ziel gleichnamige (`blocked`) bleiben mit Hinweis. Verweisen
  zwei mitwandernde Notizen auf denselben Anhang, wandert er einmal.
  Mitgenommen wird erst nach der Notiz, über `moveFile` (Ordner bleibt);
  scheitert das, bleibt der Anhang (Folge „attachment-failed“). Die
  Einbettung bleibt gültig, weil sie die Datei-Id nutzt
  (`/api/files/<id>/content`); Notiztext und Verweise ändern sich nicht.
  Das Einzel-Verschieben über „Mehr“ geht denselben Weg
  (`moveNoteWithAttachments`: gleiche Auswahl, gleiche Prüfung am Ziel, immer
  mit Anhängen). Weil das Ziel dort erst gewählt wird, nennt ein Hinweis
  unter der Ortswahl die Zahl (`ownAttachmentIds`) und die Ausnahme
  „gleicher Name am Ziel“; die Rückfrage zählt sie nicht als zurückbleibend.
  Blieb danach doch einer zurück (`failed`; `shared` nur, wenn das Formular
  sein Mitwandern angekündigt hatte), leitet `moveNoteAction` mit
  `?geblieben=<ids>` an den neuen Ort. Dort nennt `LeftAttachmentsNotice` Name
  und Grund bis „Schließen“ — bestimmt aus dem jetzigen Stand
  (`leftAttachments`, nur Lesbares), nicht aus der Adresse.
- **AuditLog:** je Eintrag die gewohnte Zeile (`note.move`, `file.move`,
  `bookmark.move`, `diagram.move`) mit `bulk: true` und gemeinsamer
  `bulkId`; mitgenommene Anhänge zusätzlich `attachmentOf: <notizId>`
  (`MoveOptions.bulk`, `bulkDetails` in lib/content/move.ts). Ebenso beim
  Einzel-Verschieben einer Notiz mit Anhängen.
- **Tests:** `tests/db/move-many.db.test.ts` (gemischte Auswahl mit
  Teilfehlern, Vorschau = Lauf, Ziel ohne Recht/archiviert, privates
  Projekt und öffentlicher Link, Anhänge, MCP mit Topic-Key),
  `tests/content/move-many-text.test.ts`, `e2e/mehrere-verschieben.spec.ts`.

## Private Projekte

`Project.isPrivate` (Standard aus). In einem privaten Projekt zählt die
Instanz-Rolle `ADMIN` nicht (Regel 1 in [rechte.md](rechte.md)): Ein Admin
ohne Eigentum oder Mitgliedschaft sieht es nirgends (Liste, Übersicht,
Suche, MCP, Git, WebSocket, Export, direkte Adresse → 404).

- **Anlegen:** Haken „Privates Projekt“ im Formular (`createProject` mit
  `isPrivate`, steht im AuditLog `project.create`).
- **Umschalten:** Zeile „Privat“ unter Einstellungen → Profil
  (`/projekte/<slug>/profil`), nur für den Eigentümer (`setProjectPrivacy`, AuditLog `project.privacy` mit `from`/`to`).
  Die Rückfrage sagt beim Einschalten, dass Admins bisher Zugriff hatten,
  beim Ausschalten, dass sie danach alles sehen.
- **Kennzeichen:** Marke „Privat“ (`components/private-badge.tsx`) in der
  Projektliste, im Projektkopf und im Topic-Kopf.
- **Admin-Sicht:** `/verwaltung/private-projekte` listet private Projekte,
  die der Admin nicht ohnehin sieht (`listHiddenPrivateProjects`), nur mit
  Name, Eigentümer und Anlagedatum — ohne Link, Beschreibung, Topics,
  Zähler oder Mitglieder.
- **Admin-Löschung:** `deletePrivateProjectAsAdmin` verlangt serverseitig
  den exakt eingetippten Namen (Leerzeichen am Rand zählen nicht, sonst
  `ValidationError`), löscht wie `deleteProject` (Kaskade +
  `requestCleanup`) und schreibt `project.delete` mit
  `privateAdminDelete: true`. Nicht private Projekte → 404 (dort gilt die
  gewöhnliche Löschung).
- **Grenze:** Schutz in der Anwendung, keine Verschlüsselung — Betreiber von
  Server, Sicherungen oder einem zugewiesenen KI-Endpunkt kommen technisch
  an die Daten ([sicherheit.md](sicherheit.md)).

## Ausblenden

Je Person (`ProjectHide`, Person + Projekt; eigene Tabelle neben
`ProjectPin`, weil sich Anheften und Ausblenden ausschließen und so alle
Abfragen auf `ProjectPin` unverändert bleiben). Dienst
`lib/navigation/hidden.ts`: `setProjectHidden` (nur sichtbare Projekte,
sonst 404; löst eine Anheftung, kein Audit), `hiddenProjectIds`,
`quietProjectIds` (ausgeblendet ∪ archiviert). Anheften blendet wieder ein
(`setProjectPin`). Rechte und Inhalte bleiben unberührt; für andere ändert
sich nichts.

- **Weg:** Seitenleiste und Schublade (außer man steht darin: dezent mit
  „Ausgeblendet“), Projektliste (eingeklappter Bereich „Ausgeblendet (N)“
  mit „Einblenden“), „Zuletzt geändert“ über alle Orte (Übersicht und
  Notizen-Ansicht, `listRecentChanges` ohne `place`), „Heute“, offene
  Aufgaben der Übersicht, Zähler der Navigation und Erinnerungen
  (`listTasks({ excludeProjectIds })`), Punkt „Neues“ (`loadSidebar`), Baum
  der Notizen-Ansicht (hinter „Ausgeblendete zeigen“, `<details>`).
- **Bleibt erreichbar:** direkte Adresse, Volltextsuche (Kennzeichen
  „ausgeblendet“, nachrangig), Schnellwechsler (gekennzeichnet,
  nachrangig), Ortswahl (hinter „Alle zeigen“).
- **Bedienung:** „Ausblenden“ im Projektkopf (`HideButton`), Auge am
  Eintrag der Seitenleiste (`HideToggle`, nicht in der Handy-Schublade —
  dort lag es direkt neben dem Pfeil zum Aufklappen). Nach dem Ausblenden
  meldet `toggleProjectHidden` „‚Name‘ ausgeblendet · Rückgängig“
  ([oberflaeche.md](oberflaeche.md#meldungen)); „Einblenden“ in der
  Projektliste und unter Einstellungen → Navigation („Ausgeblendete
  Projekte“, `listHiddenProjects`, Formular ohne JavaScript).

## Archivieren

`Project.archivedAt`/`archivedById` (Migration
`20261221100000_archiv_ausblenden`). Für **alle** schreibgeschützt nach
Regel 7 in [rechte.md](rechte.md#archivierte-projekte-regel-7); dort die
Tabelle aller Schreibwege.

- **Dienst** `lib/projects/archive.ts`: `setProjectArchived` (Recht
  `requireProjectArchiver`: Verwalter über Web, privat nur Eigentümer;
  AuditLog `project.archive` bzw. `project.restore`; gleicher Zustand =
  nichts), `isProjectArchived`, `archiveInfo` (wann, von wem — für den
  Hinweis). Action `setProjectArchivedAction`, Rückfrage mit Erklärung.
- **Oberfläche:** Etikett „Archiviert“ (`components/archived-badge.tsx`)
  im Projekt- und Topic-Kopf, Projektliste, Seitenleiste (nur wenn man
  darin steht oder es angeheftet hat), Notizen-Baum, Suchtreffer,
  Schnellwechsler. Hinweis über dem Inhalt (`ArchivedNotice`) mit Weg zum
  Wiederherstellen. Anlege-/Bearbeiten-Knöpfe fehlen (sie hängen an der
  wirksamen Rolle bzw. `canChange`), Profil, KI-Auswertung und Mitglieder
  zeigen statt der Formulare einen Hinweis (`ArchivedFormNotice`,
  `MembersPanel readOnly`). Profil: Zeile „Archivieren“ bzw. „Archiviert“
  mit „Wiederherstellen“ (Anker `#archiv`). Projektliste: eingeklappter
  Bereich „Archiv (N)“.
- **Hintergrundarbeit ruht** (Prüfung beim Start jedes Jobs, eingereihte
  enden sauber): Erinnerungen und „Heute“ (`quietProjectIds`), Spiegel
  (`runMirrorSync` überspringt, `scheduleNextMirrorSync` und
  `ensureMirrorSchedules` planen nicht; nach dem Wiederherstellen plant
  `git.mirror.ensure` wieder ein), Sicherung nach GitHub (`runGithubBackup`
  → `skipped`, kein Fehler am Ziel), KI-Kurzfassungen (`runSummaryJob` →
  `archived`, `requestSummaryAfterIndex` und Nachzieh-Lauf lassen es aus),
  Link-Abruf (`runBookmarkFetch` → `skipped`, Nachzieh-Lauf ohne), neue
  Terminvorschläge (`noteDateSuggestions` zeigt nur schon Eingetragenes).
  Suchindex bleibt; Echtzeit-Ereignisse unverändert.
  Wiederherstellen (Projekt wie Topic) stellt `insight.backfill` für den Ort
  ein: Änderten sich inzwischen die Regeln der Erstauswertung oder fehlt
  Scans die Texterkennung, holt der Worker das dort nach ([erstauswertung.md](erstauswertung.md#ablauf)).

### Topics, Notizen und Links einzeln

Migration `20270107100000_teilarchiv` (`archivedAt`/`archivedById` an Topic,
Note, Bookmark; keine Indizes — Listen filtern über `projectId, topicId`,
`archivedAt` ist Restfilter). Rechte: Regel 7a/7b in
[rechte.md](rechte.md#archivierte-topics-notizen-und-links-regel-7a7b).

- **Dienste:** `setTopicArchived` (lib/projects/archive.ts, AuditLog
  `topic.archive`/`topic.restore`), `isPlaceArchived`, `isScopeArchived`,
  `archivedTopicIds`, `topicArchiveInfo`, SQL-Bausteine `activeSourceSql`/
  `activeTopicSql` für Nachzieh-Läufe. Einträge: `setEntryArchived` und
  `archiveMany` (lib/content/archive.ts; AuditLog `note.archive`/
  `note.restore`, `bookmark.archive`/`bookmark.restore`, Sammelaktion mit
  `bulk`/`bulkId`; `updatedAt` bleibt; Ereignis `note.updated` bzw.
  `bookmark.updated`). Filter: lib/content/archive-filter.ts
  (`entryArchivedWhere`, `ACTIVE_TOPIC_WHERE`). Kein Neu-Einbetten.
- **Oberfläche Topic:** Profil → Karte „Archiv“ (dieselbe Karte wie beim
  Projekt, `ArchiveSection kind`), Kopf mit Etikett, Hinweis
  `ArchivedTopicNotice` (Projekt-Hinweis hat Vorrang), Profil/KI/Mitglieder
  mit `ArchivedFormNotice place="topic"`. Projektübersicht: archivierte
  Topics eingeklappt unter „Archivierte Topics (n)“; Seitenleiste,
  Notizen-Baum: nur sichtbar, wenn man darin steht; Projektliste zählt sie
  nicht mit; Schnellwechsler: gekennzeichnet und hinten; Suchfilter:
  „(archiviert)“.
- **Oberfläche Eintrag:** „Mehr“ → „Archiv“ (`ArchiveMenuSection`),
  Hinweis mit „Wiederherstellen“ (`ArchivedEntryNotice`), Etikett am Titel,
  alle Schreibknöpfe weg (`canEdit` ist für archivierte Einträge `false`).
  Listen (Notizen, Links): Archiviertes fehlt, darunter „Archiv (n)“
  (`?archiv=1`, nur Archiviertes, Sammelaktion „Wiederherstellen“); im
  Auswahlmodus „Archivieren“. Notizen-Ansicht: „Archiv (n)“ unter der Liste
  eines Orts verweist auf diese Liste.
- **Wo Archiviertes fehlt bzw. hinten steht:** Aufgaben (zentral in
  `taskWhere` und der Sammelseite: `NOT_ARCHIVED_NOTE`, archivierte Topics
  außer bei gewähltem Topic), Zähler (`placeCounts`), „Heute“,
  Erinnerungen, „Zuletzt geändert“ (archivierte Topics nur auf ihrer eigenen
  Seite), Eingang (`inboxItemWhere`, `stateRows`), Notizen-Baum-Zähler;
  Suche, Ähnliches, Stichwort-Seite, Schnellwechsler: gekennzeichnet und
  hinten. Wiedervorlage: bleibt in der Liste mit `archived`, keine Mitteilung.
- **Hintergrundarbeit ruht** für archivierte Topics wie fürs Projekt
  (Spiegel, Push-Ziel, Sicherung am Topic, OCR, Bild-KI, Transkription,
  Erstauswertung) und für archivierte Einträge zusätzlich KI-Kurzfassung,
  Vorschläge und Link-Abruf (Einzeljobs und Nachzieh-Läufe). „Neu
  indexieren“ von Hand ist für beide gesperrt (`reindexSource`).
- **Schnelleingang** in einem archivierten Topic: „nicht verfügbar“ (lib/capture).
- Tests: `tests/access/teilarchiv.test.ts`, `tests/db/teilarchiv.db.test.ts`, `e2e/teilarchiv.spec.ts`.

## Regeln

- Kurznamen (`lib/slug.ts`): a–z, 0–9, Bindestrich; Projekt instanzweit,
  Topic je Projekt eindeutig; leer = aus dem Namen (Umlaute
  ausgeschrieben, bei Kollision `-2`, `-3`, …). Vergeben → „Dieser
  Kurzname ist schon vergeben.“
- Projekt-Rollen `VIEWER`/`EDITOR`/`MANAGER`; Topic-Rollen zusätzlich
  `NONE` (Topic für diese Person ausblenden). Oberfläche: „Lesen“,
  „Bearbeiten“, „Verwalten“, „Kein Zugriff“.
- Der Eigentümer kann nicht als Mitglied eingetragen werden; er hat immer
  `MANAGER`.
- Eine Projekt-Rolle gilt für alle Topics, auch für später angelegte:
  `createTopic` legt bewusst keine Topic-Rollen an, sonst bräche die
  Vererbung (Regel 2 in [rechte.md](rechte.md)). Abweichungen entstehen nur
  durch ausdrücklich gesetzte Topic-Rollen.
- Auf den Mitglieder-Seiten sind die E-Mail-Adressen für Admins Links zur
  Detailseite in der Benutzerverwaltung.
- Nutzerverwaltung: Sperren beendet alle Sitzungen; der letzte aktive
  Admin kann weder herabgestuft noch gesperrt werden; sich selbst sperrt
  man nicht.

## Mitglied hinzufügen

Projekt- und Topic-Manager geben die E-Mail-Adresse ein
(`addProjectMemberByEmail` / `addTopicMemberByEmail`): exakte
Übereinstimmung (ohne Groß-/Kleinschreibung) mit einem eingeladenen oder
aktiven, nicht gesperrten Nutzer. Zuerst wird das Verwaltungsrecht geprüft,
dann gesucht. „Gibt es nicht“ und „gesperrt“ ergeben dieselbe Meldung. Dass
eine Adresse eingeladen ist, lässt sich nicht verbergen, ohne die Bedienung
zu verschlechtern: Ein Treffer erscheint sofort in der Mitgliederliste, und
eine Meldung „falls vorhanden, hinzugefügt“ ließe Tippfehler unbemerkt. Der
Schutz liegt darin, dass es keine Liste und keine Teilsuche gibt — nur wer
die genaue Adresse kennt, erfährt etwas. Admins (verwalten die Nutzer
ohnehin) bekommen eine Auswahlliste **Nutzer** (`listMemberCandidates`, nur
Admin).

## Dienste

`lib/projects/service.ts` (Projekte, Topics, Mitglieder) und
`lib/users/service.ts` (Nutzer). Jede Funktion prüft über `lib/access`,
validiert mit `zod` und schreibt über `lib/audit.ts` ins AuditLog
(innerhalb der Transaktion). Server Actions (`actions.ts` je Bereich) lesen
nur das Formular und rufen die Dienste; Fehler kommen als Meldung zurück
(`lib/action.ts`).

| Funktion | Recht |
|---|---|
| `createProject` | angemeldet (Web) |
| `updateProject`, `deleteProject`, `deleteTopic` | Projekt-Manager |
| `createTopic` | Projekt-Manager (Web); per API-Key nur mit Schalter „Darf Topics anlegen“ und Projekt-`WRITE` (MCP `create_topic`, [rechte.md](rechte.md) Regel 5a) |
| `setProjectPrivacy` | nur Eigentümer (Web); nicht im Archiv |
| `setProjectArchived` (`lib/projects/archive.ts`) | Verwalter (Web), privat nur Eigentümer |
| `deleteProject` | auch im Archiv (`lifecycle`) |
| `listProjectMembers`, `listTopicMembers` | auch im Archiv (`view`); alle übrigen Mitglieder-/Topic-/Projektänderungen nicht |
| `deletePrivateProjectAsAdmin` | Admin (Web), nur private Projekte, Namensbestätigung |
| `updateTopic` | wirksame Topic-Rolle `MANAGER` |
| `setProjectMember`, `removeProjectMember`, `listProjectMembers`, `addProjectMemberByEmail` | Projekt-Manager |
| `setTopicMember`, `removeTopicMember`, `listTopicMembers`, `addTopicMemberByEmail` | wirksame Topic-Rolle `MANAGER` |
| `listMemberCandidates`, `inviteUser`, `listUsers`, `getUser`, `setUserRole`, `setUserBlocked` | Admin |
| `getUserAssignments`, `setUserProjectRole`, `setUserTopicRole`, `resetUserTopicOverrides` (`lib/users/assignments.ts`; schreiben über die Mitglieder-Dienste oben) | Admin |

MFA-Pflicht und Zurücksetzen: [mfa.md](mfa.md); Adresse des Connectors:
[mcp.md](mcp.md); Google Kalender: [kalender.md](kalender.md).

## Rechte

Ausschließlich `lib/access` ([rechte.md](rechte.md)). Über API-Keys ist
keine dieser Verwaltungsfunktionen erreichbar. Unsichtbare Projekte und
Topics antworten 404.

## Abhängigkeiten

`lib/access` (Rollen), `lib/audit.ts`, `lib/slug.ts`, Auth.js-Sitzungen
(Sperren löscht Sitzungen), Worker (`maintenance.cleanup` nach dem
Löschen), Echtzeit (Listen aktualisieren sich bei Änderungen).

## Tests

`tests/db/members.db.test.ts` (Hinzufügen per E-Mail, Meldung, Rechte,
Liste nur für Admins), `tests/db/access.db.test.ts`,
`tests/access/rules.test.ts`, `tests/db/private-projects.db.test.ts`,
`e2e/projects.spec.ts`, `e2e/private-projekte.spec.ts`,
`e2e/mitglieder.spec.ts`, `e2e/access.spec.ts`, `e2e/auth.spec.ts`
(Einladen/Sperren); Rechte je Nutzer: `tests/db/user-assignments.db.test.ts`,
`e2e/benutzerverwaltung.spec.ts`; Farbe und Anheften:
`tests/db/navigation.db.test.ts`, `e2e/oberflaeche.spec.ts`; Symbol:
`tests/misc/preferences.test.ts`, `tests/db/preferences.db.test.ts`,
`e2e/einstellungen.spec.ts`;
Abschnittsleiste und Einstellungsseiten: `tests/db/note-browser.db.test.ts`
(Zähler mit Rechten), `e2e/notizen-ansicht.spec.ts`; Ausblenden und
Archivieren: `tests/access/rules.test.ts` (Regel 7),
`tests/db/archive.db.test.ts`, `e2e/archiv.spec.ts`; Ortswahl:
`tests/misc/place-picker.test.ts`, `e2e/ortswahl.spec.ts`.
