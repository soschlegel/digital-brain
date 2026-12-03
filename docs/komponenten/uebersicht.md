# Übersicht (Startseite)

**Zweck:** Einstieg nach der Anmeldung (`/`): sehen, was sich zuletzt
getan hat, schnell etwas notieren, suchen, in ein Projekt springen.

**Seite** `app/(app)/page.tsx` (erster Navigationspunkt „Übersicht“; das
Logo führt ebenfalls hierher)
- **Suchfeld** (GET auf `/suche`) — nur schmal (unter `sm`), weil die
  Kopfzeile dort keins hat; breit genügt das Feld in der Kopfzeile.
- **Transfer-Hinweis:** Anzahl der eigenen, nicht abgelaufenen
  Transfer-Einträge (`getDropUsage`) mit Link — nur wenn es welche gibt.
- **Zuletzt geändert** (`components/overview/recent-list.tsx`): die
  jüngsten 15 Notizen, Links, Dateien, Grafiken und Pushes in eigene Repos über
  alle lesbaren Orte — Art als Symbol (dieselben wie bei Verweisen,
  `REFERENCE_ICON`, Repo 🗃️; `role="img"` mit Artnamen), Titel (Link; bei
  Links auf den Eintrag in der App, nie die Zieladresse), Projekt › Topic,
  Aktion („angelegt“, „gespeichert“, „hochgeladen“, „geändert“, „Push“),
  Zeitpunkt relativ (`lib/dates/relative.ts`: „vor 5 Min.“, „vor 2 Std.“,
  „gestern“, „vor 3 Tagen“, ab 7 Tagen Datum; Kalendertage in
  Europe/Berlin) in `<time dateTime>` mit genauer Zeit als `title`, wer
  (Name, sonst E-Mail; eigene Änderungen ohne Person — `whoId` gegen den
  Akteur; Notiz und Link: `updatedBy`; Datei/Grafik: Autor der neuesten
  Version; Push: AuditLog `repo.push`). Spiegel-Abrufe erscheinen nicht.
  Die relative Zeit entsteht in der Server-Komponente mit dem `now` der
  Seite — der Browser übernimmt sie unverändert, es gibt keine
  Hydration-Abweichung (sie altert bis zum nächsten Laden der Seite).
- **Schnellnotiz** (`components/overview/quick-note.tsx`): Text (Pflicht,
  Markdown, Strg+Enter speichert), Titel optional (sonst erste Textzeile
  ohne `#`, höchstens 80 Zeichen, sonst „Schnellnotiz <Datum>“), Ziel aus
  den Orten mit Schreibrecht. Das zuletzt benutzte Ziel steht im Cookie
  `db_schnellnotiz_ziel` (nur Vorauswahl; ist es nicht mehr beschreibbar,
  gilt das erste Ziel). Nach dem Anlegen bleibt das Ziel, Text und Titel
  werden geleert; die Meldung verlinkt die Notiz. Schmal steht die
  Schnellnotiz ganz oben; `/?schnellnotiz=1` (Verknüpfung der
  installierten App) setzt den Fokus ins Textfeld. Dasselbe Ziel-Cookie
  nutzt das Teilen-Ziel ([mobil-pwa.md](mobil-pwa.md)). Ist der Text genau
  eine `http(s)://`-Adresse (`singleUrlIn`, im Browser geprüft), erscheint
  zusätzlich **Als Link speichern** (`as=link`): gespeichert über
  `createQuickBookmark` in die Links des Ziels; ist die Adresse dort schon
  gespeichert, meldet das Formular es mit „Vorhandenen öffnen“
  ([links.md](links.md)).
- **Installieren-Hinweis** (`components/pwa/install-hint.tsx`): dezent,
  abschaltbar, nur wo der Browser die Installation anbietet bzw. auf iOS.
- **Heute** (`components/reminders/today-summary.tsx`, Anker `#heute`, oben
  in der Aufgaben-Kachel): Zahl heute fällig und überfällig, diese Aufgaben
  (höchstens 6, abhakbar), „Als Nächstes“ — meine und, wenn eingestellt, nicht
  zugewiesene aus Orten, an denen ich mitarbeite (`todayOverview`,
  [erinnerungen.md](erinnerungen.md)). Link zu den Einstellungen der
  Erinnerungen.
