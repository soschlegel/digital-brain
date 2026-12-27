# Wiedervorlage („Später wieder zeigen“)

**Zweck:** Eine Notiz, einen Link oder eine Datei für sich selbst „weglegen“ und an
einem Tag wiedersehen („in 3 Monaten“, „ab Februar“). Ab dem Tag steht der
Eintrag auf der Übersicht unter **Wieder da**, auf Wunsch kommt eine
Mitteilung. Es ist **keine Aufgabe und kein Termin**: kein Zähler, nie
überfällig, nicht in „Heute“, Aufgabenlisten, Terminvorschlägen, iCal oder
Google-Kalender.

Code: `lib/resurface/` (`when.ts` Tage und Eingaben, rein; `service.ts`
Dienste; `notify.ts` Mitteilung; `message.ts` Text, rein), Oberfläche
`components/resurface/`, Actions `app/(app)/resurface-actions.ts`, MCP
`mcp/tools/resurface.ts`.

## Datenmodell

Tabelle **Resurface** (Migration `20270104100000_wiedervorlage`, rein
ergänzend): `userId` (Kaskade am Nutzer), `sourceType` (`NOTE` |
`BOOKMARK` | `FILE`, Enum `ChunkSourceType`), `sourceId`, `showFrom` (DATE,
Kalendertag Europe/Berlin), `notify`, `createdAt`, `updatedAt`; eindeutig je
(`userId`, `sourceType`, `sourceId`), Indizes (`userId`, `showFrom`) und
(`sourceType`, `sourceId`).

- **Persönlich:** je Person und Quelle eine Zeile — zwei Leute können
  denselben Eintrag zu verschiedenen Zeiten wiedersehen; niemand sieht die
  Wiedervorlage eines anderen.
- **Ohne Ort an der Zeile** (anders als `SourceTag`): Das Leserecht wird bei
  jedem Lesen an der Quelle selbst geprüft. Verschieben braucht deshalb
  nichts; landet die Quelle an einem Ort ohne Leserecht, fällt sie aus allen
  Listen und kommt zurück, wenn das Recht zurückkommt. Kein Fremdschlüssel
  auf die Quelle (drei Tabellen): `removeIndex` löscht beim Löschen der
  Quelle die Zeilen aller Personen mit; nach Löschen eines Projekts oder
  Topics räumt `maintenance.cleanup` Zeilen ohne Quelle ab (Feld
  `resurface` im Ergebnis).
- **Kein „erledigt“-Feld** (Abweichung vom Entwurf `doneAt/dismissedAt`):
  „Gesehen“ löscht die Zeile. Ein späteres Setzen fängt neu an; ein
  Zustand „gesehen“ hätte nichts mehr angezeigt und nur Daten gesammelt.
- **Dateien** kamen später dazu, ohne Migration: Der Enum kannte `FILE`
  schon. Welche Arten gelten, steht in `RESURFACE_SOURCE_TYPES` und fürs
  Aufräumen in `RESURFACE_TYPES` (`lib/maintenance/cleanup.ts`). Titel ist
  der Dateiname. Eine Datei lässt sich nicht einzeln archivieren; `archived`
  kommt bei ihr nur vom Projekt oder Topic. Grafiken und Repos haben keine
  Wiedervorlage.

## Tage und Eingaben (`when.ts`)

- **Schnellwahl:** morgen, in 1 Woche, in 1 Monat, in 3 Monaten, in 6
  Monaten, in 1 Jahr (Monate über `addMonths`, Monatsende begrenzt).
- **Freie Eingabe:** zuerst eigene Muster — ganzer Monat („ab Februar“,
  „Anfang März“, „im Mai 2028“ → 1. des nächsten solchen Monats nach heute),
  Jahreszeit („nächsten Sommer“ → 1.6.; meteorologisch 1.3./1.6./1.9./1.12.),
  „in 2 Jahren“, „in einem halben Jahr“, „nächstes Jahr“ (1.1.), „nächsten
  Monat“ (1. des Monats). Danach die vorhandene Erkennung `lib/dates/parse`
  („morgen“, „in 3 Monaten“, „15.3.“, „12. März 2027“, „nächste Woche“,
  Wochentage, ISO). Sie muss die **ganze** Eingabe abdecken (Füllwörter wie
  „ab“, „am“ ausgenommen), eine Uhrzeit wird ignoriert. Sonst klare Meldung
  statt geratenem Tag.
- Erlaubt: heute bis 10 Jahre voraus. Vergangenes → „liegt in der
  Vergangenheit“; ein Datum ohne Jahr kurz zuvor (das `lib/dates` bewusst
  nicht erkennt) → Hinweis, das Jahr anzugeben.

## Rechte

Alles über `lib/access`:

