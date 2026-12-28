# Übersicht (Startseite)

**Zweck:** Einstieg nach der Anmeldung (`/`): sehen, was sich zuletzt
getan hat, schnell etwas notieren, suchen, in ein Projekt springen.

**Seite** `app/(app)/page.tsx` (erster Punkt „Übersicht“ der Seitenleiste;
das Logo führt ebenfalls hierher). Aufbau nach dem Entwurf der neuen
Oberfläche ([oberflaeche.md](oberflaeche.md)):
- **Kopf:** Titel, Datum (Europe/Berlin, nur breit), Kontexthilfe.
- **Reihenfolge:** Kacheln → **Heute** → „Wieder da“ → „Zuletzt geändert“ →
  „Weitere offene Aufgaben“; die Schnellnotiz ab `lg` rechts daneben,
  schmaler vor „Heute“. Begründung (#137): Was drängt, stand bis dahin unter
  bis zu 15 Zeilen Nachschlagen. Am Handy sind Schnelleingabe und „Heute“
  ohne Scrollen sichtbar.
- **Kacheln** (`data-testid="overview-tiles"`): **Heute** („n fällig · m
  überfällig“ aus `todayOverview` — dieselben zwei Zahlen wie der Abschnitt
  „Heute“, nie die Summe; die ersten zwei Texte; Link `#heute`, `tile-today`) und **Transfer** (Zahl der eigenen,
  nicht abgelaufenen Einträge aus `getDropUsage`, neuester mit Gerät und
  relativer Zeit aus `latestDrop`; Link `/transfer`, `overview-drops`).
  Dazwischen **Posteingang** (`tile-inbox`), nur wenn eingeschaltet und
  verbunden: Zahl der noch nicht übernommenen Mails aus dem Zwischenspeicher
  der Liste (`cachedPendingMail`), sonst „Öffnen“ — beim Seitenaufruf wird
  nie IMAP gefragt ([posteingang.md](posteingang.md)). Schmal nur Zahl und
  Kurzwort.
- **Zuletzt geändert** (`components/overview/recent-list.tsx`, Zeilenmuster
  `Row`): die jüngsten 8 (`RECENT_SHOWN`) Notizen, Links, Dateien, Grafiken und Pushes in
  eigene Repos über alle lesbaren Orte — Art als Kachel mit
  Strichsymbol (`KindIcon`, Bilddateien mit eigenem; `role="img"` mit
  Artnamen), Titel (die ganze Zeile führt hin; bei Links auf den Eintrag in
  der App, nie die Zieladresse), Ort mit **Farbpunkt des Projekts**
  (`projectColor`) und eigenen Links auf Projekt › Topic, Aktion
  („angelegt“, „gespeichert“, „hochgeladen“, „geändert“, „Push“) und wer
  (Name, sonst E-Mail; eigene Änderungen ohne Person — `whoId` gegen den
  Akteur; Notiz und Link: `updatedBy`; Datei/Grafik: Autor der neuesten
  Version; Push: AuditLog `repo.push`, der jüngste je Repo bleibt über die Frist hinaus), rechts der Zeitpunkt relativ
  (`lib/dates/relative.ts`: „vor 5 Min.“, „vor 2 Std.“, „gestern“, „vor 3
  Tagen“, ab 7 Tagen Datum; Kalendertage in Europe/Berlin) in `<time
  dateTime>` mit genauer Zeit als `title`. Spiegel-Abrufe erscheinen nicht.
  Die relative Zeit entsteht in der Server-Komponente mit dem `now` der
  Seite — der Browser übernimmt sie unverändert, es gibt keine
  Hydration-Abweichung (sie altert bis zum nächsten Laden der Seite).
- **Schnellnotiz** (`components/overview/quick-note.tsx`): Umschalter
  **Notiz | Aufgabe** (Optionsfelder `art`, gehen ohne JavaScript mit; die
  Wahl merkt sich das Cookie `db_schnellnotiz_art`, nur Vorauswahl). Bei
  „Aufgabe“ eine Zeile (Enter speichert), kein Titel, kein „Als Link
  speichern“: `createQuickTask` (`lib/overview/service.ts`, zod) legt über
  `createTask` eine Zeile `- [ ] …` in der Sammel-Notiz „Aufgaben“ des Ziels
  an (EDITOR, nicht archiviert — geprüft über lib/access); Datum und `@Name`
  wirken wie in der Notiz, die Meldung verlinkt die Aufgabe
  ([aufgaben.md](aufgaben.md)). Bei „Notiz“: Text (Pflicht,
  Markdown, Strg+Enter speichert), Titel optional (sonst erste Textzeile
  ohne `#`, höchstens 80 Zeichen, sonst „Schnellnotiz <Datum>“), Ziel aus
  den Orten mit Schreibrecht. Das zuletzt benutzte Ziel steht im Cookie
  `db_schnellnotiz_ziel` (nur Vorauswahl; ist es nicht mehr beschreibbar,
  gilt das erste Ziel). Nach dem Anlegen bleibt das Ziel, Text und Titel
  werden geleert; die Meldung verlinkt die Notiz. Schmal (`collapsible`)
  steht sie vor der Liste als **eine Zeile**; beim Fokus (oder mit Text)
  klappen Titel, Ziel und Knöpfe auf. `/?schnellnotiz=1` (Verknüpfung der
  installierten App, Knopf „Neu“ der unteren Leiste) setzt den Fokus ins
  Textfeld und klappt auf. Dasselbe Ziel-Cookie nutzt das Teilen-Ziel
  ([mobil-pwa.md](mobil-pwa.md)). Ist der Text genau eine
  `http(s)://`-Adresse (`singleUrlIn`, im Browser und auf dem Server
  geprüft), wird er **standardmäßig ein Link**: Hauptknopf **Als Link
  speichern** (`as=link`, ebenso ohne Angabe, z. B. Strg+Enter), daneben
  **Als Notiz anlegen** (`as=notiz`). Gespeichert über `createQuickBookmark`
  in die Links des Ziels, Titel leer = automatisch
  ([links.md](links.md#titelwahl)); Rückmeldung „Als Link gespeichert:
  „…““. Ist die Adresse dort schon gespeichert, meldet das Formular es mit
  „Vorhandenen öffnen“.
  **Mit festem Eingang** ([schnelleingang.md](schnelleingang.md)): kein
  Titel, keine Ortswahl, sondern „Landet in: … · ändern“, dazu „Wofür?“
  (optional) und Knopf „Sichern“; die Rückmeldung kommt als
  Meldung unten („Gesichert in … · Öffnen · Rückgängig“). Überschrift dann
  „Schnelleingang“.
  **Diktieren** (mit und ohne Eingang, Notiz und Aufgabe, nur wo der
  Browser Spracherkennung anbietet): Knopf neben dem Textfeld, Text läuft
  live ins Feld, gesichert wird erst mit dem Knopf
  ([schnelleingang.md](schnelleingang.md#diktieren)).
  `/?schnellnotiz=1&sprache=1` hebt „Diktieren“ hervor (kein Autostart).
- **Installieren-Hinweis** (`components/pwa/install-hint.tsx`): dezent,
  abschaltbar, nur wo der Browser die Installation anbietet bzw. auf iOS.
- **Heute** (`components/reminders/today-summary.tsx`, Anker `#heute`, vor
  „Zuletzt geändert“):
  Zahl heute fällig und überfällig, diese Aufgaben (höchstens 6, abhakbar),
  „Als Nächstes“ — meine und, wenn eingestellt, nicht zugewiesene aus Orten,
  an denen ich mitarbeite (`todayOverview`, [erinnerungen.md](erinnerungen.md)).
  Sind es mehr als 6, führt „… und n weitere unter „Aufgaben““
  (`overview-today-more`) auf die Sammelseite: mit Filter „Überfällig“ bzw.
  „Heute“, wenn es nur die eine Art gibt, sonst ungefiltert (sie beginnt mit
  beiden Gruppen). Dort stehen auch Aufgaben anderer.
  Link zu den Einstellungen der Erinnerungen.
- **Wieder da** (`components/resurface/resurface-section.tsx`, Anker
  `#wieder-da`, zwischen „Heute“ und „Zuletzt geändert“, nur wenn es etwas gibt): eigene fällige
  Wiedervorlagen („Später wieder zeigen“) lesbarer Notizen, Links und Dateien aus
  `listResurfacing` (höchstens 100 geladen, 5 sichtbar, Rest hinter „n
  weitere“), je Zeile **Gesehen** und **Später**; ruhig, ohne Zähler, nicht
  in „Heute“ ([wiedervorlage.md](wiedervorlage.md)). Ein Fehler blendet den
  Abschnitt nur aus.
- **Offene Aufgaben** (`overview-tasks`, ganz unten, mit „Heute“ als „Weitere offene Aufgaben“):
  die nächsten 8 offenen Aufgaben aller lesbaren Orte
  (`listOverviewTasks`, Rechtefilter `readableWhere` in der Abfrage) ohne die
  unter „Heute“ gezeigten (als `excludeIds` vor dem Kürzen weggelassen, sonst
  bliebe die Liste bei viel Fälligem leer), eigene (`@Name`) zuerst, darin fällige oben;
  Checkbox nur mit Schreibrecht, Link zur Notiz an der Zeile
  ([aufgaben.md](aufgaben.md)). Rechts neben der Überschrift „Alle
  Aufgaben →“ (`overview-all-tasks`) zur Sammelseite `/aufgaben`
  ([aufgaben.md](aufgaben.md#sammelseite)).
- **Zähler** am Punkt „Heute“ der Seitenleiste (grau: heute fällig und
  überfällig, rot: überfällig) bzw. am Handy an „Übersicht“ unten (rot);
  im App-Layout aus `navTaskCounts` (über `navTaskCountsFor`, in der ruhigen
  Startansicht gar nicht, [unten](#ruhige-startansicht)).
- **Kosten:** „Heute“ und „Offene Aufgaben“ teilen sich einen Bestand
  offener Aufgaben (`listOpenTasksOfRender`, `lib/tasks/service.ts`: eine
  Abfrage, höchstens 1000, ohne ausgeblendete und archivierte Projekte);
  „Offene Aufgaben“ wählt unter den ersten 300, die nicht unter „Heute“ stehen. Ausgeblendete
  Projekte (`quietProjectIdsOfRender`) und Einstellungen der Erinnerungen
  lädt die Darstellung je einmal (React `cache`), die Rechte ebenso
  ([rechte.md](rechte.md#wo-geprüft-wird)). Der Zähler im Layout bleibt eine
  eigene, auf Fälliges begrenzte Abfrage, weil er auf jeder Seite läuft.
- **Projekte** stehen nicht mehr als Kacheln auf der Übersicht, sondern in
  der Seitenleiste (am Handy in der Schublade) und unter `/projekte`.
- **Suche:** kein eigenes Suchfeld mehr — „Suchen oder springen …“ in der
  Seitenleiste bzw. die Lupe oben am Handy führen zu `/suche`.
- **Aufteilung:** ab `lg` stehen links „Heute“, „Wieder da“ und „Zuletzt
  geändert“, rechts die Schnellnotiz; die Schnellnotiz ist 22rem breit, ab `2xl` 28rem.
- **Leerer Zustand:** ohne sichtbares Projekt statt Liste und Schnellnotiz
  ein Formular „Erstes Projekt anlegen“.
- Die Liste aktualisiert sich bei Änderungen selbst (siehe
  [server-worker-ereignisse.md](server-worker-ereignisse.md), „Live-Aktualisierung“).

**Suchen von überall** (`components/shell/sidebar.tsx`): `/` (nicht in
Eingabefeldern) und Strg+K bzw. ⌘+K öffnen `/suche`; dort hat das Feld
`autoFocus`, solange noch nichts gesucht wurde (auf `/suche` selbst setzen
die Tasten den Fokus ins Feld).

**Dienste** (`lib/overview/service.ts`)

| Funktion | Recht | Hinweis |
|---|---|---|
| `listRecentChanges(actor, { limit? = 15 (≤ 50) })` | Lesefilter | je Quellart höchstens `limit` Zeilen mit `readableWhere(actor)` **in der Abfrage**, dann zusammengeführt, neueste zuerst |
| `listNoteTargets(actor)` | — | Orte mit wirksam `EDITOR` (aus `listVisibleProjects`) |
| `createQuickNote(actor, { target, title?, content })` | EDITOR am Ziel | über `createNote` (Rechte, Audit `note.create`, Index); `target` = `projektId` bzw. `projektId:topicId` |
| `createQuickBookmark(actor, { target, url, title?, description? })` | EDITOR am Ziel | über `createBookmark` (Adressprüfung, Doppel → `DuplicateBookmarkError`); auch für das Teilen-Ziel |

Server Action: `app/(app)/overview-actions.ts` (`quickNoteAction`, setzt
das Ziel-Cookie; liest `wofuer`, meldet Ort und Rückgängig-Kennung;
`undoCaptureAction`, `startVoiceNoteAction` für den Schnelleingang).

**Abhängigkeiten:** Notizen, Links, Dateien, Grafiken, Repos (Quellen von
„Zuletzt geändert“), Aufgaben ([aufgaben.md](aufgaben.md)), Transfer
(`getDropUsage`, `latestDrop`), Projektfarben ([oberflaeche.md](oberflaeche.md)), Echtzeit (Live-Aktualisierung), PWA (Installieren-Hinweis).

**Rechte:** ausschließlich `lib/access` — kein nachträgliches Filtern.
Topic-Rolle `NONE` blendet Inhalte des Topics aus, reine Topic-Mitglieder
sehen nur ihre Topics.

**Tests:** `tests/db/overview.db.test.ts` (Rechtefilter: Eigentümer,
Projekt-VIEWER mit gesperrtem Topic, nur Topic-Recht, Fremder; Schnellnotiz:
Ziele, Titel, fremdes Ziel abgelehnt), `e2e/uebersicht.spec.ts`
(Schnellnotiz, Ziel gemerkt, Symbol, relative Zeit, eigene Änderung ohne
Namen, zweiter Nutzer ohne Recht sieht nichts, leerer Zustand, Suche über
die Seitenleiste mit Knopf, `/` und Strg+K, am Handy über die Lupe,
Kacheln, Konto-Menü per Tastatur),
`tests/dates/relative.test.ts`; Schnelleingabe „Aufgabe“:
`tests/db/tasks.db.test.ts`, `tests/db/archive.db.test.ts`,
`e2e/aufgabenweg.spec.ts`. Ruhige Startansicht:
`tests/db/startansicht.db.test.ts` (Einstellung, Auswahl der drei inkl.
Checklisten/zugewiesen/Reihenfolge/„Wieder da“/„Mehr ansehen“, Fundstück:
Rechte, Ausschlüsse, stabil am Tag, „Anderes zeigen“; Zähler aus),
`tests/misc/calm-overview.test.ts` (rein: Auswahl, Platz, Textanfang,
ruhige Fälligkeit), `e2e/ruhige-startansicht.spec.ts` (eigene frische
Person; Desktop und Handy ohne Überlauf).

## Ruhige Startansicht

**Zweck:** Wunsch einer Anwenderin (Handy, fühlt sich von Zählern und
langen Listen gestresst): eine ruhige Startseite mit höchstens drei
fälligen Dingen, dem Eingabefeld und einem zufälligen Fundstück — ohne rote
Zahlen und ohne Gesamtzähler.

- **Einstellung je Person:** Einstellungen → Darstellung, „Startansicht“
  (`start-view-form`): **Übersicht (alles)** (Standard — für niemanden ändert
  sich ungefragt etwas) oder **Ruhig**. Spalte `UserPreference.startView`
  (Migration `20270106100000_startansicht`, rein ergänzend, Standard
  `alles`), Werte und `showCalm` in `lib/preferences/start-view.ts`, Dienst
  `setStartView`/`getStartPrefs`/`startPrefsOfRender` in
  `lib/preferences/service.ts` (zod, nur Web-Sitzung, kein Audit). Layout,
  Startseite und „Ähnliches“ lesen die Zeile je Darstellung **einmal**.
- **Adresse:** `/` zeigt mit „Ruhig“ die ruhige Ansicht
  (`components/overview/calm-overview.tsx`), `/?ansicht=alles` immer die
  volle (Link **Ganze Übersicht** unten, Lesezeichen, Menüpunkt
  „Übersicht“, am Handy unter „Mehr“ und in der Schublade). Ein Parameter statt eigener Route: `/?schnellnotiz=1`
  (Verknüpfungen der App, „Neu“), `&sprache=1` und der Anker `#heute`
  gelten für beide Ansichten.
- **Tab-Titel** (`generateMetadata`) wie die Überschrift: „Heute“ in der
  ruhigen, „Übersicht“ in der ganzen Ansicht.
- **Aufbau:** Kopf „Heute“ mit Datum und Kontexthilfe
  (`ruhigeStartansicht`); das **Eingabefeld** ist dieselbe `QuickNote`
  (fester Eingang, Diktieren, Notiz | Aufgabe — Daten aus
  `loadQuickNoteProps`, gemeinsam mit der vollen Ansicht, Darstellung
  `QuickNoteBox`); **Heute** (Anker `#heute`, `calm-today`); **Fundstück**
  (Anker `#fundstueck`, `calm-find`); **Ganze Übersicht**
  (`calm-full-overview`). Sonst nichts: keine Kacheln, kein „Zuletzt
  geändert“, keine Aufgabenliste, kein Installieren-Hinweis. Ohne sichtbares
  Projekt nur der Einstieg „Erstes Projekt anlegen“. Breite höchstens
  `max-w-2xl`.
- **Heute — Auswahl** (`calmToday`/`pickCalmToday` in `lib/overview/calm.ts`):
  höchstens **drei** Zeilen (`CALM_MAX`). Zuerst überfällige und heute
  fällige Aufgaben mit derselben Auswahl wie „Heute“ der vollen Übersicht
  (`dueTasksToday` in `lib/reminders/today.ts`: meine und — wenn eingestellt —
  nicht zugewiesene an Orten, an denen ich mitarbeite; stumme Orte
  inklusive; ohne Checklisten, ausgeblendete und archivierte Projekte):
  **mir zugewiesene vor nicht zugewiesenen**, darin nach Fälligkeit (Datum,
  dann Uhrzeit — „Termine“ sind Aufgaben mit Uhrzeit und stehen an ihrer
  Stelle des Tages). Danach **„Wieder da“** (eigene fällige
  Wiedervorlagen). Begründung: Was mir aufgetragen ist oder schon wartet, ist
  dringlicher als eine Erinnerung an einen Gedanken; Wiedervorlagen werden
  nie „überfällig“. Je Zeile die vorhandenen Aktionen: Aufgaben
  `TaskRow` mit `calm` (Abhaken mit „Rückgängig“, ohne Kalender-Knopf),
  Wiedervorlagen `ResurfaceRow` (Gesehen, Später).
- **Ohne Alarm:** `calmDueLabel` (`lib/tasks/calm-due.ts`) schreibt „heute“,
  „heute 15:00“, „seit gestern“, „seit 12.12.“ statt rot „überfällig · …“;
  keine Zahlen. Wiedervorlagen ebenso (`calmSinceLabel` in
  `lib/resurface/when.ts`): „seit 12.12.“ statt „seit 3 Tagen“ wie auf der
  ganzen Übersicht. Gibt es mehr als drei, **ein** Textlink **Mehr ansehen**
  ohne Anzahl (`/?ansicht=alles#heute` bzw. `#wieder-da`). Gibt es nichts:
  „Heute steht nichts an.“ Nennen Aufgaben ein Datum bis heute ohne `@`, führt
  der Textlink „Erkannte Daten in Aufgaben ansehen“ (`calm-suggested`,
  `hasSuggestedToday`) zu den
  [Vorschlägen](aufgaben.md#vorschläge), auch hier ohne Zahl.
- **Fundstück** (`pickFind`): **ein** zufälliger **eigener**
  (`createdById`) Eintrag — Notiz oder Link —, den ich jetzt lesen darf
  (`readableWhere` in Zählung und Auswahl; nichts sickert durch). Nicht:
  ausgeblendete oder archivierte Projekte (`quietProjectIdsOfRender`),
  Checklisten, die Sammel-Notiz „Aufgaben“, leere Notizen (auch nur
  Leerzeichen/Markdown-Zeichen: übersprungen), alles jünger als 14 Tage
  (`FIND_MIN_AGE_DAYS`, Grenze ab Tagesbeginn). Gezeigt: Titel (zwei Zeilen),
  Ort mit Projektfarbe, Textanfang (`findExcerpt`, ohne Markdown, ~220
  Zeichen, drei Zeilen; bei Links die eigene Beschreibung, sonst die der
  Zielseite — nur als Text). **Stabil über den Tag:** Platz aus
  SHA-256(Nutzer-Id, Datum) (`findIndex`); **Anderes zeigen** (`?fund=n`,
  Link, geht ohne JavaScript) springt je Schritt 1 … n−1 Plätze weiter, zeigt
  also nie dasselbe wie eben. Archiv einzelner Topics/Notizen/Links (Paket
  „teilarchiv“) ist im Code markiert und beim Zusammenführen nachzuziehen.
- **Effizient:** kein `ORDER BY random()` über die Tabelle, sondern zwei
  `COUNT` mit derselben Bedingung (Notizen, Links) und **eine** Zeile per
  Offset in fester Reihenfolge (Primärschlüssel) — liest höchstens bis zum
  Offset, statt jede Kandidatenzeile zu sortieren.
- **Sparsam:** Die ruhige Ansicht lädt nur, was sie zeigt. Aufgaben über die
  schmale Abfrage des Zählers (`dueBefore` heute) statt des Bestands bis
  1000 offener Aufgaben; Wiedervorlagen nur, wenn die Aufgaben die drei
  Plätze nicht füllen; kein „Zuletzt geändert“, kein Transfer, kein
  Posteingang, keine Kalender-Knöpfe. Gemessen (Postgres `log_statement`,
  ein Seitenaufruf samt Layout, Testdaten mit 30 Notizen): **etwa 30
  SQL-Anweisungen** gegenüber etwa 58 für die volle Übersicht; die Seite
  selbst braucht davon rund ein Dutzend (Aufgaben 1 + Namen/Orte, zwei
  Zählungen und eine Zeile fürs Fundstück samt Ort, Wiedervorlagen 1–3).
- **Navigation in der ruhigen Einstellung** (App-Layout): keine Zähler —
  `navTaskCountsFor` fragt gar nicht erst (spart die Aufgabenabfrage auf
  **jeder** Seite), kein grauer und kein roter Zähler an „Heute“, kein
  Abzeichen an „Übersicht“ unten, keine Mail-Zahl am Posteingang (auch kein
  Blick in deren Zwischenspeicher), das **App-Abzeichen** der installierten
  App wird nicht gesetzt (ein altes löscht `AppBadge`). Der Menüpunkt
  **Heute** führt auf `/`, **Übersicht** auf `/?ansicht=alles` — zwei
  Punkte, zwei Ziele; markiert (`aria-current`) ist der, dessen Ansicht man
  sieht (`isSideItemCurrent` in `lib/preferences/nav.ts`, gilt auch in der
  Schublade am Handy). Ist „Heute“ ausgeblendet, bleibt „Übersicht“ auf `/`.
  Am Handy heißt der erste Punkt unten **Heute**, und **Übersicht**
  (`/?ansicht=alles`) steht zuerst unter „Mehr“, auch bei ausgeblendetem
  „Heute“. Auf der ganzen Übersicht sind „Mehr“ und darin dieser Punkt
  markiert (`bottomNavCurrent`). Der **Punkt „Neues seit letztem Besuch“** an Projekten bleibt:
  Er ist keine Zahl und keine Alarmfarbe, gehört zum Projektbaum (Orientierung
  statt Pensum) und ist nicht Teil des Wunsches.
