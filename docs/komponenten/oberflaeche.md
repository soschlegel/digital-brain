# Oberfläche: Seitenleiste, Design-Tokens, Zeilenmuster, Projektfarben

**Zweck:** Ein gemeinsames Grundgerüst für alle angemeldeten Seiten —
Seitenleiste mit Projektbaum statt Kopfzeile, ein Farbsystem für helles und
dunkles Design, ein einheitliches Zeilenmuster für Listen und eine Farbe je
Projekt, an der man Orte wiedererkennt. Vorlage war ein vom Eigentümer
abgenommener Entwurf (Paket A der neuen Oberfläche; Paket B baut Notizen
und Projektseite um, Paket C Einstellungen, Schnellwechsler und Symbole).

## App-Rahmen

`app/(app)/layout.tsx` lädt einmal je Seitenaufruf die Daten der Leiste
(`loadSidebar`, `navTaskCounts`) und rendert:

| Breite | Oben | Links | Unten |
|---|---|---|---|
| ab `sm` (640 px) | — | **Seitenleiste** `components/shell/sidebar.tsx` | — |
| darunter | **Leiste** `components/shell/mobile-bar.tsx` (Schublade, Logo, Suche) | — | `BottomNav` ([mobil-pwa.md](mobil-pwa.md)) |

Davor eine Sprungmarke **„Zum Inhalt“** (`#inhalt`, erstes fokussierbares
Element, nur bei Fokus sichtbar); `<main id="inhalt" tabIndex={-1}>`.

## Seitenleiste

- **Aufbau:** Logo, „Suchen oder springen …“ (Link auf `/suche`, dort steht
  das Feld im Fokus; `/` und Strg/⌘+K außerhalb von Eingabefeldern tun
  dasselbe — hier hängt der Schnellwechsler aus Paket C ein), Hauptpunkte
  (`nav` „Hauptnavigation“: Übersicht, Heute, Notizen, Projekte, Transfer), Projektbaum
  (`nav` „Projekte“), unten das Konto-Menü (`AccountMenu` mit
  `placement="up"`: Einstellungen, Hilfe, App installieren, für Admins
  Verwaltung und Benutzerverwaltung, Abmelden).
- **Heute:** springt nach `/#heute`. Graue Zahl = heute fällige plus
  überfällige Aufgaben (wie „Heute“ auf der Übersicht, auch stumme Orte),
  rote Zahl (`nav-badge`) = überfällige ohne stumme Orte (wie bisher, auch
  fürs App-Symbol). Beides aus `navTaskCounts` (`lib/reminders/today.ts`)
  mit **einer** Aufgabenabfrage.