- Setzen, Ändern, Entfernen, „Gesehen“ und Lesen der eigenen Wiedervorlage:
  **VIEWER** an der Quelle (`requireContentRole(…, "VIEWER")`), auch im
  archivierten Projekt — es ist ein eigener Merker und ändert nichts am Ort
  (deshalb ohne `changes`). Unbekannt/unsichtbar → „nicht gefunden“.
- Listen (`listResurfacing`): eigene Zeilen, Quellen mit `readableWhere`
  **in der Abfrage** — kein Titel aus Orten ohne Leserecht, auch nicht über
  Key-Scopes. Die Zeile bleibt dabei liegen (Rechte können zurückkommen).
- Etiketten der Listen (`myResurfaceOfSources`): eigene Zeilen zu Quellen,
  die die Liste schon nach Leserecht gefiltert hat; keine eigene Prüfung,
  deshalb nur dort aufrufen.
- Immer nur die Zeilen des Akteurs (`userId`); es gibt keinen Weg, fremde
  Wiedervorlagen zu lesen.
- AuditLog `resurface.set` (Tag, Mitteilung), `resurface.clear`,
  `resurface.seen`. Keine Inhaltsversion, kein Echtzeit-Ereignis (persönlich).

## Oberfläche

- **Setzen:** Detailseite von Notiz, Link und Datei, Menü **Mehr** → Abschnitt
  **Später wieder zeigen** (der schlanke Kopf bleibt unverändert):
  Schnellwahl als Knöpfe (ein Tipp setzt), Haken **Am Tag auch als
  Mitteilung** (Standard aus), Feld für freie Eingabe mit **Setzen**. Ein
  unsichtbarer erster Absende-Knopf sorgt dafür, dass Enter im Feld das
  Getippte setzt und nicht die erste Schnellwahl. Kein Autofokus (am Handy
  sonst ungefragt die Tastatur). Nach dem Setzen schließt sich das Menü, der
  Fokus geht auf **Mehr** zurück, und unten steht „Wieder ab 1.2.2027.“
  ([Meldung](oberflaeche.md#meldungen)); ebenso bei **Später**. Bei einem
  Fehler bleibt es offen.
- **Etikett** am Eintrag (`ResurfaceBadge`): „Wieder ab 1.2.2027“ bzw.
  „Wieder da seit 1.2.2027“, mit **Ändern** (klappt dasselbe Formular und **Wiedervorlage
  entfernen** auf). Notiz: unter den Stichworten (am Handy unter dem Text);
  Link und Datei: unter den Stichworten.
- **Listen** (Notizen, Links, Dateien, mittlere Spalte der Notizen-Ansicht)
  zeigen ein kleines Etikett (`ResurfaceListBadge`): „ab 1.3.“, ist der Tag
  erreicht „wieder da seit 1.3.“ (`listLabel`; Jahr nur, wenn es nicht das
  laufende ist, das volle Datum im Tooltip). Nur die eigene Wiedervorlage,
  eine Abfrage je Seite (`myResurfaceOfSources`) nach dem Laden der Liste:
  Filter, Reihenfolge, Zählung und Blättern bleiben unberührt. Kein Knopf;
  ändern lässt sie sich am Eintrag.
- **Übersicht, Abschnitt „Wieder da“** (`ResurfaceSection`, Anker
  `#wieder-da`, über „Zuletzt geändert“, am Handy direkt unter der Schnellnotiz): nur wenn es Fälliges gibt (`showFrom` ≤
  heute), neueste Wiedervorlage zuerst, je Zeile Symbol der Art (Bilddateien mit Bildsymbol), Titel (Link in
  die App), Ort mit Farbpunkt, „seit heute/gestern/3 Tagen/1.2.2027“ (in der
  ruhigen Startansicht „seit 1.2.“ statt „seit 3 Tagen“),
  **Gesehen** (löscht) und **Später** (Menü mit Schnellwahl und Feld, die
  Wahl der Mitteilung bleibt). Höchstens 5 sichtbar, der Rest hinter „n
  weitere“. Kein Zähler, keine Kachel, nicht in „Heute“, nicht in der
  Aufgabenliste, nicht im Navigationszähler.
- **Fokus nach „Gesehen“ und „Später“** (`ResurfaceItemRow`): Die Zeile
  verschwindet samt Knopf; der Fokus geht auf den Titel der nächsten Zeile,
  sonst der vorigen, ohne weitere Zeile auf die Überschrift des Abschnitts.
  Verschwindet „Wieder da“ ganz, auf die nächste Überschrift der Seite. Wer
  schon woanders arbeitet, behält seinen Fokus.
- **Öffnen legt nicht weg** (Entscheidung): Wer nur kurz hineinschaut,
  verlöre den Eintrag sonst versehentlich, und am Handy ist ein Tipp schnell
  passiert. Weg ist er erst mit „Gesehen“ oder „Später“.
- **Ausgeblendete und archivierte Projekte** erscheinen unter „Wieder da“
  trotzdem (anders als „Heute“): Die Person hat sich den Tag ausdrücklich
  gemerkt, und Setzen ist im Archiv erlaubt — sonst käme er nie.

## Mitteilung

Kein eigenes System: Der Erinnerungslauf (`reminders.run`, alle 5 Minuten,
[erinnerungen.md](erinnerungen.md)) ruft je Person mit Push-Abo nach den
Aufgaben `runResurfaceForUser` auf (eigener `try`, ein Fehler der einen Seite
hält die andere nicht auf; Zähler `resurfaced` im Lauf).

- Nur Zeilen mit `notify`, **genau am Tag** `showFrom`, ab der
  **Erinnerungszeit** (in der Ruhezeit verschoben an deren Ende, wie die
  Zusammenfassung) bis Tagesende; nie in der Ruhezeit. Verpasst → keine
  spätere Mitteilung (der Eintrag steht unter „Wieder da“).
- Rechte zum Zeitpunkt des Sendens (über `listResurfacing`); keine
  Mitteilung aus ausgeblendeten/archivierten Projekten (`quietProjectIds`)
  und aus Orten mit „Hier nicht erinnern“.
- **Genau einmal:** Vermerk in `ReminderSent` (Anlass `RESURFACE`, Schlüssel
  `<Art>:<Id>|<Tag>`) vor dem Senden in einer Transaktion; vorübergehender
  Fehler ohne Zustellung nimmt die Vermerke zurück. „Später“ auf einen
  anderen Tag = neuer Schlüssel = an dem Tag wieder eine Mitteilung.
- Text (`composeResurfaceMessage`): einzeln „Wieder da: <Titel>“, „Notiz ·
  Projekt › Topic“ (bzw. „Link“, „Datei“), Ziel der Eintrag; mehrere gebündelt „Wieder da: 3
  Einträge“ mit bis zu 4 Zeilen, Ziel `/#wieder-da`. Ohne „Inhalt in der
  Mitteilung zeigen“: „Digital Brain“ / „Ein Eintrag ist wieder da.“
- Eigene Mitteilung neben der Aufgaben-Zusammenfassung (nicht gebündelt):
  die Planung der Aufgaben (`planReminders`) bleibt unverändert.
- Gewählt wurde der Haken je Eintrag statt einer allgemeinen Einstellung:
  Der Wunsch ist „auf Wunsch als Mitteilung“, oft reicht die Übersicht.

## MCP

- `get_note`, `get_link`, `get_file`: Zeile `resurface (yours only): …` und Feld
  `resurface` (`date`, `due`, `notify` oder `null`) — nur die des Key-Nutzers.
- `list_resurfacing` (lesen): `which` `due` (Standard, neueste zuerst) oder
  `all` (die nächste zuerst), geblättert; Titel in Daten-Markierung.
- `set_resurface` (nur bei schreibendem Key, `ctx.allowWrite` — ein reiner
  Lese-Key ändert nichts): `type` `note`|`link`|`file`, `id`, genau eines von
  `date` (JJJJ-MM-TT), `expression` (deutsch, wie die freie Eingabe) oder
  `clear: true`; optional `notify`. Am Ziel genügt Leserecht (Key-Scope
  eingeschlossen). Folge der Regel „Schreibwerkzeuge nur mit Schreibrecht
  irgendwo“: Wer nirgends schreiben darf, setzt Wiedervorlagen nur in der
  App.

## Tests

- `tests/resurface/when.test.ts`: Schnellwahl, Monatsende, Erkennung,
  Monate, Jahreszeiten, Jahre, Meldungen, Tageswechsel Berlin, „seit“, Etikett
  der Listen, Text der Mitteilung.
- `tests/db/resurface.db.test.ts`: Setzen/Ändern/Entfernen je Person ohne
  Version mit Audit, Rechte (Fremde, gesperrtes Topic), Rechteverlust und
  Verschieben (aus- und wieder eingeblendet), Archiv, Löschen und Aufräumen,
  „Wieder da“ mit Gesehen/Später, keine Aufgabe, Mitteilung (Erinnerungszeit,
  Ruhezeit, genau einmal auch über `runReminders`, nicht am Folgetag, neuer
  Tag, Rechte beim Senden, stumm, ausgeblendet, archiviert, gebündelt, ohne
  Inhalt), Dateien (Setzen, Rechte, Verschieben, Archiv, privates Projekt,
  Löschen und Aufräumen, Mitteilung), Etiketten der Listen (nur eigene,
  Liste und Zählung gleich), MCP (Werkzeuge je Key, Lese-/Schreib-Key, Scopes, fremde
  Wiedervorlagen unsichtbar).
- `e2e/wiedervorlage.spec.ts`: Setzen über „Mehr“ (Menü zu, Meldung, Fokus), Etikett, „Wieder da“ mit
  Gesehen und Später, Datei und Etikett in den Listen, am Handy ohne waagerechten Überlauf.
