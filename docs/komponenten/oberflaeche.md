# Oberfläche: Seitenleiste, Design-Tokens, Zeilenmuster, Projektfarben

**Zweck:** Ein gemeinsames Grundgerüst für alle angemeldeten Seiten —
Seitenleiste mit Projektbaum statt Kopfzeile, ein Farbsystem für helles und
dunkles Design, ein einheitliches Zeilenmuster für Listen und eine Farbe je
Projekt, an der man Orte wiedererkennt. Vorlage war ein vom Eigentümer
abgenommener Entwurf (Paket A der neuen Oberfläche; Paket B baut Notizen
und Projektseite um, Paket C Einstellungen, Navigation nach Wahl,
Farbschema, Schnellwechsler und Symbole).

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

- **Aufbau:** Logo, „Suchen oder springen …“ (öffnet den Schnellwechsler,
  [rag-suche.md](rag-suche.md#schnellwechsler); ohne JavaScript ein Link auf
  `/suche`), Hauptpunkte (`nav` „Hauptnavigation“, je Person einstellbar,
  [unten](#navigation-selbst-bestimmen); Standard: Übersicht, Heute,
  Aufgaben, Notizen, Posteingang, Projekte, Transfer, Freigaben, Suche), Projektbaum
  (`nav` „Projekte“), unten das Konto-Menü (`AccountMenu` mit
  `placement="up"`: im Kopf Name, E-Mail und laufende Version
  ([betrieb.md](betrieb.md#image-dockerfile)), darunter Einstellungen, Hilfe, App installieren, für Admins
  Verwaltung und Benutzerverwaltung, Abmelden).
- **Heute:** springt nach `/#heute`. Graue Zahl = heute fällige plus
  überfällige Aufgaben (wie „Heute“ auf der Übersicht, auch stumme Orte),
  rote Zahl (`nav-badge`) = überfällige ohne stumme Orte (wie bisher, auch
  fürs App-Symbol). Beides aus `navTaskCounts` (`lib/reminders/today.ts`)
  mit **einer** Aufgabenabfrage. **Ruhige Startansicht** (persönlich,
  [uebersicht.md](uebersicht.md#ruhige-startansicht)): keine Zähler an
  „Heute“, „Übersicht“ (unten) und „Posteingang“, kein App-Abzeichen, keine
  Abfrage dafür; „Heute“ führt dann auf `/` (die ruhige Startseite),
  „Übersicht“ auf `/?ansicht=alles` (ist „Heute“ ausgeblendet, bleibt
  „Übersicht“ auf `/`); am Handy heißt der erste Punkt unten „Heute“,
  und „Übersicht“ (`/?ansicht=alles`) steht zuerst unter „Mehr“. Der
  Punkt „Neues seit letztem Besuch“ im Projektbaum bleibt (keine Zahl).
- **Aufgaben** (nach „Heute“): Sammelseite `/aufgaben`
  ([aufgaben.md](aufgaben.md#sammelseite)), Symbol `TasksIcon`; am Handy
  standardmäßig in der unteren Leiste (zweiter Punkt) und in der Schublade
  (`NavRows`).
- **Freigaben** (nach „Transfer“, Symbol `ShareLinkIcon`, Route
  `/freigaben`) nur, wenn öffentliche Teilen-Links in der Instanz
  eingeschaltet sind (`isPublicSharingEnabled`, `requires: "shares"`);
  ausgeschaltet unsichtbar und 404. Eigene aktive Links mit Adresse und
  QR-Code ([teilen-links.md](teilen-links.md#oberfläche)). Am Handy unter
  „Mehr“ — die untere Leiste bleibt bei drei Punkten. Früher „Einstellungen
  → Geteilte Links“; die alte Adresse leitet um.
- **Posteingang** (nach „Heute“) nur, wenn eingeschaltet und verbunden
  ([posteingang.md](posteingang.md)); Zahl der noch nicht übernommenen Mails
  nur aus dem Zwischenspeicher (`cachedPendingMail`, kein IMAP beim
  Seitenaufruf). Am Handy steht er unter „Mehr“. **Notizen** führt zur
  Notizen-Ansicht in drei Spalten (`/notizen`,
  [notizen.md](notizen.md#notizen-ansicht)), am Handy steht der Punkt in
  der unteren Leiste statt „Projekte“ (Projekte über die Schublade).
  **Suche** steht am Handy unter „Mehr“ — oben öffnet die Lupe den
  Schnellwechsler samt Volltextsuche.
  „Projekte“ führt zur Projektliste.
- **Projektbaum** (`components/shell/project-tree.tsx`, auch in der
  Schublade): Projekte mit Farbkachel (mit Symbol, falls gewählt) und
  Schloss bei „privat“, Reihenfolge nach Wahl der Person (alphabetisch oder
  zuletzt benutzt zuerst, `loadSidebar({ order })`: jüngster eigener
  `PlaceVisit` am Projekt oder einem seiner Topics), Knopf mit
  `aria-expanded`/`aria-controls` klappt die sichtbaren Topics auf; das
  aktuelle Projekt startet aufgeklappt. `aria-current="page"` trägt genau
  der aktuelle Ort (Projekt bzw. Topic, aus der Adresse
  `/projekte/<slug>[/topics/<topic>]`, `components/shell/places.ts`).
  Gruppe **Angeheftet** über den Projekten, wenn es angeheftete gibt;
  **+ Projekt** → `/projekte?neu=1` (Formular offen).
- **Anheften:** Nadel am Eintrag der Seitenleiste (beim Überfahren/Fokus)
  und „Anheften“ im Projektkopf (`components/shell/pin-button.tsx`). Nadel
  und Auge haben ohne Überfahren/Fokus keine Breite (`HOVER_ONLY` in
  `project-tree.tsx`): Nur unsichtbar hielten sie 4 rem frei, und
  Projektnamen wurden trotz Platz gekürzt („Haus & Gar…“). Beim Überfahren
  rücken sie ein, der Name kürzt sich dann. Auf Touch-Tablets ohne
  Überfahren bleiben sie verborgen; Anheften und Ausblenden gehen dort über
  den Projektkopf. Die
  Handy-Schublade zeigt weder Nadel noch Auge (`rowActions={false}`):
  Dort standen sie dauerhaft neben dem Pfeil, ein Fehltipp blendete das
  Projekt ohne Meldung aus.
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
- **Scrollen:** Die Leiste ist `sticky` und genau fensterhoch, es scrollt nur
  der Inhalt. Sind es mehr Projekte, als Platz ist, scrollt die Projektliste
  in sich (`sidebar-scroll`), ohne sichtbaren Rollbalken: Der von Windows
  nähme in der schmalen Leiste rund ein Drittel der Breite, die Kacheln
  rutschten aus der Mitte, und es käme ein waagerechter dazu. Dass es
  weitergeht, zeigt ein weicher Auslauf oben und unten; er liegt in den
  Abständen der Leiste, und Einträge mit Fokus rollen nicht darunter.
  **Der Rollbereich braucht `position: relative`:** `sr-only`-Texte sind
  absolut gesetzt; ohne diesen Bezug schneidet er sie nicht ab, sie
  verlängern die Seite, und die Leiste scrollt mit ihr weg (#171). Das gilt
  für jeden Rollbereich mit `sr-only`-Texten darin.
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
  Voraus, ein Rendern wäre noch kein Besuch. Auch ein in der
  Notizen-Ansicht gewählter Ort zählt (`/notizen?ort=…`, `VisitTracker`
  liest den Parameter; deshalb in `<Suspense>`); Leiste und Schublade
  erfahren davon über ein Fenster-Ereignis (`markPlaceSeen`), weil sie nur
  den Pfad kennen.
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

## Projektsymbole

- `Project.icon` (Text, `null` = kein Symbol). Gültig sind nur die
  Schlüssel aus `PROJECT_ICONS` (`lib/projects/icons.ts`, 24 Stück: Haus,
  Garten, Arbeit, Code, Buch, Schule, Herz, Gesundheit, Familie, Haustier,
  Küche, Werkzeug, Auto, Fahrrad, Reise, Welt, Geld, Kamera, Musik, Sport,
  Spiele, Idee, Stern, Termine). Eingaben prüft `projectIconField` (zod;
  leer oder „keins“ = kein Symbol), nie freies SVG oder eine Adresse;
  Unbekanntes aus der Datenbank gilt als „kein Symbol“ (`projectIconOf`).
- **Formen:** eigene Strich-SVGs im 24er-Raster
  (`components/shell/project-icons.tsx`), Farbe `currentColor` — auf der
  Kachel also die Textfarbe der Projektfarbe (Kontrast wie beim Buchstaben).
- **Wählen:** „Projekt bearbeiten“ (`components/shell/icon-field.tsx`):
  Radio-Gruppe „Symbol“ mit „Kein Symbol“ zuerst, Name jedes Symbols als
  Label und `title`. Nur Verwalter (`updateProject`, Audit wie die Farbe).
- **Sichtbar:** `ProjectTile` zeigt überall das gewählte Symbol, sonst den
  Anfangsbuchstaben des Projekts (deshalb ist `name` Pflicht; der Buchstabe
  kommt per CSS und steht nicht im Text der Zeile) — Seitenleiste (breit und schmal), Schublade,
  Projektkopf, Projektliste, Ortswahl, Baum der Notizen-Ansicht, Schnellwechsler. Im
  Punkt (`size="dot"`, Unterzeilen) nie: zu klein zum Erkennen.

## Einstellungen

`components/settings/settings-shell.tsx` rahmt `/einstellungen/**` und
`/verwaltung/**` (beide Layouts); die Einträge kommen aus
`lib/preferences/settings-entries.ts` (rein) über `loadSettingsEntries`:

| Gruppe | Einträge |
|---|---|
| Persönlich | Profil, Darstellung, Navigation (eingerückt), Schnelleingang ([schnelleingang.md](schnelleingang.md)), Erinnerungen, Sicherheit (Zwei-Faktor) |
| Verbindungen | API-Keys, Posteingang (nur eingeschaltet), Kalender (nur eingerichtet und eingeschaltet), App installieren (öffentliche Links stehen seit 15.12.2026 als „Freigaben“ im Hauptmenü) |
| Instanz (Admin) | nur `canAdministrate`: Administration (`/verwaltung`, nur exakt aktuell), Benutzerverwaltung, KI-Endpunkte, Private Projekte, Betreiber und Rechtliches (`/verwaltung#betreiber`, Anker, nie aktuell) |

- **Adressen bleiben:** Nichts ist umgezogen; neu sind nur `/einstellungen`
  (bisher Weiterleitung auf API-Keys, jetzt Startseite: ab Tablet das
  Profil, am Handy nur die Liste), `/einstellungen/profil`,
  `/einstellungen/darstellung`, `/einstellungen/navigation`. Die Reiterzeilen
  („Bereiche“) beider Layouts sind entfallen; die Leiste heißt
  `nav` „Einstellungen“.
- **Breiten:** ab `lg` die Leiste links (sticky), `md`–`lg` eine wischbare
  Zeile über der Seite (wie die Abschnittsleiste der Projektseite), darunter
  auf `/einstellungen` erst die Liste, auf Unterseiten „← Einstellungen“
  (wie die Ebenen der Notizen-Ansicht). Je Breite ist genau eine Form
  sichtbar, alles im Server-HTML richtig (Pfad bekannt).
- **Einstellung suchen:** filtert die Einträge im Browser nach Bezeichnung
  und festen Stichworten je Eintrag (klein, Umlaute ausgeschrieben, jedes
  Wort muss vorkommen; `filterSettings`). Ohne JavaScript bleibt die volle
  Liste.
- **Profil:** Name, E-Mail, Rolle, Anlagedatum, MFA-Stand — nur Zeilen,
  Name und E-Mail kommen vom Anmeldeanbieter.
- **Administration** (`/verwaltung`): eine Seite mit Sprungleiste
  ([benutzerverwaltung.md](benutzerverwaltung.md#gliederung-der-administration)).

## Schalter

`components/ui/switch.tsx` ist das einzige Bedienmuster für Ein/Aus in
Einstellungen und Verwaltung; frühere Formen (Knopf
„Einschalten“/„Ausschalten“, Kästchen mit „Speichern“) sind dort abgelöst.

**Wann was:**

| Fall | Baustein |
|---|---|
| Etwas ist an oder aus und wirkt für sich | `SettingSwitch`, speichert sofort |
| Zahl, Text, Auswahl aus Listen | `ActionForm` mit „Speichern“ |
| Wenige feste Werte | `ChoiceForm` (speichert bei Wahl) |
| Angabe, die erst mit dem übrigen Formular gilt (neuer KI-Endpunkt, Fähigkeiten eines Modells, Scopes eines Keys) | Kästchen im Formular |

Hat eine Einstellung beides (Transkription, Erinnerungen), steht der
Schalter außerhalb des Formulars; der Dienst speichert dann nur, was er
bekommt (`setLocalSettings`, `setReminderPrefs` nehmen Teilangaben).

- **`SettingSwitch`:** Zeile aus Beschriftung (`<label>`, ein Klick darauf
  schaltet), Erklärung oder Zustand (`aria-describedby`), optional „?“ und
  Schalter; mit `heading` ist die Beschriftung zugleich Überschrift der
  Karte. Eigenes Formular mit Server Action, geht auch ohne JavaScript.
- **Zielwert statt Umschalten:** Der Aufrufer bindet den neuen Wert
  (`setXAction.bind(null, !on)`). Aus einem veralteten Fenster geschieht so
  nie das Gegenteil des Gezeigten. Rechte, Herkunft und AuditLog prüft bzw.
  schreibt die Action samt Dienst wie bei jedem Formular.
- **Rückmeldung:** Während des Speicherns zeigt er schon den neuen Stand,
  danach immer den vom Server. Lehnt der Server ab oder fehlt die
  Verbindung, springt er zurück und der Fehler steht darunter
  (`role="alert"`); Erfolg meldet eine Live-Region (`role="status"`). Regel
  rein in `components/ui/switch-state.ts`.
- **Rückfrage** (`confirm`) nur, wo das Umschalten weit reicht (MFA-Pflicht,
  öffentliche Links, Abruf des Bestands).
- **`SwitchButton`:** nur der Knopf (`role="switch"`, `aria-checked`, 44 px,
  Leertaste und Enter, sichtbarer Fokus) — für Fälle ohne Server Action wie
  Push auf diesem Gerät. Während des Speicherns `aria-busy` statt
  `disabled`, sonst verlöre er den Tastaturfokus.
- **`ChoiceForm`** (`components/settings/choice-form.tsx`): dieselben Regeln
  für eine Auswahl. Lehnt der Server ab oder fehlt die Verbindung, springt
  die Wahl auf den gespeicherten Wert zurück (beim Farbschema auch das
  Aussehen) und der Fehler steht darunter (`role="alert"`). Ihre Actions
  geben deshalb wie die der Schalter `ActionState` zurück und verschlucken
  keine Fehler.

### Rückfrage beim Verlassen

Wer den neuen Stand sofort sieht und dann neu lädt oder den Tab schließt,
bricht das Speichern ab, ohne es zu merken. `useLeaveGuard(saving)`
(`components/leave-guard.ts`) lässt den Browser deshalb nachfragen
(`beforeunload`), aber nur, solange gespeichert wird.

- **Ein gemeinsamer Zähler:** Der Listener hängt nur, solange mindestens ein
  Vorgang läuft; dauerhaft gesetzt, hielte er die Seite in manchen Browsern
  aus dem Vor-/Zurück-Cache. Nach Erfolg, Fehler, Abbruch und Unmount räumt
  der Effekt auf.
- **Eingebaut in:** `SettingSwitch`, `ChoiceForm`, `TaskCheckbox` (Listen und
  gelesene Notiz), „+ Eintrag“, erkannte Fälligkeit und Termin
  übernehmen/verwerfen, Anheften, Ausblenden, Stichworte, Push auf diesem
  Gerät. Neue Bedienelemente ohne „Speichern“-Knopf bekommen ihn auch.
- **Bewusst nicht:** Formulare mit Knopf (`ActionForm` u. a.; der Knopf zeigt,
  dass es noch läuft), Sammelaktionen, Transfer, „Rückgängig“ in Meldungen.
  Notiz-, Grafik- und Anmerkungs-Editor haben eigene Listener, weil dort
  schon ungespeicherter Text zählt.
- **Wechsel innerhalb der App** fragt nicht: Er wartet auf das laufende
  Speichern, es geht nichts verloren.
  Solange die neue Seite noch lädt, gilt das Speichern als laufend (React
  hält Übergänge zusammen): Ein Neuladen in diesem Moment fragt dann auch,
  wenn schon gespeichert ist.
- **Grenze:** Der Browser kann nur fragen. Wer trotzdem verlässt, verliert die
  Änderung, wenn sie den Server noch nicht erreicht hat. Mobile Browser
  zeigen die Rückfrage oft nicht.

## Navigation selbst bestimmen

- **Liste** `lib/preferences/nav.ts` (rein): Übersicht (fest), Heute,
  Aufgaben, Notizen, Posteingang (nur eingeschaltet und verbunden),
  Projekte, Transfer, Freigaben (nur bei eingeschalteten öffentlichen
  Links), Suche — Standard an —, Hilfe — Standard aus. Verfügbarkeit über
  `requires` (`inbox`, `shares`) und `NavContext`; zusätzliche Suchwörter
  für den Schnellwechsler über `keywords`. Eine Seite
  „Aufgaben über alle Projekte“ gibt es nicht; deshalb kein solcher Punkt.
- **Gespeichert** in `UserPreference` (je Person, Zeile fehlt = Standard):
  `navHidden` (ausgeschaltete Standardpunkte) und `navShown`
  (eingeschaltete Zusatzpunkte) — nur Abweichungen, damit spätere neue
  Standardpunkte auch bei Personen erscheinen, die schon umgestellt haben.
  Unbekannte Schlüssel fallen beim Lesen weg. Dienst
  `lib/preferences/service.ts` (zod, nur Web-Sitzung, kein Audit).
- **Einstellungen → Navigation:** je Punkt eine Zeile mit
  [Schalter](#schalter) (Übersicht gesperrt). Darunter
  „Projekte in der Seitenleiste“: Angeheftete mit „Lösen“ und die
  Reihenfolge (Radio-Gruppe, speichert bei Wahl). Actions in
  `app/(app)/einstellungen/preferences-actions.ts`, danach
  `revalidatePath("/", "layout")`.
- **Markierung unten** (`bottomNavCurrent` in `lib/preferences/nav.ts`):
  je der genaueste Punkt der Leiste bzw. unter „Mehr“. Seiten unter
  `/projekte` gehören zu „Projekte“ (meist unter „Mehr“) — außer einer
  einzelnen Notiz (`…/notizen/<id>[/…]`): Steht „Notizen“ in der Leiste,
  ist dann dieser Punkt markiert und „Mehr“ nicht (das markierte „Mehr“
  neben dem „Mehr“-Knopf der Notiz verwirrte). Ist die Schnelleingabe über
  „Neu“ offen (`/?schnellnotiz=…`, `isQuickNewOpen`), trägt „Neu“ die
  Markierung und kein anderer Punkt. Mit der ruhigen Startansicht sind auf der
  ganzen Übersicht „Mehr“ und darin „Übersicht“ markiert
  ([uebersicht.md](uebersicht.md#ruhige-startansicht)). Die Parameter liest `BottomNav` mit
  `useSearchParams`; der Bereich `(app)` rendert wegen des Sitzungs-Cookies
  dynamisch, die Markierung steht also schon im Server-HTML (kein
  Flackern). Tests in `tests/misc/preferences.test.ts`.
- **Wirkung:** Das App-Layout baut Seitenleiste und untere Leiste aus
  `visibleNavKeys`. Unten höchstens `BOTTOM_MAX` (3) Punkte nach
  `splitBottomNav` (Vorrang Übersicht, Aufgaben, Notizen, Projekte,
  Transfer, Suche, Posteingang, Freigaben, Hilfe; „Heute“ nie — es steckt in der Übersicht), der Rest
  vorn unter „Mehr“. Gespeichert ist nur, welche Punkte sichtbar sind, nicht
  die Leiste: Eine geänderte Reihenfolge (zuletzt „Aufgaben“ statt „Suche“
  unten) gilt ohne Migration für alle; ausgeblendete Punkte bleiben
  ausgeblendet, der nächste rückt nach. Ausgeblendetes bleibt per Adresse und im
  Schnellwechsler erreichbar.

## Farbschema

- **Wahl je Person** unter Einstellungen → Darstellung: „Wie das System“
  (Standard), „Hell“, „Dunkel“ (`UserPreference.theme`,
  `lib/preferences/theme.ts`). Auf derselben Seite: **Startansicht**
  („Übersicht (alles)“ | „Ruhig“, [uebersicht.md](uebersicht.md#ruhige-startansicht))
  und der Schalter **Ähnliches anzeigen** ([aehnliches.md](aehnliches.md)).
- **Ohne Flackern:** Die Action setzt zusätzlich das Cookie `db_design`
  (ein Jahr, `SameSite=Lax`, nicht `HttpOnly`). Das Wurzel-Layout liest es
  und setzt `data-theme="hell|dunkel"` schon im ersten HTML an `<html>`
  (ohne Wahl kein Attribut). Kein Inline-Skript, CSP unverändert. Stimmt
  das Cookie nicht mit der Datenbank (anderes Gerät, andere Person im selben
  Browser), gleicht `ThemeSync` (`components/shell/theme-sync.tsx`) es nach
  dem Laden einmal an.
- **CSS:** Dunkle Werte gelten in `@media (prefers-color-scheme: dark)` für
  `:root:not([data-theme="hell"])` und fest für `:root[data-theme="dunkel"]`
  — dieselben Werte zweimal (Test vergleicht). Tailwind `darkMode` ist eine
  Variante mit denselben beiden Bedingungen, die Projektfarben-Variablen
  (Plugin) ebenso. Mermaid (`prefersDark`/`useColorScheme`) und Codeblöcke
  (shiki, `git.css`) beachten die Wahl.

## Design-Tokens

CSS-Variablen in `app/globals.css`, benannt in `tailwind.config.ts`.
Flächenstufen von hinten nach vorn: `bg` (Seite) → `sidebar` (Leisten) →
`surface` (Karten, Zeilenlisten) → `surface-2` (Kacheln, Hover, Auswahl);
dazu `line`, `ink`, `muted`, `accent-50…700`, `danger`. Dunkel nach dem
Entwurf (Seite #131418, Leiste #1a1c22, Fläche #1f2128), hell im selben
System. Welches gilt, entscheidet die Wahl der Person bzw. das System
([Farbschema](#farbschema)).

- **Kontrast:** `ink`, `muted`, `accent-700` (Links) und `danger` erreichen
  auf `bg`, `sidebar`, `surface`, `surface-2` und `accent-50` mindestens
  4,5:1, Weiß auf `accent-600` (Hauptknopf) ebenso; Projektfarben auf den
  Flächen mindestens 3:1, ihr Buchstabe 4,5:1 — geprüft in
  `tests/misc/project-colors.test.ts` (liest `globals.css`).
- **Klassen:** `.card` (Fläche, hell mit feiner Linie, dunkel ohne),
  `.btn` (eigene Textfarbe `ink`, erbt also kein `muted` der Umgebung; eine
  Farb-Klasse am Knopf gewinnt), `.btn-primary`, `.btn-danger`, `.input`, `.link` (jetzt
  `accent-700`), `.section-label` (Abschnittsüberschrift klein, gesperrt,
  Großbuchstaben).
- **Schrift:** System-Schriften (Inter, falls installiert). Keine
  Webfont: kein Abruf fremder Server, keine CSP-Änderung.

- **Kästchen und Auswahlpunkte:** `accent-color` steht einmal an `html`
  (`accent-600`); einzelne Eingaben bekommen keine eigene Farbe.
- **Editor** (`components/content/editor/codemirror.ts`): Links und
  Listentext in `accent-700`, nie in `accent-600` (Flächenfarbe, als Text im
  dunklen Design nur rund 3:1). Der Test liest die Farben aus der Datei.

## Etiketten

`components/ui/badge.tsx` ist der einzige Baustein für Pillen: `Badge`
(Zustand, Herkunft, Stichwort) und `CountBadge` (runder Zähler). Für Links
und Knöpfe in derselben Form gibt es `badgeClass({ tone, size, link: true })`.

| Ton | Wofür | Beispiele |
|---|---|---|
| `neutral` | Zustand, der den Umgang erklärt oder einschränkt | Archiviert, Checkliste, Deine Rolle, Wieder ab … (in Listen „ab 1.3.“) |
| `outline` | beiläufige Angabe zu Herkunft oder Art | Ausgeblendet, ohne KI, Spiegel, automatisch, Stand der Suche |
| `accent` | fällt auf, ohne zu warnen | neu, aktuell, Privat, Öffentlich geteilt, KI-Vorschlag, Stichworte |
| `danger` | Fehler oder Warnung | Fehler der Suche, fremder Dienst |

Größe `sm` in Listenzeilen, `md` neben Überschriften. `CountBadge`: `accent`
(gesetzte Filter) und `danger` (Überfälliges in der Navigation). Regeln: Der
Text trägt die Bedeutung, nie die Farbe allein; `title` erklärt kurz; keine
eigenen Klassen für Farbe oder Größe an der Stelle selbst (nur Abstand).
Bedienelemente sind keine Etiketten und bleiben eigen: Filterpillen
(Stichwort-Seite, „Verweis einfügen“), Anheften/Ausblenden, „+ Stichwort“.

## Symbole

Eine Symbolsprache: eigene Strichsymbole (`components/shell/icons.tsx`,
24er-Raster, `currentColor`, `aria-hidden`). **Keine Emojis** und keine
Buchstabenkürzel als Bedienelement oder Listensymbol; Emojis in Inhalten der
Anwender bleiben. Textpfeile in Beschriftungen („← Notizen“, „Öffnen ↗“)
gehören zum Text und bleiben.

- **Art eines Inhalts:** immer `KindIcon` (`components/shell/kind-icon.tsx`):
  Notiz, Datei, Bild, Link (Lesezeichen), Grafik, Repo — in „Zuletzt
  geändert“, „Wieder da“, Fundstück, „Verwendet in“, „Ähnliches“, „Verweis
  einfügen“ und vor Verweisen im Text. Kettenglieder (`ShareLinkIcon`)
  stehen nur für öffentliche Links.
- **Topic:** `TopicIcon` (gestapelte Ebenen). Ein Buchstabe auf einer Kachel
  heißt damit immer: Projekt.

## Inhaltsbreite

`components/ui/page-width.ts` ist die einzige Stelle, die sie festlegt:

- **Listen, Übersichten und Inhalte** ohne Grenze (Wunsch des Eigentümers:
  breite Monitore ausnutzen); sie brauchen keine Klasse. Auch Aufgaben,
  Dateien, Projekte, Stichworte und Freigaben gehen über die volle Breite.
- **Formulare und Lesetexte** mit `FORM_WIDTH` (48 rem): alle persönlichen
  Einstellungen (gesetzt in `app/(app)/einstellungen/layout.tsx`), die
  Verwaltung (Administration, KI-Endpunkte, private Projekte, Detailseite
  eines Nutzers; je Seite gesetzt),
  Einstellungen von Projekt und Topic, Hilfe, Neuigkeiten, Teilen-Ziel,
  Öffentlich teilen. Karten darin bekommen keine eigene Breite.
- **Ausnahme Nutzerliste** (`/verwaltung/benutzer`): Listenbreite, weil eine
  Zeile bis zu fünf Bedienelemente trägt und die E-Mail-Adresse sonst mitten
  im Wort umbricht; nur „Nutzer einladen“ endet bei `FORM_WIDTH`. Regel: Listen,
  deren Zeilen dadurch umbrechen, behalten die Listenbreite.

Eigene Breite behalten bewusst: ruhige Startansicht (`max-w-2xl`,
[uebersicht.md](uebersicht.md#ruhige-startansicht)), aufklappende
Anlege-Formulare, Hinweiskästen und Fließtext in Markdown (75 Zeichen).

## Zeilenmuster

`components/ui/rows.tsx`: `RowList` (Fläche mit Trennlinien; `ordered` =
`<ol>`, `clip={false}`, wenn ein Menü einer Zeile hinausragen darf), `Row`
(Symbolkachel, Titel, graue Unterzeile, rechts Aktion/Meta; mit `href` ist
die ganze Zeile anklickbar, Links in der Unterzeile bleiben eigene Ziele
mit `subLinks`; schmal rutscht die Aktion unter den Text), `RowIcon`,
`Section` (kleine Überschrift + Inhalt). Eingesetzt in „Zuletzt
geändert“, Projektliste, Topic-Liste und den Einstellungsseiten
(„Export und Sicherung“: ZIP-Export, Sicherung nach GitHub; Profil:
„Sichtbarkeit“ mit Privat, „Gefahrenbereich“ mit Löschen). Aufgabenlisten
(Übersichten, Reiter „Aufgaben“, Sammelseite): `RowList` mit `TaskRow`
([aufgaben.md](aufgaben.md)). Ebenfalls `RowList`, mit eigenem
Zeileninhalt: Notizen, Links, Repos, Stichwort-Seite, Freigaben, Posteingang,
„Wieder da“, „Verwendet in“, „Ähnliches“, Versionen (Notiz, Datei, Grafik),
Dateibaum, Commits und ABAP-Objekte eines Repos. Die Dateitabelle und
Radio-Gruppen nutzen dieselbe Fläche über `ROW_SURFACE`. Bewusst anders:
Listen **in** einer Karte (Mitglieder, API-Keys, Erinnerungen — nur
Trennlinien, sonst Fläche in Fläche), Karten mit viel Inhalt oder Vorschau
(Suchtreffer, Transfer, Grafiken) und rollende Listen in Dialogen.

## Kopf eines Reiters

`SectionHeader` (`components/ui/section-header.tsx`) ist der gemeinsame Kopf
von Notizen, Aufgaben, Links, Dateien, Grafiken, Repos und Mitgliedern (dort
ohne Hauptaktion, die Karten darunter sind `h3`), auf Projekt- und
Topic-Ebene gleich: Titel links; rechts Hilfe als „?“ (`HelpLink compact`),
„Auswählen“ (`select`) und als letztes **die** Hauptaktion (`btn-primary`,
`SECTION_ACTION`): „+ Notiz“ (Link), „+ Aufgabe“, „+ Link“, „+ Grafik“,
„+ Repo“ (aufklappbares Formular, `create`), „+ Datei“ (`FilePickButton`
öffnet die Auswahl der Ablagefläche). Darunter (`children`) Filter und
Schnelleingaben — Filter nur, wenn es etwas zu filtern gibt (Links: Einträge
oder ein gesetzter Filter; Aufgaben: Einträge, ein gesetzter Filter oder
Erledigtes).

- Das Formular bleibt ein `<details>` (`CreateDisclosure`, geht ohne
  JavaScript). Damit der Knopf in der Zeile sitzt und das Formular darunter in
  voller Breite aufgeht, liegen Kopfzeile und `<details>` in derselben
  Rasterzelle; ein unsichtbarer Platzhalter hält rechts den Platz frei.
- Offen startet es bei leerer Liste, am Projekt nur, wenn auch die Topics
  nichts haben (sonst stünde ein Formular vor dem Hinweis auf deren Inhalte).
- Am Handy weichen „?“ und Hauptaktion im Auswahlmodus den Knöpfen
  „Alle/Keine/Fertig“.

**Hilfe:** ausgeschrieben („Wie funktioniert das?“) höchstens einmal je Seite,
im Seitenkopf; an Abschnitten und Reitern immer `compact`.

**Überschriften einer Detailseite:** Der Titel des Inhalts (Notiz, Link,
Datei, Grafik, Aufgabe) ist die größte Überschrift (`DETAIL_TITLE`). Der Name
des Orts darüber tritt zurück (`COMPACT_TITLE`, greift über
`data-compact-head`), Überschriften im Markdown-Text stehen eine Stufe
darunter (`Markdown` mit `underTitle`: gelesene Notiz, Markdown-Datei,
Anmerkung). Ohne `underTitle` unverändert: Editor-Vorschau, Versionen,
Teilen-Seite, Hilfe, Suche-Antwort, README der Repos.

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

## Ortswahl

`components/places/place-picker.tsx` (`PlacePicker`), reine Hilfen in
`lib/places/picker.ts`, Daten vom Server in `lib/places/choices.ts`. EINE
Komponente für jede Wahl von Projekt/Topic:

| Einsatz | Feld | Daten |
|---|---|---|
| Verschieben (Notiz, Datei, Link, Grafik, Repo; `MoveForm`) | `target` = `projektId\|topicId` | `listMoveChoices` → `movePickerProjects` |
| Schnellnotiz „Ablegen in“ | `target` = `projektId[:topicId]` | `loadWritableChoices(…, "colon")` |
| Teilen-Ziel (`/teilen/[id]`, „Speichern in“, „Ablegen in“) | `target` | wie Schnellnotiz |
| Übernahme aus dem Posteingang | `target` | wie Schnellnotiz |
| Übernahme aus Transfer | Index des Ziels (JSON-Abruf) | Ziele der Seite |
| Filter der Suche „Ort“ | `projekt` und `topic` wie bisher (`renderFields`) | `loadReadableChoices` |
| „Verknüpfte Projekte“ an einer Aufgabe | `place` = `projektId\|topicId` | `loadLinkChoices` (lesbare, ohne schon verknüpfte; nichts vorbelegt) |

Bewusst nicht: Repo anlegen und ZIP-Import (Ort ist der aktuelle, keine
Auswahl), Zielkalender und Scopes von API-Keys (je Ort eine Einstellung,
keine Ortswahl).

- **Öffentlich geteiltes Topic** gewählt: Hinweis unter dem Feld
  (`PickerTopic.shared`, nur bei `loadWritableChoices` und Transfer; Prop
  `publicNotice`: `one`, `many`, `none`), siehe
  [teilen-links.md](teilen-links.md#oberfläche). Die native Liste ohne
  JavaScript kennzeichnet geteilte Topics mit „(öffentlich geteilt)“. Beim Verschieben sagt es
  stattdessen die Rückfrage.
- **Verhalten:** Knopf mit Farbkachel und „Projekt › Topic“; öffnet ein
  Feld mit Suchfeld (Projekte UND Topics, auch „Projekt Topic“, Umlaute
  egal, Treffer mit `<mark>`), „Zuletzt benutzt“ (zuletzt besuchte Orte aus
  `PlaceVisit`, einmal im App-Layout über `RecentPlacesProvider`) und Baum
  (Projekte aufklappbar zu „Direkt am Projekt“ und Topics; Projekte ohne
  Topics direkt wählbar). Ausgeblendete Projekte erst nach „Alle zeigen“,
  archivierte als Ziel nie (fehlen in `listWritablePlaces`), im Filter
  wählbar mit Etikett. Höchstens `ROW_LIMIT` Zeilen, darüber ein Hinweis.
- **Tastatur** (Combobox nach ARIA Authoring Practices): Fokus im Suchfeld
  (`role="combobox"`, `aria-activedescendant` auf `role="treeitem"` im
  `role="tree"`), Pfeile hoch/runter, rechts/links auf- und zuklappen bzw.
  Ebene wechseln, Enter wählt, Escape schließt; danach Fokus auf dem Knopf.
  Am Knopf öffnen Pfeil runter und Tippen. Name des Knopfs = Beschriftung +
  gewählter Ort (`aria-labelledby`). Gerollt wird nur nach Tastatur (sonst
  verschöbe sich die Liste unter der Maus).
- **Fokus beim Öffnen:** mit Maus (feiner Zeiger) im Suchfeld — sofort
  tippen. Mit dem Finger (`matchMedia("(pointer: coarse)")`) auf dem Baum
  (`tabIndex=-1`, dort ebenfalls `aria-activedescendant` und dieselben
  Tasten, Escape schließt), damit die Bildschirmtastatur nicht aufspringt
  und „Zuletzt benutzt“ verdeckt; die Tastatur kommt erst mit dem Tipp ins
  Suchfeld. Ein Buchstabe auf einer angeschlossenen Tastatur springt vom Baum
  ins Suchfeld und sucht. Gemeinsame Hilfe `components/focus-without-keyboard.ts`
  (`focusSearchOrList`, `typedCharacter`), ebenso im Dialog „Verweis
  einfügen“ ([verweise.md](verweise.md)). Der Schnellwechsler (Lupe) fokussiert sein
  Suchfeld bewusst weiter sofort.
- **Im begrenzten Menü** („Mehr“, das in sich scrollt) rollt das Öffnen das
  Menü so weit, dass das Feld in seiner größten Höhe hineinpasst
  (`revealScroll` in `components/menu-fit.ts`); beim Aufklappen eines Projekts
  bleibt alles stehen. Die Scrollleiste des Menüs zu greifen schließt die
  Ortswahl nicht.
- **`autoOpen`:** öffnet die Ortswahl gleich beim Erscheinen (einmal, nach
  der Hydration) mit demselben Fokusverhalten — genutzt im Dialog
  „Verschieben …“ des Auswahlmodus.
- **Handy** (< 640 px): Vollbild-Blatt (`aria-modal`, `overflow-hidden`,
  Scrollfläche `relative`) mit großem Suchfeld, Ebenen Projekt → Orte mit
  „Alle Projekte“ zurück.
- **Ohne JavaScript:** Server-HTML und erstes Rendern zeigen das bisherige
  native `<select>` (`fallback`); erst nach der Hydration
  (`useSyncExternalStore`) ersetzt die Komponente es und schreibt in ein
  verstecktes Feld mit gleichem Namen und Wert. Formulare und Actions der
  Aufrufer sind unverändert; die Rückfrage beim Projektwechsel liest wie
  bisher `FormData`. Ein eigener `fallback` darf nicht nach Inhalt umbrechen,
  sonst springt beim Ersetzen alles darunter (Suchseite, Issue #196; dort auch
  gleich hoch über `min-h-11 sm:min-h-10`).
- **Tests:** `tests/misc/place-picker.test.ts`, `e2e/ortswahl.spec.ts`;
  E2E-Helfer `pickPlace(scope, "Beschriftung", "Projekt", "Topic")`.

## Listen blättern

Reiter Notizen, Aufgaben, Links, Dateien (je Ordner) und Grafiken, die
Notizen-Ansicht `/notizen`, die Sammelseite `/aufgaben` und die Seite eines
Stichworts zeigen Listen seitenweise (Issue #132).

- **Helfer** `lib/pages.ts` (rein): `parsePage` liest `?seite=N`, `withPage`
  setzt sie in eine Adresse, `readPage(seite, größe, lesen)` liest den
  Ausschnitt samt Gesamtzahl gleichzeitig und liefert `ListPage` (`items`,
  `total`, `page`, `pages`, `size`). Liegt die Seite hinter dem Ende (alte
  Adresse, inzwischen Gelöschtes), liest er einmal die letzte.
- **Seitenleiste** `components/ui/pager.tsx`: „‹ Zurück · Seite 2 von 7 ·
  Weiter ›“, darunter „101–200 von 650“; Links in `<nav aria-label="Seiten">`
  (ohne JavaScript bedienbar, am Handy 44 px). Nur bei mehreren Seiten;
  `compact` für schmale Spalten zeigt nur die Pfeile.
- **Größen:** 100 (`LIST_PAGE_SIZE`, zugleich die Höchstzahl einer
  Sammelaktion), Notizen-Ansicht 50, Grafiken 24.
- **Adresse:** `seite` steht neben den Filtern; Seite 1 fehlt darin, jeder
  Filter- oder Sortierwechsel führt auf Seite 1.
- **Filter vor dem Blättern:** alle Filter (auch „Neu“ am Eingang) gehören in
  die Abfrage, sonst stimmen Seiten und Zahl nicht. Die Gesamtzahl zählt nur
  Lesbares (dieselbe Bedingung). Die Sortierung endet mit der Id, damit beim
  Blättern nichts doppelt oder gar nicht kommt.
- **Live-Aktualisierung** lädt die gezeigte Seite neu; wird sie leer, erscheint
  die letzte vorhandene. Nach dem Löschen auf einer Detailseite geht es auf
  Seite 1 der Liste (in `/notizen` auf dieselbe Seite).
- **Leistung:** kein eigener Index für die Sortierung. Gemessen
  (`EXPLAIN ANALYZE`, 20 000 Notizen, je 10 000 Links und Dateien, 8 000
  Aufgaben, 5 000 Einträge je Ort): Auch die letzte Seite braucht 2 bis 16 ms;
  die Indizes `projectId, topicId[, folder]` grenzen den Ort ein, der Rest ist
  eine Sortierung im Speicher.
- **Feste Grenzen** gibt es weiter dort, wo man sucht statt blättert; die
  Oberfläche nennt sie: „Verweis einfügen“ (30 Treffer), Notizwahl der
  Schnelleingabe im Reiter „Aufgaben“ (50 zuletzt geänderte von n).
- Tests: `tests/misc/pages.test.ts`, `tests/db/pages.db.test.ts`,
  `e2e/blaettern.spec.ts`.

## Auswahlmodus

`components/content/bulk/selection.tsx` (Texte rein in
`selection-text.ts`): Sammelaktionen in den Listen Notizen, Links,
Dateien (Tabelle) und Grafiken (Karten) eines Orts: **Verschieben**
([projekte-topics.md](projekte-topics.md#mehrere-auf-einmal)) und — nur an
einem Eingang (`inbox` am `SelectionProvider`) — **Als gesichtet markieren**
([schnelleingang.md](schnelleingang.md#eingang-durchsehen)).

- `SelectionProvider` umschließt Liste und Kopf (nur mit
  Bearbeitungsrecht am Ort aktiv), `SelectableItem` ersetzt `<li>` bzw.
  `<tr>` der Zeile, `SelectHeaderCell` die Kopfzelle der Dateitabelle,
  `SelectModeButton` steht im Kopf des Reiters
  ([Kopf eines Reiters](#kopf-eines-reiters)).
- **Ohne JavaScript** bleibt alles wie vorher: Server-HTML ohne Kästchen
  und ohne „Auswählen“ (der Knopf erscheint erst nach der Hydration).
- **Modus:** „Auswählen“ → „Alle“ (bzw. „Keine“, wenn alles gewählt ist),
  „Keine“, „Fertig“. Jede Zeile bekommt ein Kästchen (Fläche 44 × 44 px,
  vorn in der Zeile, bei Karten oben links, in Tabellen eigene Zelle). Ein
  Tipp irgendwo auf die Zeile wählt aus, statt Links darin zu öffnen
  (`onClickCapture` mit `preventDefault`); gewählte Zeilen sind hinterlegt.
- **Mehrere Seiten:** Die Auswahl gilt nur für die gezeigte Seite — nie
  trifft eine Aktion einen Eintrag, den man nicht sieht. „Alle“ heißt dann
  „Alle auf dieser Seite“, der Zähler ergänzt (breit) „nur auf dieser Seite“,
  und Blättern leert die Auswahl (der Modus bleibt an).
- **Leiste:** Zähler („3 ausgewählt“, `aria-live`), im Eingang „Als
  gesichtet markieren“ (am Handy kurz „Gesichtet“, zugänglicher Name
  bleibt lang; danach Meldung „3 Einträge als gesichtet markiert“, Modus
  endet, Liste lädt neu) und „Verschieben …“; am
  Handy fest über der unteren Navigation (`bottom` = Höhe der Leiste +
  sicherer Rand, Platzhalter unter der Liste), breit `sticky` am unteren
  Rand des Inhalts (überdeckt die Seitenleiste nicht).
- **Dialog** `move-dialog.tsx`: am Handy ein Blatt über die ganze Höhe,
  breit mittig. Lädt die Ziele erst beim Öffnen (`moveManyChoicesAction`,
  `movePickerProjects` ohne den aktuellen Ort), öffnet die Ortswahl sofort
  (`PlacePicker` mit `autoOpen`; mit dem Finger liegt der Fokus auf dem
  Baum, die Tastatur bleibt zu). Nach der Wahl die Vorschau: Ziel in
  voller Länge, Kurzfassung („5 lassen sich verschieben · 2 gehen nicht“),
  Folgen, die für alle gleich sind, einmal oben (`splitCommonEffects`),
  Schalter „Eingebettete Bilder und Anhänge mitnehmen“ (nur wenn es
  welche gibt; Umschalten holt die Vorschau neu), je Eintrag Zustand,
  Grund und eigene Folgen. „n Einträge verschieben“ führt aus.
- **Danach:** Meldung über `showToast` („3 verschoben nach ‚…‘“ mit
  „Öffnen“ zur Liste derselben Art am Ziel, 10 s), Modus endet, Seite lädt
  neu (`router.refresh`). Bei Teilfehlern bleibt über der Liste ein
  Kasten „n Einträge wurden nicht verschoben“ mit Titel und Grund (auch
  nicht mitgenommene Anhänge) bis „Schließen“.
- **Erweitern:** Weitere Sammelaktionen (etwa Stichwort vergeben) kommen
  als weitere Knöpfe in die Leiste (`BulkBar`); Auswahl und Zeilen bleiben.
- **Notizen-Ansicht `/notizen`** (dreispaltig): derselbe Modus in der
  mittleren Spalte (`narrow`: Leiste in jeder Breite knapp wie am Handy,
  Zähler in eigener Zeile, „Gesichtet“ kurz). Im Kopf der Spalte weichen
  Sortierung und „+ Notiz“ in jeder Breite den Knöpfen „Alle/Keine/Fertig“.
  Die Spalte wird im Modus kürzer, damit die Leiste ganz im Fenster steht.
  Die offene Notiz bleibt offen, ist in der Liste aber nicht hinterlegt
  (hinterlegt heißt hier ausgewählt). Nicht in der Liste aller Orte: Die
  Sammelaktionen gehen von einem Ort aus. Der Dialog hängt per Portal am
  `body`, sonst läge er unter den Nachbarspalten.

### Sammelaktion „Archivieren“

Notizen- und Link-Listen geben `SelectionProvider` `archive="archive"`
(Knopf „Archivieren“ in der `BulkBar`, `archiveManyAction` →
lib/content/archive.ts, Ergebnis je Eintrag; Abgelehnte bleiben in einer
Liste stehen) bzw. in der Archiv-Ansicht `archive="restore"` (nur
„Wiederherstellen“, kein Verschieben). Mit drei Aktionen (Eingang) steht der
Zähler am Handy in einer eigenen Zeile, damit nichts überläuft.

## Ausblenden und Archiv in Leiste und Schnellwechsler

Der Projektbaum (Leiste, Schublade, schmale Leiste) lässt ausgeblendete und
archivierte Projekte weg, außer man steht gerade darin (dann blass mit
Etikett); angeheftete archivierte bleiben mit Etikett. Am Eintrag der
Seitenleiste neben der Nadel das Auge „Ausblenden“/„Einblenden“
(`HideToggle`, nicht in der Schublade); nach dem Ausblenden kommt eine
Meldung mit „Rückgängig“ (siehe unten). Kein Punkt
„Neues“ für ausgeblendete oder archivierte Projekte. Der Schnellwechsler
kennzeichnet sie („ausgeblendet“, „archiviert“) und stellt sie nach hinten
(`demoteQuiet`), auch Inhaltstreffer (`QuickHit.mark`). Einstellungen →
Navigation listet „Ausgeblendete Projekte“ mit „Einblenden“. Details:
[projekte-topics.md](projekte-topics.md#ausblenden).

Archivierte Topics (Regel 7a) fehlen ebenso in Seitenleiste, Schublade und
Notizen-Baum, außer man steht darin (dann mit Etikett); der Schnellwechsler
kennzeichnet sie und stellt sie (wie archivierte Notizen und Links in der
Titelsuche) nach hinten. Zeilen mit Knopf rechts (`Row aside`) dürfen
höchstens so breit wie die Zeile werden (`max-w-full`), sodass eine Meldung
neben „Wiederherstellen“ am Handy umbricht (Issue #121).

## Aufklappmenüs

`components/menu-details.tsx` (`<details>`, geht ohne JavaScript): Escape,
Klick daneben und Navigieren schließen.

- **Bleibt im Fenster** (`fitWindow`, Rechnung in `components/menu-fit.ts`):
  „Mehr“ an Notiz, Link, Datei und Grafik (dort nur am Eingang), „Neue Version“ und „Später“. Passt das
  Menü unter dem Knopf nicht in den freien Bereich, wird es auf den Platz
  begrenzt und scrollt in sich; ist über dem Knopf mehr Platz, öffnet es nach
  oben. Passt es, bleibt es ohne Beschnitt, damit die Ortswahl darin über den
  Rand hinausragen darf.
- **Freier Bereich:** das Fenster ohne Bildschirmtastatur (`visualViewport`),
  schmaler als 640 px auch ohne Kopfzeile (`.mobile-bar`) und untere Leiste
  (`.bottom-nav`, samt sicherem Bereich). Neu gerechnet wird bei geänderter
  Fenstergröße, Tastatur und wenn der Inhalt wächst; die Scrollstelle bleibt.
- **Die Seite dahinter bleibt stehen:** Das begrenzte Menü reicht am Ende
  nichts an die Seite weiter (`overscroll-behavior: contain`); ein kurzes Menü
  nimmt am Handy Wischen gar nicht an (`touch-action: pinch-zoom`). Ein Tipp
  daneben schließt das Menü. Nur wenn nicht einmal 160 px frei sind
  (`MENU_MIN_HEIGHT`), scrollt die Seite mit.
- **Ohne JavaScript** verlängert das Menü die Seite, und die Seite scrollt;
  `menu-panel-clear-nav` hält das Ende über der unteren Leiste (mit JavaScript
  abgeschaltet über `data-fitted`).
- **Reihenfolge unter „Mehr“** (Entscheidung des Eigentümers, Issue #157), auf
  allen Detailseiten gleich, soweit es den Abschnitt dort gibt:
  Details/Suchindex, Öffentlich teilen, Später wieder zeigen, Umbenennen (nur
  Datei), Verschieben, Checkliste, Eingang, Archiv, Löschen. Tests:
  `tests/misc/menu-fit.test.ts`, `e2e/mehr-menue.spec.ts`.
- **Schließen nach einer Aktion:** gilt für jedes `ActionForm` in einem
  Aufklappmenü von selbst (`closingAction` in `components/menu-action.ts`,
  `useMenuClose()`): Nach Erfolg schließt das Menü, der Fokus geht auf seinen
  Knopf, das Ergebnis steht unten als [Meldung](#meldungen). Unter „Mehr“
  also Neu indexieren, Umbenennen, Checkliste, Eingang, Archivieren und
  Wiedervorlage. Bei einem Fehler bleibt das Menü mit der Meldung offen.
  Verschieben und Löschen wechseln die Seite und schließen damit ohnehin.
  „Wiederherstellen“ steht im Hinweis über dem archivierten Eintrag, der danach
  verschwindet: gleiche Meldung, Fokus auf „Mehr“
  (`components/content/restore-entry-form.tsx`).

## Meldungen

`components/ui/toast.tsx`: kurze Meldung unten (am Handy über der unteren
Leiste), wahlweise mit einer Aktion — etwa „‚Haushalt‘ ausgeblendet ·
Rückgängig“. `ToastHost` steht einmal im App-Rahmen
(`app/(app)/layout.tsx`), `showToast({ message, action?, durationMs? })`
geht aus jeder Client-Komponente, auch wenn die auslösende danach
verschwindet; `dismissToast(id)` schließt genau diese Meldung. Es ist die
einzige Meldungsstelle: Auch „Erledigt · <Text> · Rückgängig“ nach dem
Abhaken in Aufgabenlisten (`components/tasks/task-undo.ts`,
[aufgaben.md](aufgaben.md)) läuft darüber — früher stand dafür ein eigener
Baustein mit eigener Live-Region an derselben Stelle. Ablauf ohne React in `components/ui/toast-store.ts`
(höchstens eine Meldung, eine neue ersetzt die alte, 6 s, angehalten
solange Zeiger oder Fokus auf einer Meldung **mit** Aktion liegen; die
Aktion läuft genau einmal). Die Live-Region (`role="status"`,
`aria-live="polite"`) steht immer im DOM, damit Screenreader die erste
Meldung vorlesen.

## Fehlerseiten

Statt der englischen Standardseite von Next.js: `app/(app)/error.tsx`
(Fehler einer angemeldeten Seite — Seitenleiste und untere Leiste bleiben),
`app/error.tsx` (außerhalb des Rahmens oder im Rahmen selbst) und
`app/global-error.tsx` (Wurzel-Layout; eigenes `<html>`, lädt
`globals.css`, Farbschema nach System). Alle zeigen `ErrorView`
(`components/ui/error-view.tsx`): „Da ist etwas schiefgegangen“, **Neu
laden** (`retry()` lädt das Segment neu vom Server) und **Zur Übersicht**
(gewöhnlicher Link, volles Neuladen); keine technischen Einzelheiten, nur
klein die `digest`-Kennung fürs Server-Log. Kein Inline-Skript, CSP
unverändert. **Kein `loading.tsx`:** Die Seiten sind meist schnell, ein
Platzhalter blitzte nur kurz auf; zudem würden Seiten dann gestreamt, und
`notFound()` in einer Seite käme mit Status 200 statt 404 an.

## Rechte

Ausschließlich `lib/access`: Baum aus `listVisibleProjects`, „Neues“ über
`scopeOfViews`, Besuch und Anheften nur nach `requireProjectView` (sonst
„nicht gefunden“), Farbe und Symbol über `updateProject`
(`requireProjectManager`). Die Gruppe „Instanz“ nur mit `canAdministrate`
(die Seiten prüfen zusätzlich `requireAdminPage`). Persönliche
Einstellungen gehören der Person selbst (nur Web-Sitzung, API-Keys werden
abgelehnt). Server Actions prüfen ihre Eingaben mit zod.

## Tests

- `tests/content/move-many-text.test.ts`: Texte des Auswahlmodus
  (Zähler, Knopf, Kurzfassung, Rückmeldung, gemeinsame Folgen);
  `e2e/mehrere-verschieben.spec.ts`: Auswahl am Handy (Tippen wählt,
  Leiste über der Navigation, kein Überlauf, Ortswahl ohne Tastatur,
  Vorschau, Rückmeldung) und am Desktop.
- `tests/misc/switch.test.ts`: Schalter (Anzeige während und nach dem
  Speichern, Zurückspringen, Meldung, Beschriftung, gesperrt).
- `tests/misc/choice-form.test.ts`: Auswahl (Anzeige, Zurückspringen, HTML
  ohne JavaScript) und Fehlerwege ihrer Actions.
- `tests/misc/leave-guard.test.ts`: Zähler der Rückfrage beim Verlassen;
  `e2e/speichern-verlassen.spec.ts`: Rückfrage beim Neuladen und Schließen
  nur während des Speicherns, keine beim Wechsel in der App, abgelehnte
  Auswahl springt zurück.
- `tests/misc/menu-fit.test.ts`: Richtung und Höhe der Aufklappmenüs, Rollen
  für die Ortswahl darin.
- `tests/misc/menu-action.test.ts`: Aktion im Menü (zu und gemeldet nach
  Erfolg, offen bei Fehler, Abbruch und Weiterleitung).
- `tests/misc/toast-store.test.ts`: Ablauf der Meldungen (Dauer, Ersetzen,
  Aktion genau einmal, Anhalten, stabiler Rückgabewert).
- `tests/misc/project-colors.test.ts`: Palette, Eingabeprüfung (kein CSS),
  Standardfarbe stabil und gestreut, Kontraste der Tokens und Farben, dazu
  Farben des Editors.
- `tests/misc/ui-bausteine.test.ts`: Etiketten nur aus der Tabelle der Töne,
  Projektkachel mit Buchstabe oder Symbol, keine Emojis im Code der
  Oberfläche.
- `tests/db/navigation.db.test.ts`: Punkt nur für Änderungen anderer,
  weg nach Besuch, wieder da nach neuer Änderung, nie für gesperrte Topics
  oder Fremde, reine Topic-Mitglieder ohne Projekt-Punkt, Fenster ohne
  Besuch; Besuch nur an Sichtbarem, ein Datensatz je Ort, älterer Zeitpunkt
  überschreibt nicht; Anheften je Person; Farbe nur aus der Palette.
- `tests/misc/preferences.test.ts`: Navigation (Standard, Abweichungen,
  Übersicht fest, untere Leiste, Markierung bei ruhiger Startansicht, „Freigaben“ nur mit Schalter und unter
  „Mehr“, alte Suchwörter im Schnellwechsler), Einstellungsleiste (Gruppen nach Recht,
  Suche mit Stichworten, aktueller Eintrag), Farbschema (Cookie, gleiche
  Werte für System- und festes Dunkel), Symbole (Liste, Eingabe, Formen),
  Treffer des Schnellwechslers aus der Navigation.
- `tests/db/preferences.db.test.ts`: Standardwerte, Validierung,
  je Person, nur Web-Sitzung, Reihenfolge „zuletzt benutzt“, Symbol nur aus
  der Liste.
- `e2e/einstellungen.spec.ts`: Leiste (Gruppen, Suche, Instanz nur für
  Admins, alte Adressen, Handy-Liste mit Zurück), Navigation-Schalter
  (Leiste und Handy-Leiste, nach Neuladen, Seite erreichbar, Reihenfolge,
  Lösen), Farbschema (Attribut im Server-HTML, anderes Gerät, System),
  Symbol wählen.
- `e2e/notizen-ansicht.spec.ts`: Notizen-Ansicht und Abschnittsleiste
  ([notizen.md](notizen.md#notizen-ansicht)); Baum nur mit gewähltem
  Projekt offen, Besuch über `/notizen?ort=…`.
- `e2e/seitenleiste.spec.ts`: viele Projekte — Leiste bleibt beim Scrollen
  stehen, die Seite ist nicht höher als ihr Inhalt, eingeklappt kein
  waagerechter Überlauf und Kacheln mittig (mit sichtbaren Rollbalken).
- `e2e/oberflaeche.spec.ts`: Leiste zeigt nur Erlaubtes (zweite Person,
  fremdes Projekt, gesperrtes Topic), Aufklappen und `aria-current`,
  Einklappen bleibt nach Neuladen (schon im Server-HTML), Sprungmarke,
  Farbe wählen → Leiste und Kopf, Anheften/Lösen, Punkt nach Änderung
  durch andere Person und weg nach Besuch, Ausblenden am Handy mit
  Meldung und „Rückgängig“, Schublade am Handy (ohne Auge und Nadel, öffnen,
  Fokus darin, Escape, Tippen daneben, Navigation), „Neu“ → Schnellnotiz.
  CSP-Verstöße lassen jeden E2E-Lauf scheitern ([tests.md](tests.md)).
