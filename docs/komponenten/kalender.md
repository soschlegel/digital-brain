# Termine und Kalender

**Zweck:** Zeitangaben in Notizen und Aufgaben erkennen („Morgen Besuch
Eltern“) und sie nach Bestätigung in einen Kalender bringen (Issue #38).
Dieser Teil beschreibt die **Zeit-Erkennung** (`lib/dates/`).

## Zeit-Erkennung (`lib/dates/`)

Reine Bibliothek, ohne Datenbank, ohne Sprachmodell, ohne Zusatzpaket —
Zeitzonen über `Intl`. Tests: `tests/dates/parse.test.ts` (Tabelle mit über
120 Fällen, dazu Zeitzone und Kalenderrechnen).

- `zone.ts`: Kalendertage ohne Zeitzone (`LocalDate`), Rechnen über
  `Date.UTC`, `zonedParts`/`zonedToUtc` für Europe/Berlin
  (`DEFAULT_TIME_ZONE`, als Konstante vorbereitet für eine spätere
  Instanz-Einstellung; alle Funktionen nehmen die Zone als Parameter).
  Zeiten in der Lücke der Sommerzeit-Umstellung (02:30) werden zur Zeit
  danach (03:30), doppelte Zeiten bei der Winterzeit-Umstellung nehmen das
  erste Vorkommen.
- `parse.ts`: `findDates(text, { reference, timeZone?, max? })` liefert je
  Treffer Datum, optional Uhrzeit und Ende, ganztägig ja/nein, Frist
  (`deadline`), ungefähr (`approximate`), die Textstelle (Position und
  Wortlaut) und einen **bereinigten Titel** (Zeile ohne Zeitangabe,
  Listen-/Aufgabenzeichen, Hervorhebung und Füllwörter am Rand).
  `findFirstDate(line, …)` für eine einzelne Zeile (Fälligkeit).

**Erkannt** (Groß-/Kleinschreibung egal, Umlaute auch als ae/oe/ue):

| Angabe | Ergebnis |
|---|---|
| heute, morgen, übermorgen (auch „morgen früh/Abend“, „heute Morgen“) | Bezugstag + 0/1/2, mit Tageszeit „ungefähr“ |
| Montag … Sonntag, Sonnabend, „am/nächsten/kommenden Freitag“ | nächstes Vorkommen **nach** dem Bezugstag (am Mittwoch ist „Mittwoch“ der in einer Woche) |
| „diesen Freitag“ | nächstes Vorkommen ab dem Bezugstag (heute eingeschlossen) |
| „übernächsten Montag“ | eine Woche später als „nächsten Montag“ |
| 12.3., 12.03.2027, 12.3.27, 2027-03-12 | das Datum; ohne Jahr das nächste Vorkommen ab dem Bezugstag (vergangene rollen ins nächste Jahr, 29.2. ins nächste Schaltjahr) |
| 12. März, 3 Dez, 12. Okt. 2027 | wie oben |
| Wochentag + Datum („Freitag, den 27.11.“, „Fr., 27.11.“) | nur, wenn beides zusammenpasst — sonst gar nichts |
| in 3 Tagen / einer Woche / 2 Wochen / einem Monat | Bezugstag + Abstand (Monate aufs Monatsende begrenzt) |
| nächste / übernächste Woche | Montag dieser Woche, „ungefähr“ |
| Ende des Monats, Monatsende, Ende nächsten Monats | letzter Tag des Monats |
| 15 Uhr, 15:30, 9.15 Uhr, 15 Uhr 30, „um/gegen/ab“ davor | Uhrzeit |
| 3 Uhr nachmittags, 8 Uhr abends, halb 4 nachmittags | Uhrzeit mit Tageszeit; auch „morgen Abend halb acht“ |
| von 14 bis 16 Uhr, 14–16 Uhr, 14:00–16:30, zwischen 14 und 16 Uhr | Beginn und Ende |
| „bis“, „bis zum“, „spätestens“ davor | Frist (`deadline: true`) |

**Bewusst nicht erkannt** (lieber nichts als falsch):

- „morgens“, „Morgenstund“, „Guten/Am/Jeden/Der Morgen“, „am nächsten
  Morgen“, Bindestrich-Komposita („Montag-Meeting“), „montags“ (Wiederholung).
- Vergangenheit: Sätze mit „war/waren/hatte/wurde/ging/kam/gewesen/gestern“,
  „letzten/vorigen/vergangenen Montag“, „seit Montag“, „vor 3 Tagen“,
  ausdrückliche Daten vor dem Bezugstag.
- Zahlen ohne Datumsbezug: Versionsnummern (`1.2.3`, „Version 1.2.30“),
  Dezimalzahlen (`12.30 Euro`), „12.3“ ohne abschließenden Punkt,
  Ergebnisse (`3:1`), IP-Adressen, ungültige Tage (31.2.).
- **Mehrdeutige Uhrzeiten:** 1–6 Uhr und „halb …“ ohne Tageszeit („morgens“,
  „nachmittags“, „abends“, „nachts“ oder „morgen Abend“) — der Tag bleibt,
  die Uhrzeit fällt weg (ganztägig). 7–12 Uhr und 13–23 Uhr gelten wie
  geschrieben. „Viertel nach“, „um 15“ ohne „Uhr“ fehlen.
- **Uhrzeit ohne Tag** („15 Uhr Telefonat“): gilt als Uhrzeit am Bezugstag,
  aber nur, wenn sie zum Bezugszeitpunkt noch bevorstand — sonst kein
  Treffer (ob „morgen“ gemeint war, lässt sich nicht sagen).
- Inline-Code und Codeblöcke.

**Bezugszeitpunkt:** Relative Angaben gelten relativ zu dem Zeitpunkt, an dem
die Zeile entstand — „morgen“ in einer drei Tage alten Notiz ist nicht morgen
von heute. Wie er bestimmt wird, steht bei den Aufgaben
([aufgaben.md](aufgaben.md)) und unten bei den Terminvorschlägen.

## Terminvorschläge (`lib/calendar/suggest.ts`)

`noteDateSuggestions(actor, noteId, { now?, max?, includeDismissed? })`
(Leserecht über `getNote`) sucht in Titel und Text (Codeblöcke maskiert,
höchstens 3000 Zeilen) und liefert je Treffer Tag, Uhrzeit/Ende, ganztägig,
Frist, Titelvorschlag, Auszug der Zeile, Bezugszeitpunkt, Dauer (aus dem
Zeitraum, sonst 60 Minuten) und den **Merker**. Nur Termine ab heute;
erledigte Aufgaben fallen weg; gleiche Termine (Tag, Zeit, Titel) einmal.

- **Bezugszeitpunkt** je Zeile: die älteste Version einer ununterbrochenen
  Reihe ab der neuesten, die die Zeile (bzw. den Titel) enthält (höchstens
  200 Versionen); Aufgabenzeilen nehmen den gemerkten Bezug ihrer
  Fälligkeit (`Task.dueRef`, [aufgaben.md](aufgaben.md)). Grenze:
  zusammengefasste automatische Stände tragen den Zeitpunkt ihrer Anlage
  (bis 10 Minuten zu früh — nur kurz vor Mitternacht von Belang).
- **Schlüssel**: `task:<Task-Id>` für Aufgaben, sonst `text:<Hash>`
  (SHA-256 über normalisierte Zeile + Textstelle, 16 Hex). Ändert sich die
  Zeile, ist es ein neuer Vorschlag.

**Merker** (`CalendarEntry`, Migration `20261203110000_kalender_merker`,
rein ergänzend; `lib/calendar/entries.ts`): je Notiz und Schlüssel ein
Eintrag mit Weg (`LINK`, `ICS`, `GOOGLE`, `DISMISSED`), wer, wann, Termin wie
bestätigt, bei Google Link/Termin-/Kalender-Id. Gilt für alle, die die Notiz
sehen (gemeinsame Topics: was eine Person eingetragen hat, zeigt bei allen
„Im Kalender · … von Name“, mit „Erneut“). Eintragen braucht **Leserecht**
(es geht in den eigenen Kalender), **„Kein Termin“** blendet für alle aus und
braucht **EDITOR**; beides im AuditLog (`calendar.entry`, `calendar.dismiss`).
Löschen der Notiz löscht die Merker.

**Oberfläche:**
- Gelesene Notiz (`components/calendar/note-dates.tsx`, ein Aufruf in
  `NotePage`): dezenter Kasten „Termin erkannt: So, 30.11. · Besuch Eltern —
  **In den Kalender**“ (bzw. „Frist erkannt“), höchstens 5, je Eintrag
  **Kein Termin** (EDITOR) oder „Im Kalender …“ mit **Erneut**.
- Aufgaben mit Fälligkeit (Reiter und Übersicht): **In den Kalender** bzw.
  „Im Kalender“ (`components/calendar/task-calendar.tsx`).
- Bestätigungsdialog (`calendar-dialog.tsx`, natives `<dialog>`): Titel,
  Datum, Uhrzeit, Ganztägig, Dauer, Beschreibung (Auszug + „Notiz: <öffentliche
  Adresse>“ aus `AUTH_URL`) — alles änderbar. Erst hier wird eingetragen.

## Weg 1 — vorausgefüllter Link und .ics (`lib/calendar/event.ts`)

Reine Funktionen (auch im Browser): `calendarEventSchema` (zod),
`googleCalendarUrl` → `https://calendar.google.com/calendar/render?action=TEMPLATE&text=…&dates=…&details=…`:
ganztägig `JJJJMMTT/JJJJMMTT` mit **exklusivem** Folgetag, mit Uhrzeit
`JJJJMMTTTHHMMSS/…` als Ortszeit ohne `Z` plus `ctz=Europe/Berlin`. Der Link
öffnet in neuem Tab (`rel="noopener noreferrer"`), am Handy je nach System
die Kalender-App; die App merkt „Link geöffnet“ (`LINK`) — ob dort
gespeichert wurde, weiß sie nicht. **Kein Abruf durch den Server, CSP
unverändert** (reine Navigation).

`.ics`: `GET /api/kalender/ics?title=&date=&allDay=&time=&dur=&desc=` (nur
angemeldet, Eingaben über dasselbe Schema, Antwort `text/calendar` als
Anhang, `nosniff`): ein VEVENT, Zeiten in UTC über die Zeitzone umgerechnet
(Sommer-/Winterzeit, Lücke der Umstellung), ganztägig `VALUE=DATE` mit
exklusivem Ende, Text maskiert (`\;`, `\,`, `\n`), Zeilen auf 75 Bytes
gefaltet, CRLF. Merker `ICS`.

## MCP (`mcp/tools/calendar.ts`)

`list_date_suggestions` (Notiz, optional mit ausgeblendeten; Texte im
`dataBlock`), `calendar_link` (aus Notiz + Schlüssel oder aus eigenen
Angaben → vorausgefüllter Link) und in `get_note` ein Block „recognized
dates“. **Kein Werkzeug schreibt selbst in einen Kalender** — bestätigen muss
der Mensch (Link öffnen und dort speichern).

**Tests:** `tests/calendar/event.test.ts` (Link-Formate, ganztägig,
Mitternacht/Jahreswechsel, .ics in Winter-/Sommerzeit und am Umstellungstag,
Maskieren, Falten, Dateiname, API-Zeiten), `tests/db/calendar.db.test.ts`
(Bezug aus Versionen, später ergänzte Zeile, Titel, Aufgaben, Merker,
Rechte), `tests/db/mcp-kalender.db.test.ts`, `e2e/kalender.spec.ts`.