- **Posteingang** (nach „Heute“) nur, wenn eingeschaltet und verbunden
  ([posteingang.md](posteingang.md)); Zahl der noch nicht übernommenen Mails
  nur aus dem Zwischenspeicher (`cachedPendingMail`, kein IMAP beim
  Seitenaufruf). Am Handy steht er unter „Mehr“. **Notizen** führt zur
  Notizen-Ansicht in drei Spalten (`/notizen`,
  [notizen.md](notizen.md#notizen-ansicht)), am Handy steht der Punkt in
  der unteren Leiste statt „Projekte“ (Projekte über die Schublade).
  „Projekte“ führt zur Projektliste.
- **Projektbaum** (`components/shell/project-tree.tsx`, auch in der
  Schublade): Projekte mit Farbkachel und Schloss bei „privat“, Knopf mit
  `aria-expanded`/`aria-controls` klappt die sichtbaren Topics auf; das
  aktuelle Projekt startet aufgeklappt. `aria-current="page"` trägt genau
  der aktuelle Ort (Projekt bzw. Topic, aus der Adresse
  `/projekte/<slug>[/topics/<topic>]`, `components/shell/places.ts`).
  Gruppe **Angeheftet** über den Projekten, wenn es angeheftete gibt;
  **+ Projekt** → `/projekte?neu=1` (Formular offen).
- **Anheften:** Nadel am Eintrag (Desktop beim Überfahren/Fokus, Handy
  immer) und „Anheften“ im Projektkopf (`components/shell/pin-button.tsx`).
  Server Action `setPinAction` → `setProjectPin` (nur sichtbare Projekte,
  rein persönlich, kein Audit), danach `revalidatePath("/", "layout")`.
- **Einklappen:** Knopf neben dem Logo (`aria-expanded`, `aria-controls`).
  Schmal (4,25 rem) nur Symbole mit `title` und unsichtbarem Namen,
  Projekte als Farbkachel mit Anfangsbuchstaben. Der Zustand steht im
  Cookie `db_leiste_<userId>` (`schmal`/`breit`, ein Jahr, `SameSite=Lax`,
  nicht `HttpOnly`, weil der Browser es setzt; `lib/navigation/cookie.ts`).
  Das Layout liest es beim Rendern — die Leiste steht schon im ersten HTML
  richtig, kein Springen und keine Hydration-Abweichung. Je Person und
  Browser, ohne Datenbankfeld.
- **Aktualität:** Das App-Layout rendert beim Navigieren nicht neu. Aktionen,
  die den Baum ändern (Projekt/Topic anlegen, umbenennen, löschen,
  Mitglieder, Privat), rufen `revalidatePath("/", "layout")`.

## „Neues seit deinem letzten Besuch“

- **Besuch:** `PlaceVisit` (Person, Projekt, Topic oder `null` = Projekt
  selbst, `visitedAt`). Eindeutig je Person und Ort über zwei Teilindizes
  (`… WHERE "topicId" IS NULL` bzw. `IS NOT NULL`, wie bei `ApiKeyScope`);
  `recordVisit` schreibt per `INSERT … ON CONFLICT` und überschreibt nie
  einen jüngeren Zeitpunkt. Gespeichert wird **im Browser** ausgelöst
  (`components/shell/visit-tracker.tsx` → `POST /api/besuch`, JSON mit
  Herkunftsprüfung wie die übrigen schreibenden Route-Handler, Antwort 204),
  sobald die Adresse einen Ort zeigt — auch beim Wechsel der Reiter. Ein
  Route-Handler statt einer Server Action, weil Next.js die Actions eines
  Tabs nacheinander abarbeitet und die Meldung sonst Aktionen der Person
  aufhielte. Nicht beim Rendern: Next.js lädt verlinkte Seiten im
  Voraus, ein Rendern wäre noch kein Besuch.
- **Neu** ist ein Ort, wenn das AuditLog dort nach dem Besuch eine
  Inhaltsänderung (`CONTENT_ACTIONS` in `lib/navigation/service.ts`:
  anlegen, speichern, wiederherstellen, umbenennen, verschieben, löschen
  von Notizen, Dateien, Grafiken, Links; Repo anlegen, importieren,
  pushen, verschieben, löschen) durch **eine andere Person** hat (eigene
  Änderungen, auch per eigenem API-Key, und solche des Systems zählen
  nicht). Ohne gespeicherten Besuch und überhaupt gilt nur, was jünger als
  `NEW_WINDOW_DAYS` (14) Tage ist.
- **Kosten:** eine SQL-Abfrage für die ganze Leiste (`newPlaceKeys`):
  AuditLog (Index `projectId, createdAt`, Fenster 14 Tage) links verbunden
  mit den eigenen Besuchen, gruppiert nach Ort. Dazu eine Abfrage für die
  angehefteten Projekte; die sichtbaren Projekte (`listVisibleProjects`)
  lädt die Leiste ohnehin.
- **Rechte:** Die Abfrage filtert mit denselben Listen wie `readableWhere`
  (`scopeOfViews` in `lib/access`) direkt in SQL: Inhalte am Projekt nur
  mit Projektrolle ≥ VIEWER, Topics nur, wenn sichtbar. Für Unsichtbares
  entsteht nie ein Punkt.
- **Anzeige:** Punkt am Topic; am Projekt, wenn direkt am Projekt oder in
  einem sichtbaren Topic Neues ist. Der Punkt ist ein Bild für Sehende plus
  Text „(Neues seit deinem letzten Besuch)“ für Screenreader
  (`data-testid="new-dot"`). Orte, die in diesem Tab geöffnet wurden,
  gelten bis zu neuen Daten vom Server als gesehen (`useSeenPlaces`) — so
  verschwindet der Punkt sofort beim Öffnen.

## Projektfarben

- `Project.color` (Text, `null` = Rückfall). Gültig sind nur die Namen
  aus `PROJECT_COLORS` (`lib/projects/palette.ts`, in dieser Reihenfolge:
  gruen, blau, orange, violett, tuerkis, pink, gelb, rot, indigo,
  graublau). Die Reihenfolge ist Absicht: Benachbarte Farben liegen in Ton
  und Helligkeit weit auseinander, ähnliche Töne (Orange/Rot,
  Violett/Indigo) sind klar getrennt — der Test prüft den Farbabstand
  (CIE76 ≥ 20 für jedes Paar, ≥ 45 für Nachbarn). Eingaben prüft
  `projectColorField` (zod, `lib/projects/colors.ts`); freies CSS oder
  Hex-Werte werden abgelehnt. Unbekannte Werte aus der Datenbank fallen auf
  den Rückfall zurück.
- **Verteilt statt gehasht:** Die Migration gibt bestehenden Projekten
  reihum eine Farbe in der Reihenfolge des Anlegens
  (`row_number() OVER (ORDER BY "createdAt") % 10`). Neue Projekte bekommen
  in `createProject` die in der Instanz am seltensten genutzte Farbe, bei
  Gleichstand die frühere in der Palette (`leastUsedColor`). Nur wo keine
  Farbe gespeichert ist (Rückfall), gilt `defaultProjectColor(id)`
  (FNV-1a der Id, stabil).
- **Wählen:** „Projekt bearbeiten“ (`PlaceEditForm` mit `color`,
  `components/shell/color-field.tsx`): echte Radio-Gruppe, Name jeder Farbe
  als Label, Pfeiltasten. Nur Verwalter (wie das übrige Formular). Topics
  haben keine eigene Farbe.
- **Sichtbar:** Seitenleiste und Schublade, Projektkopf, Brotkrume des
  Topics, Projektliste, „Zuletzt geändert“, Suchtreffer. Immer neben dem
  Namen (`ProjectTile` ist `aria-hidden`) — Farbe ist nie das einzige
  Merkmal.
- **Darstellung ohne Inline-Stile:** Tailwind-Klassen `bg-pc-<name>` und
  `text-pc-<name>-fg` (Buchstabe), ausgeschrieben in
  `components/shell/project-color.tsx`. Die Werte erzeugt ein kleines
  Plugin in `tailwind.config.ts` als CSS-Variablen je Farbschema aus der
  Palette; der hellere Ton gilt im dunklen Design. `palette.ts` hat keine
  Importe, weil die Tailwind-Konfiguration sie liest.

## Design-Tokens

CSS-Variablen in `app/globals.css`, benannt in `tailwind.config.ts`.
Flächenstufen von hinten nach vorn: `bg` (Seite) → `sidebar` (Leisten) →
`surface` (Karten, Zeilenlisten) → `surface-2` (Kacheln, Hover, Auswahl);
dazu `line`, `ink`, `muted`, `accent-50…700`, `danger`. Dunkel nach dem
Entwurf (Seite #131418, Leiste #1a1c22, Fläche #1f2128), hell im selben
System. Umschalten wie bisher nur über das System (`prefers-color-scheme`).

- **Kontrast:** `ink`, `muted`, `accent-700` (Links) und `danger` erreichen
  auf `bg`, `sidebar`, `surface`, `surface-2` und `accent-50` mindestens
  4,5:1, Weiß auf `accent-600` (Hauptknopf) ebenso; Projektfarben auf den
  Flächen mindestens 3:1, ihr Buchstabe 4,5:1 — geprüft in
  `tests/misc/project-colors.test.ts` (liest `globals.css`).
- **Klassen:** `.card` (Fläche, hell mit feiner Linie, dunkel ohne),
  `.btn`, `.btn-primary`, `.btn-danger`, `.input`, `.link` (jetzt
  `accent-700`), `.section-label` (Abschnittsüberschrift klein, gesperrt,
  Großbuchstaben).
- **Schrift:** System-Schriften (Inter, falls installiert). Keine
  Webfont: kein Abruf fremder Server, keine CSP-Änderung.

## Zeilenmuster

`components/ui/rows.tsx`: `RowList` (Fläche mit Trennlinien), `Row`
(Symbolkachel, Titel, graue Unterzeile, rechts Aktion/Meta; mit `href` ist
die ganze Zeile anklickbar, Links in der Unterzeile bleiben eigene Ziele
mit `subLinks`; schmal rutscht die Aktion unter den Text), `RowIcon`,
`Section` (kleine Überschrift + Inhalt). Eingesetzt in „Zuletzt
geändert“, Projektliste, Topic-Liste, „Zuletzt geändert“ und „Offene
Aufgaben“ der Projekt- und Topic-Übersicht und den Einstellungsseiten
(„Export und Sicherung“: ZIP-Export, Sicherung nach GitHub; Profil:
„Sichtbarkeit“ mit Privat, „Gefahrenbereich“ mit Löschen).

## Abschnittsleiste von Projekt und Topic

`components/shell/place-sections.tsx` (Einträge aus `lib/projects/sections.ts`,
rein): ab `xl` (1280 px) eine Leiste links neben dem Inhalt mit den Gruppen
**Inhalt** (Übersicht, Notizen, Aufgaben, Links, Dateien, Grafiken, Repos)
und **Einstellungen** (Profil, Mitglieder, KI-Auswertung — nur Verwalter;
Export und Sicherung — alle, die den Ort sehen). Darunter statt der Leiste
eine wischbare Reiterzeile: Inhalt, ganz rechts **Einstellungen** (führt zur
ersten erlaubten Einstellungsseite); auf einer Einstellungsseite folgt eine
zweite Zeile (`nav` „Einstellungen“) mit deren Unterseiten. Beide Formen
heißen „Bereiche“, sichtbar ist je Breite genau eine. `xl` statt `lg`, weil
die Seitenleiste ausgeklappt 16 rem braucht — darunter bliebe dem Inhalt zu
wenig. Zähler an Notizen (am Ort) und Aufgaben (offen, wie der Reiter) aus
`placeCounts` (`lib/content/place-counts.ts`, zwei `COUNT`); sichtbar als
Ziffer, für Screenreader als Beschreibung (`aria-describedby`), damit der
Name des Links „Notizen“ bleibt. Details: [projekte-topics.md](projekte-topics.md#seiten).

## Rechte

Ausschließlich `lib/access`: Baum aus `listVisibleProjects`, „Neues“ über
`scopeOfViews`, Besuch und Anheften nur nach `requireProjectView` (sonst
„nicht gefunden“), Farbe über `updateProject` (`requireProjectManager`).
Server Actions prüfen ihre Eingaben mit zod.

## Tests

- `tests/misc/project-colors.test.ts`: Palette, Eingabeprüfung (kein CSS),
  Standardfarbe stabil und gestreut, Kontraste der Tokens und Farben.
- `tests/db/navigation.db.test.ts`: Punkt nur für Änderungen anderer,
  weg nach Besuch, wieder da nach neuer Änderung, nie für gesperrte Topics
  oder Fremde, reine Topic-Mitglieder ohne Projekt-Punkt, Fenster ohne
  Besuch; Besuch nur an Sichtbarem, ein Datensatz je Ort, älterer Zeitpunkt
  überschreibt nicht; Anheften je Person; Farbe nur aus der Palette.
- `e2e/notizen-ansicht.spec.ts`: Notizen-Ansicht und Abschnittsleiste
  ([notizen.md](notizen.md#notizen-ansicht)).
- `e2e/oberflaeche.spec.ts`: Leiste zeigt nur Erlaubtes (zweite Person,
  fremdes Projekt, gesperrtes Topic), Aufklappen und `aria-current`,
  Einklappen bleibt nach Neuladen (schon im Server-HTML), Sprungmarke,
  Farbe wählen → Leiste und Kopf, Anheften/Lösen, Punkt nach Änderung
  durch andere Person und weg nach Besuch, Schublade am Handy (öffnen,
  Fokus darin, Escape, Tippen daneben, Navigation), „Neu“ → Schnellnotiz.
  CSP-Verstöße lassen jeden E2E-Lauf scheitern ([tests.md](tests.md)).
