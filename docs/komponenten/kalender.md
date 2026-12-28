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
  `findFirstDate(line, …)` für eine einzelne Zeile. `findDateAtStart(text, …)`
  liest nur eine Angabe ganz am Anfang — den Text hinter einem `@`
  ([Fälligkeit](aufgaben.md#fälligkeit)). Weil sie markiert ist, gelten dort
  die Regeln gegen Rückblicke nicht (Vergangenes, „war“, 90 Tage), „27.12“
  ohne Schlusspunkt und der ausgeschriebene Monat allein („August“: der Erste,
  im laufenden Monat der letzte Tag) zählen, und „03:30“ ist eindeutig.

**Erkannt** (Groß-/Kleinschreibung egal, Umlaute auch als ae/oe/ue):

| Angabe | Ergebnis |
|---|---|
| heute, morgen, übermorgen (auch „morgen früh/Abend“, „heute Morgen“) | Bezugstag + 0/1/2, mit Tageszeit „ungefähr“ |
| Montag … Sonntag, Sonnabend, „am/nächsten/kommenden Freitag“ | nächstes Vorkommen **nach** dem Bezugstag (am Mittwoch ist „Mittwoch“ der in einer Woche) |
| „diesen Freitag“ | nächstes Vorkommen ab dem Bezugstag (heute eingeschlossen) |
| „übernächsten Montag“ | eine Woche später als „nächsten Montag“ |
| 12.3., 12.03.2027, 12.3.27, 2027-03-12 | das Datum; ohne Jahr das nächste Vorkommen ab dem Bezugstag (29.2. im nächsten Schaltjahr) — außer der Tag lag **höchstens 90 Tage** (`RECENT_PAST_DAYS`) vor dem Bezugstag: dann kürzlich vergangen, kein Treffer. Weiter zurück rollt es ins nächste Jahr („am 12.3.“ im Dezember = nächster März) |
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
  ausdrückliche Daten vor dem Bezugstag, Daten ohne Jahr bis 90 Tage davor
  (über den Jahreswechsel: Bezug 3.1., „28.12.“ = vor 6 Tagen), und ohne
  „bis/spätestens“ direkt nach „Stand“, „geklärt“, „erledigt“,
  „abgeschlossen“, „abgehakt“ („Stand vom 2.12.“, „geklärt (16.12.)“; „erledigt
  bis Freitag“ bleibt Frist).

**Warum 90 Tage** (Wunsch „Vergangenes nicht ins nächste Jahr“, Dezember
2026): „Stand vom 2.12.“ wenige Tage später geschrieben wurde zum 2.12. des
Folgejahres. Rückblicke ohne Jahr reichen selten weiter als ein Vierteljahr
zurück, Planungen ohne Jahr selten weiter als neun Monate voraus. Gilt
überall gleich — Notiztext, Titel, **Vorschläge in Aufgabenzeilen** (eine
„Rechnung vom 20.12.“ am 22.12. wird nicht vorgeschlagen) und Dateien/Links der
Erstauswertung. Wer das nächste Jahr meint, schreibt es dazu. Nur hinter einem
`@` ist klar, dass eine Frist gemeint ist: dann gilt der vergangene Tag.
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

Die Wiedervorlage „Später wieder zeigen“ nutzt die Erkennung für ihre freie
Eingabe (`lib/resurface/when.ts`), ist aber **kein Termin**: Sie erscheint
weder in Terminvorschlägen noch in iCal oder Google
([wiedervorlage.md](wiedervorlage.md)).

## Terminvorschläge (`lib/calendar/suggest.ts`)

Vorschläge aus Dateien und abgerufenen Links entstehen in der
Erstauswertung und sind dort **gespeichert**: Eine geänderte Erkennungsregel
wirkt erst mit neuem [Regelstand](erstauswertung.md#regelstand-erhöhen-rules_version)
(nur ausdrückliche Daten, Merker in `SourceCalendarEntry`,
Dialog mit Gegenstand `file:<id>`/`bookmark:<id>`):
[erstauswertung.md](erstauswertung.md#termine-an-dateien-und-links).

`noteDateSuggestions(actor, noteId, { now?, max?, includeDismissed? })`
(Leserecht über `getNote`) wird bei jedem Aufruf neu berechnet (nichts
gespeichert außer den Merkern — eine geänderte Regel wirkt sofort auch auf
alte Notizen) und sucht in Titel und Text (Codeblöcke maskiert,
höchstens 3000 Zeilen) und liefert je Treffer Tag, Uhrzeit/Ende, ganztägig,
Frist, Titelvorschlag, Auszug der Zeile, Bezugszeitpunkt, Dauer (aus dem
Zeitraum, sonst 60 Minuten) und den **Merker**. Nur Termine ab heute;
erledigte Aufgaben fallen weg; gleiche Termine (Tag, Zeit, Titel) einmal.

- **Bezugszeitpunkt** je Zeile: die älteste Version einer ununterbrochenen
  Reihe ab der neuesten, die die Zeile (bzw. den Titel) enthält (höchstens
  200 Versionen); Aufgabenzeilen nehmen den gemerkten Bezug
  (`Task.dueRef`, [aufgaben.md](aufgaben.md)) und schlagen je Zeile einen
  Termin vor: die Fälligkeit (`@Datum`), sonst das erste Datum. Ein `@` ist
  für Terminvorschläge nicht nötig. Grenze:
  zusammengefasste automatische Stände tragen den Zeitpunkt ihrer Anlage
  (bis 10 Minuten zu früh — nur kurz vor Mitternacht von Belang).
- **Schlüssel**: `task:<Task-Id>` für Aufgaben, sonst `text:<Hash>`
  (SHA-256 über normalisierte Zeile + Textstelle, 16 Hex). Ändert sich die
  Zeile, ist es ein neuer Vorschlag. KI-Vorschläge (Stufe 2) tragen
  `ai:<Hash>` und nutzen dieselben Merker und denselben Dialog; gleiche Tage
  zeigt nur die Regel ([llm.md](llm.md#funktion-d-termine-und-aufgaben-vorschlagen)).

**Merker** (`CalendarEntry`, Migration `20261204110000_kalender_merker`,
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
  `NotePage`): eine aufklappbare Zeile (`<details>`, zu Beginn zu) „2 Termine
  erkannt“ / „1 Termin und 1 Frist erkannt“ (`suggestionsSummary`, „· alle
  im Kalender“, wenn alle eingetragen sind); aufgeklappt je Eintrag „Termin
  erkannt: So, 30.11. · Besuch Eltern — **In den Kalender**“ (bzw. „Frist
  erkannt“), höchstens 5, **Kein Termin** (EDITOR) oder „Im Kalender …“ mit
  **Erneut**. Nach „Kein Termin“ bleibt die Zeile offen (React fasst das
  vom Browser gesetzte `open` nicht an).
- Aufgaben mit Fälligkeit (Reiter und Übersicht): **In den Kalender** bzw.
  „Im Kalender“ (`components/calendar/task-calendar.tsx`); in Listen ein
  Kalender-Symbol mit dem Text nur für Bildschirmleser (`buttonLabel` des
  Dialogs nimmt dafür beliebigen Inhalt, `buttonTitle` den Tooltip), auf der
  Detailansicht der Aufgabe breit ausgeschrieben (Option `text`).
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

## Weg 2 — direkt eintragen mit Google (`lib/calendar/google/`)

**Sichtbar nur**, wenn `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET` gesetzt sind
**und** ein Admin es unter **Verwaltung → Google Kalender** eingeschaltet hat
(InstanceSetting `calendar.google.enabled`, Standard aus;
`googleCalendarAvailability`). Sonst gibt es keinen Reiter „Kalender“, keinen
Knopf im Dialog und keinen Hinweis — `/einstellungen/kalender` sagt nur
„noch nicht eingerichtet“. Nichts läuft in Fehler.

- **Konto verbinden** (`service.ts`, getrennt von der Anmeldung — wer sich
  per GitHub anmeldet, kann trotzdem ein Google-Konto verbinden):
  `GET /api/kalender/google/verbinden` legt einen `CalendarOAuthState` an
  (zufälliger `state` nur als SHA-256, PKCE-Verifier verschlüsselt,
  10 Minuten) und leitet zu `accounts.google.com` weiter (`access_type=offline`,
  `prompt=consent`, `include_granted_scopes=false`, `code_challenge_method=S256`).
  `GET /api/kalender/google/callback` prüft `state` (gleicher Nutzer, nicht
  abgelaufen, einmalig), tauscht den Code mit Verifier, prüft, dass **beide**
  Bereiche gewährt sind (sonst sofort widerrufen), verlangt ein
  Refresh-Token und speichert es verschlüsselt (`sealSecret(…,
  "calendar.google")`, Access-Token mit Zweck `calendar.google.access`).
  Ergebnis als feste Kennung (`?verbunden=1` bzw. `?fehler=abgelehnt|state|bereich|kein-refresh|zugangsdaten|api|netz|unbekannt`).
  Nur Web-Sitzungen (keine API-Keys).
- **Bereiche** (`GOOGLE_CALENDAR_SCOPES`, Quelle
  developers.google.com/workspace/calendar/api/auth):
  `calendar.calendarlist.readonly` (eigene Kalender zur Auswahl) und
  `calendar.events` (Termine anlegen). Nicht `calendar.events.owned`: damit
  ließe sich nicht in einen gemeinsamen Familienkalender schreiben, der dem
  Partner gehört. Nicht `calendar` (zu weit).
- **Zielkalender je Person und Ort** (`CalendarTarget`, `placeKey`
  `p:<Projekt>` bzw. `t:<Topic>`): Jede Person wählt unter **Einstellungen →
  Kalender** aus *ihren* Google-Kalendern mit Schreibrecht
  (`calendarList?minAccessRole=writer`, live geladen) — Schreibrechte hängen
  am verbundenen Konto; ein gemeinsamer Familienkalender ist bei beiden
  wählbar. Am Topic gilt sonst die Wahl des Projekts. Nur sichtbare Orte
  (`listVisibleProjects`), nur Kalender aus der eigenen Liste.
- **Eintragen** (`insertGoogleEvent`, Server Action aus dem Dialog): Leserecht
  an der Notiz (eigener Kalender), Zielkalender des Ortes, `POST
  calendars/<id>/events` ganztägig (`date`, exklusives Ende) bzw. mit
  `dateTime` + `timeZone: Europe/Berlin`, Beschreibung, `source` = Link zur
  Notiz. Der zurückgegebene `htmlLink` (nur Google-Adressen) und die
  Termin-Id landen im Merker (`GOOGLE`).
- **Token**: Access-Token wird vor Ablauf (60 s Puffer) bzw. nach einem 401
  einmal erneuert; `invalid_grant` → Verbindung **„getrennt“** (`REVOKED`,
  „Neu verbinden“). **Trennen** widerruft das Refresh-Token bei Google
  (`oauth2.googleapis.com/revoke`) und löscht Verbindung und Zielkalender —
  auch wenn Google nicht erreichbar ist (dann mit Hinweis).
- **Ausgehend** nur an feste Adressen (`GOOGLE_HOSTS`): `oauth2.googleapis.com`
  (Token, Widerruf), `www.googleapis.com/calendar/v3`; `accounts.google.com`
  nur als Weiterleitung im Browser. Zeitlimit 10 s, `redirect: "error"`, kein
  beliebiger URL-Abruf. CSP unverändert (`form-action` kennt
  `accounts.google.com` schon von der Anmeldung; verbunden wird per Link).
- **Fehlerbilder** (`client.ts`, `GoogleError.kind`, verständlich mit
  Verweis auf die Doku): API nicht aktiviert (`accessNotConfigured`/
  `SERVICE_DISABLED`), Bereich fehlt, Zugriff abgelehnt (auch: Testnutzer
  fehlt), falsche Zugangsdaten, Kalender weg bzw. ohne Schreibrecht,
  Netzwerk. `redirect_uri_mismatch` zeigt Google selbst auf seiner Seite
  (die App bekommt keinen Rücksprung) — Abhilfe in der Doku.

**Datenmodell** (Migration `20261204120000_kalender_google`, rein
ergänzend): `CalendarConnection` (je Nutzer, Tokens verschlüsselt, Status,
Konto-Adresse), `CalendarTarget`, `CalendarOAuthState`.

**Testbar ohne Google** (`scripts/google-calendar-fake.mjs`): lokaler
Schein-Server für Zustimmung, Token (mit PKCE-Prüfung), Widerruf,
Kalenderliste und Termine. Die App nutzt ihn nur, wenn
`GOOGLE_CALENDAR_TEST_BASE_URL=http://127.0.0.1:<port>` gesetzt ist **und**
die Datenbank auf `_e2e`/`_test` endet (`testBaseUrl`) — im Produktivstack
wirkungslos; dann gelten Platzhalter-Zugangsdaten. `scripts/e2e.mjs` startet
ihn auf einem freien Port. Tests: `tests/db/google-calendar.db.test.ts`
(Schalter, state/PKCE, Verschlüsselung, Zielkalender, Eintragen, Erneuern,
Widerruf, Fehlerbilder, Trennen), `e2e/kalender.spec.ts` (`@pflicht`).
**Nicht geprüft** (geht nur mit echtem Google-Konto): Zustimmungsbildschirm,
Testnutzer, Weiterleitungs-URI, echte Fehlertexte von Google, Verhalten der
Kalender-Apps beim vorausgefüllten Link.
