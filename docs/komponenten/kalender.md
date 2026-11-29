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
