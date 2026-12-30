# Erstauswertung ohne KI

Zu jedem PDF, jeder anderen Datei mit Text und jedem abgerufenen Link wertet die App den Inhalt selbst aus: Sie zeigt einen kurzen Auszug mit Stichworten, die wichtigsten Eckdaten, erkannte Termine, Geldbeträge und Kontonummern (IBAN). Das geht ohne Sprachmodell, überall und immer. Gescannte PDFs und Fotos liest die App dafür vorher mit einer Texterkennung.

## Was du siehst

Auf der Seite einer Datei oder eines Links stehen zwei Abschnitte:

- **Kurzfassung** mit dem Hinweis **regelbasiert, ohne KI**: die ersten aussagekräftigen Sätze des Textes und ein paar kennzeichnende Begriffe. Ein Klick auf ein Stichwort sucht danach.
- **Erstauswertung** mit dem Hinweis **ohne KI**: Eckdaten, erkannte Beträge und IBANs sowie erkannte Termine.

Nach dem Hochladen oder Abrufen dauert es einen Moment, bis beides erscheint. Ändert sich der Inhalt (neue Version, neuer Abruf), wertet die App neu aus.

> **Gut zu wissen:** Ist an einem Ort eine KI eingeschaltet (siehe [KI-Auswertung](18-ki-auswertung.md#kurzfassung-und-stichworte)), zeigt der Abschnitt **Kurzfassung** die Fassung des Sprachmodells. Die regelbasierte bleibt im Hintergrund und erscheint wieder, wenn du die KI-Kurzfassung löschst.

## Eckdaten

| Bei | Eckdaten |
|---|---|
| PDF | Titel und Autor aus dem Dokument, Seitenzahl, Erstelldatum, Sprache, Lesedauer |
| andere Dateien mit Text | Sprache, Lesedauer |
| Link | Website, Datum der Veröffentlichung, Sprache, Lesedauer |

Was die Datei oder die Seite nicht angibt, fehlt einfach. Die Sprache erkennt die App für Deutsch und Englisch auch selbst. Die Lesedauer ist grob geschätzt.

Website und Veröffentlichungsdatum eines Links kennt die App erst, wenn die Zielseite abgerufen wurde (siehe [Notizen](05-notizen.md#links-sammeln)). Bei älteren Links hilft **Neu abrufen**.

## Kurzauszug und Stichworte

Der Kurzauszug besteht aus den ersten ganzen Sätzen, die nach Inhalt aussehen. Überschriften, Listen, Kopfzeilen, Adressen und Hinweise wie zu Cookies lässt die App aus. Die Stichworte sind Wörter, die im Text oft vorkommen und ihn kennzeichnen. Beides ist eine schnelle Orientierung und kann daneben liegen.

## Termine, Beträge und IBANs

Steht im Text ein ausdrückliches Datum, zum Beispiel „am 12.01. um 18 Uhr“ oder „zahlbar bis 15. Dezember“, erscheint es unter **Termin erkannt** bzw. **Frist erkannt**. Mit **In den Kalender** trägst du es nach Bestätigung ein, genau wie bei Notizen (siehe [Termine und Kalender](16-termine-und-kalender.md)). **Kein Termin** blendet den Vorschlag für alle aus; das darf, wer bearbeiten darf. Angaben wie „morgen“ oder „Freitag“ übernimmt die App aus Dokumenten nicht, weil unklar ist, von welchem Tag aus sie gemeint sind. Ist am Ort ein KI-Modell mit **Termine und Aufgaben vorschlagen** eingeschaltet, ergänzt es solche Angaben und schlägt Aufgaben vor; diese Einträge tragen den Hinweis **KI-Vorschlag** (siehe [KI-Auswertung](18-ki-auswertung.md#termine-und-aufgaben-vorschlagen)).

Geldbeträge mit Währung (etwa „84,50 €“ oder „EUR 1.200,00“) und IBANs hebt die App farbig hervor. Eine IBAN erscheint nur, wenn ihre Prüfziffer stimmt.

Bei sehr langen Texten (über 150.000 Zeichen, grob 60 Seiten) schaut die App für Kurzauszug, Termine, Beträge und IBANs nur den Anfang an. Das steht dann dabei. Bei älteren Dateien erscheint der Hinweis erst nach **Neu indexieren**.

## Texterkennung

Ein gescanntes PDF hat oft keinen Text, nur Bilder der Seiten. Dasselbe gilt für Fotos. Die App liest solche Dateien selbst, auf Deutsch und Englisch, direkt auf dem Server und ohne KI. Der erkannte Text kommt in die Suche und in die Erstauswertung.

- Während sie läuft, steht unter **Erstauswertung** „Texterkennung läuft …“. Das kann je Seite eine Weile dauern, weil immer nur eine Datei gleichzeitig gelesen wird. Fällt der Server dabei aus, macht die App nach dem Neustart von selbst weiter.
- Danach steht dort, wie viele Seiten gelesen wurden. Lange Scans liest die App nur bis zu einer Seitengrenze. Fehlen deshalb Seiten, steht das dabei, etwa „Nur 20 von 35 Seiten ohne Text wurden gelesen“. Ließen sich Seiten nicht lesen, stehen ihre Anzahl und die ersten davon dort. Die übrigen Seiten liest die App trotzdem.
- Sind in einem PDF nur einzelne Seiten eingescannt, liest die App diese Seiten nicht. Dann steht dort zum Beispiel „3 Seiten ohne Text wurden nicht gelesen (eingescannt oder leer)“.
- TIFF-Dateien, etwa vom Scanner oder Fax, liest sie wie Fotos, auch mit mehreren Seiten und bis zur selben Seitengrenze wie bei PDFs. Eine Vorschau gibt es dafür nicht. Hast du eine TIFF-Datei schon vor dem 30.12.2026 hochgeladen, stößt **Neu indexieren** im Menü **Mehr** das Lesen an. Steht dort „Diese Art von TIFF wird nicht unterstützt“, speichere das Bild in einem anderen Format, zum Beispiel als PNG oder PDF, und lade es neu hoch.
- Bilder über 20 MB und Formate wie HEIC liest sie nicht. Dann steht dort „Nicht gelesen“ mit dem Grund.
- Steht dort „Texterkennung fehlgeschlagen“ oder ließ sich keine einzige Seite lesen, zum Beispiel weil es zu lange dauerte, startet **Erneut lesen** sie mit derselben Datei noch einmal (Bearbeitungsrecht nötig, nicht im Archiv). Der Knopf fehlt, solange die Datei schon gelesen wird oder die Texterkennung ausgeschaltet ist. Klappt es wieder nicht, ist die Datei wahrscheinlich beschädigt. Lade sie dann als **Neue Version** neu hoch.
- Auf Fotos ohne Schrift findet sie nichts; dann steht „kein Text erkannt“, ohne den Knopf **Erneut lesen**.

Ob die Texterkennung eingeschaltet ist, legt ein Admin fest (siehe [Für Admins](14-fuer-admins.md#texterkennung)). Erkannter Text kann Lesefehler enthalten, besonders bei schlechten Scans oder Handschrift.

Findet die Texterkennung nichts oder ist sie ausgeschaltet, kann an Orten mit **Scans und Fotos lesen** ein KI-Modell mit Bildverständnis die Datei lesen. Dann steht dort „Text per KI gelesen“ statt „regelbasiert ohne KI“, und mit Bearbeitungsrecht kannst du eine Datei mit **Mit KI lesen** auch selbst neu lesen lassen (siehe [KI-Auswertung](18-ki-auswertung.md#scans-und-fotos-lesen)).