- **Offene Aufgaben** (darunter, mit „Heute“ als „Weitere offene Aufgaben“):
  die nächsten 8 offenen Aufgaben aller lesbaren Orte
  (`listOverviewTasks`, Rechtefilter `readableWhere` in der Abfrage) ohne die
  unter „Heute“ gezeigten, eigene (`@Name`) zuerst, darin fällige oben;
  Checkbox nur mit Schreibrecht, Link zur Notiz an der Zeile
  ([aufgaben.md](aufgaben.md)).
- **Zähler** am Navigationspunkt „Übersicht“: überfällige Aufgaben
  (`overdueCount`, im App-Layout).
- **Projekte:** Kacheln der sichtbaren Projekte (höchstens 8, Link „Alle
  Projekte“), je mindestens 14rem breit — so viele Spalten, wie die
  (nicht begrenzte, [mobil-pwa.md](mobil-pwa.md#seitenbreite-app-rahmen))
  Seitenbreite hergibt.
- **Aufteilung:** ab `lg` stehen „Zuletzt geändert“ und Schnellnotiz
  nebeneinander; die Schnellnotiz ist 22rem breit, ab `2xl` 28rem.
- **Leerer Zustand:** ohne sichtbares Projekt statt Liste und Schnellnotiz
  ein Formular „Erstes Projekt anlegen“.
- Die Liste aktualisiert sich bei Änderungen selbst (siehe
  [server-worker-ereignisse.md](server-worker-ereignisse.md), „Live-Aktualisierung“).

**Suchfeld in der Kopfzeile** (`components/header-search.tsx`, im
App-Layout): kleines GET-Formular auf `/suche`, schrumpft mit der Breite,
damit die Kopfzeile einzeilig bleibt; unter `sm` ausgeblendet (dort „Suche“
in der unteren Leiste und das Feld der Übersicht). `/` (nicht in
Eingabefeldern) und Strg+K bzw. ⌘+K setzen den Fokus — nur, solange das
Feld sichtbar ist. Auf `/suche` selbst ausgeblendet.

**Dienste** (`lib/overview/service.ts`)

| Funktion | Recht | Hinweis |
|---|---|---|
| `listRecentChanges(actor, { limit? = 15 (≤ 50) })` | Lesefilter | je Quellart höchstens `limit` Zeilen mit `readableWhere(actor)` **in der Abfrage**, dann zusammengeführt, neueste zuerst |
| `listNoteTargets(actor)` | — | Orte mit wirksam `EDITOR` (aus `listVisibleProjects`) |
| `createQuickNote(actor, { target, title?, content })` | EDITOR am Ziel | über `createNote` (Rechte, Audit `note.create`, Index); `target` = `projektId` bzw. `projektId:topicId` |
| `createQuickBookmark(actor, { target, url, title?, description? })` | EDITOR am Ziel | über `createBookmark` (Adressprüfung, Doppel → `DuplicateBookmarkError`); auch für das Teilen-Ziel |

Server Action: `app/(app)/overview-actions.ts` (`quickNoteAction`, setzt
das Ziel-Cookie).

**Abhängigkeiten:** Notizen, Links, Dateien, Grafiken, Repos (Quellen von
„Zuletzt geändert“), Aufgaben ([aufgaben.md](aufgaben.md)), Transfer
(`getDropUsage`), Echtzeit (Live-Aktualisierung), PWA (Installieren-Hinweis).

**Rechte:** ausschließlich `lib/access` — kein nachträgliches Filtern.
Topic-Rolle `NONE` blendet Inhalte des Topics aus, reine Topic-Mitglieder
sehen nur ihre Topics.

**Tests:** `tests/db/overview.db.test.ts` (Rechtefilter: Eigentümer,
Projekt-VIEWER mit gesperrtem Topic, nur Topic-Recht, Fremder; Schnellnotiz:
Ziele, Titel, fremdes Ziel abgelehnt), `e2e/uebersicht.spec.ts`
(Schnellnotiz, Ziel gemerkt, Symbol, relative Zeit, eigene Änderung ohne
Namen, zweiter Nutzer ohne Recht sieht nichts, leerer Zustand,
Kopfzeilen-Suche mit `/` und Strg+K, Suchfeld je Breite, Kopfzeile
einzeilig von 1280 bis 640 px, Konto-Menü per Tastatur),
`tests/dates/relative.test.ts`.
