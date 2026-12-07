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
| `/projekte/<slug>` | **Übersicht** (nur Inhalt): Beschreibung, Topics (Zeilenliste), „Neues Topic“ hinter „+ Topic“ (`?neu=topic`: offen, Ziel von „+ Topic“ in der Notizen-Ansicht), „Zuletzt geändert“ und „Offene Aufgaben“ dieses Orts (`PlaceActivity`, je höchstens 6 bzw. 5) | Lesen; „+ Topic“ nur Manager |
| `/projekte/<slug>/<abschnitt>` | Inhalt: Notizen, Aufgaben, Links, Dateien, Grafiken, Repos | Lesen; Anlegen ab Editor |
| `/projekte/<slug>/profil` | Einstellungen → **Profil**: Projekt bearbeiten (Name, Kurzname, Beschreibung, Farbe, Symbol), „Sichtbarkeit“ mit Privat (nur Eigentümer), „Gefahrenbereich“ (Löschen) | nur Manager, sonst 404 |
| `/projekte/<slug>/mitglieder` | Einstellungen → **Mitglieder** | nur Manager |
| `/projekte/<slug>/ki` | Einstellungen → **KI-Auswertung** (`PlaceLlmSettings`, [llm.md](llm.md); ohne Endpunkte ein Hinweis) | nur Manager |
| `/projekte/<slug>/sicherung` | Einstellungen → **Export und Sicherung**: ZIP-Export, Sicherung nach GitHub | alle, die das Projekt sehen (GitHub ab Leserecht am Projekt) |
| `/projekte/<slug>/topics/<topic>[/…]` | dasselbe für das Topic (Profil ohne Farbe und Privat; „Topic löschen“ nur für Projekt-Manager) | wirksame Topic-Rolle |
| `/verwaltung` | Administration: MFA-Pflicht, Betreiber, Adresse des KI-Connectors, Google Kalender | nur Admin |
| `/verwaltung/benutzer`, `/verwaltung/benutzer/<id>` | Benutzerverwaltung: einladen, Rolle, sperren, MFA zurücksetzen; Rechte je Nutzer in allen Projekten und Topics ([benutzerverwaltung.md](benutzerverwaltung.md)) | nur Admin |
| `/verwaltung/private-projekte` | Private Projekte ohne Einblick: Name, Eigentümer, Anlagedatum, Löschen nach Namensbestätigung | nur Admin |

**Kopf von Projekt und Topic:** Farbkachel des Projekts (am Topic als
Punkt in der Brotkrume), Name, ggf. „Privat“, am Projekt „Anheften“
([oberflaeche.md](oberflaeche.md)), daneben das Etikett
„Deine Rolle: …“ (`components/role-tag.tsx`, Bezeichnungen aus
`MEMBER_ROLE_LABEL`; Projektrolle `NONE` = „nur einzelne Topics“). Auf den
Topic-Zeilen steht es nur, wenn die Topic-Rolle von der Projektrolle
abweicht. Die Zeilen unter `/projekte` tragen
die kompakte Form (`compact`: „Rolle: Verwalten“, `NONE` = „einzelne
Topics“). **Anlege-Formulare** (Projekt, Topic, Aufgabe, Link, Grafik)
stehen eingeklappt hinter „+ …“ (`components/create-disclosure.tsx`,
`<details>`, geht ohne JavaScript); ohne vorhandene Einträge offen. Nach
einer Fehlermeldung bleibt es offen — der Anfangszustand gilt nur beim
ersten Rendern, danach fasst React `open` nicht an. Ohne JavaScript lädt
die Seite nach dem Absenden neu und das Formular ist wieder zu (die
Meldung steht darin). Repos hatten schon „Neues Repo“ als `<details>` und
bleiben so.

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
  verweist oder einbettet, bleibt, wo es ist (kein Mitverschieben).
- **Repos:** Beim Projektwechsel ändert sich die Clone-Adresse
  (`/git/<zielprojekt>/<kurzname>.git`); die Rückfrage nennt die neue,
  die Einstellungen danach ebenfalls (`?verschoben=projekt`).
- **Oberfläche** (`components/content/move-form.tsx`, Texte
  `lib/content/move-text.ts`): natives `<select>` mit `<optgroup>` je
  Projekt, aktuelles Projekt zuerst (Beschriftungen „Projekt (ohne Topic)“,
  „Topic: …“), andere Projekte mit Projektnamen in jeder Option („B ›
  Topic“, „B (ohne Topic)“); der aktuelle Ort fehlt (bei Dateien bleibt er
  wählbar, um nur den Ordner zu ändern). Orte aus `listWritablePlaces`
  (`lib/access`). Wechselt das Projekt, fragt das Formular vorher, wer den
  Inhalt danach sieht, nennt bei Notizen die Verweise auf Inhalte des alten
  Projekts und bei Repos die neue Clone-Adresse. Danach landet man auf dem
  Inhalt am neuen Ort (Grafiken jetzt ebenfalls auf der Detailseite).
- **Tests:** `tests/db/move-cross.db.test.ts`,
  `tests/content/move-text.test.ts`, `e2e/verschieben.spec.ts`.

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
| `setProjectPrivacy` | nur Eigentümer (Web) |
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
(Zähler mit Rechten), `e2e/notizen-ansicht.spec.ts`.
