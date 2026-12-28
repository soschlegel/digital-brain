# Termine in den Kalender

Schreibst du in eine Notiz „Morgen Besuch Eltern“ oder „Freitag 18 Uhr Kino“, erkennt die App den Termin und bietet an, ihn in deinen Kalender zu übernehmen. Eingetragen wird nur, wenn du es bestätigst. Die App rät dabei nicht und nutzt keine KI, sondern feste Regeln.

## Wann die App einen Termin erkennt

Die App sucht im Titel und im Text der Notiz nach Zeitangaben, auch in Aufgaben. Ein `@` brauchst du dafür nicht: Es entscheidet nur, ob eine Aufgabe fällig ist (siehe [Aufgaben](15-aufgaben.md#faelligkeit)). Erkannt werden zum Beispiel:

| Du schreibst | Die App versteht |
|---|---|
| heute, morgen, übermorgen | den Tag |
| Freitag, am Montag, nächsten Mittwoch | den nächsten solchen Tag |
| am 12.3., 12.03.2027, 12. März | das Datum (ohne Jahr das nächste, außer es ist gerade vorbei, siehe unten) |
| in 3 Tagen, in einer Woche, nächste Woche, Ende des Monats | den Tag |
| 15 Uhr, um 15:30, 8 Uhr abends, halb 4 nachmittags | die Uhrzeit |
| von 14 bis 16 Uhr | Beginn und Ende |

„Morgen“ gilt ab dem Zeitpunkt, an dem du die Zeile geschrieben hast, nicht ab heute. Vorbei ist vorbei: Liegt ein Termin in der Vergangenheit, zeigt die App ihn nicht mehr an.

Ein Datum ohne Jahr, das beim Schreiben der Zeile höchstens ein Vierteljahr (90 Tage) zurücklag, ist vorbei und wird kein Termin, statt ins nächste Jahr zu rutschen. „Stand vom 2.12.“, Mitte Dezember geschrieben, ist also ein Rückblick und kein Termin am 2.12. im nächsten Jahr. Dasselbe gilt nach „Stand“, „geklärt“, „erledigt“ oder „abgeschlossen“ direkt vor dem Datum, etwa „geklärt (16.12.)“. Meinst du wirklich das nächste Jahr, schreib es dazu: „am 2.12.2027“. Daten, die weiter zurückliegen, meinen wie bisher das nächste Jahr: „am 12.3.“ im Dezember geschrieben ist der kommende März.

Mehrdeutiges lässt die App weg, etwa „um 3 Uhr“ ohne „nachmittags“ (dann nur der Tag), „morgens“, „Guten Morgen“, „letzten Montag“ oder Versionsnummern wie 1.2.3.

## Der Hinweis in der Notiz

Oben in der gelesenen Notiz steht dann eine schmale Zeile wie **2 Termine erkannt** (bei Fristen **1 Frist erkannt**). Ein Klick darauf klappt die Liste auf: je Termin zum Beispiel **Termin erkannt: Mo, 30.11. · Besuch Eltern** mit dem Knopf **In den Kalender**. Stehen alle schon im Kalender, steht in der Zeile „alle im Kalender“. So bleibt der Text der Notiz oben, und die Termine sind einen Klick entfernt. Bei Aufgaben mit Fälligkeit findest du denselben Knopf auch im Reiter **Aufgaben** und auf der Übersicht.

![Die aufgeklappte Zeile „Termin erkannt“ oben in einer Notiz mit dem Knopf „In den Kalender“](../../public/hilfe-bilder/termin-vorschlag.png)

Ist es kein Termin, drück auf **Kein Termin**. Dann blendet die App den Hinweis für alle aus, die die Notiz sehen. Das darf, wer die Notiz bearbeiten darf.

Dasselbe gibt es für PDFs, andere Dateien mit Text und abgerufene Links: Dort steht die Zeile im Abschnitt **Erstauswertung**. Aus Dokumenten übernimmt die App nur ausdrückliche Daten wie „12.01.“, nicht „morgen“ (siehe [Erstauswertung](23-erstauswertung.md#termine-betraege-und-ibans)).

Ist am Ort ein KI-Modell mit **Termine und Aufgaben vorschlagen** eingeschaltet, stehen in derselben Zeile auch dessen Vorschläge, gekennzeichnet als **KI-Vorschlag** und mit der Textstelle als **Beleg**, dazu erkannte Aufgaben zum Übernehmen (siehe [KI-Auswertung](18-ki-auswertung.md#termine-und-aufgaben-vorschlagen)).

## Termin bestätigen

**In den Kalender** öffnet ein kleines Fenster. Dort kannst du alles ändern: **Titel**, **Datum**, **Uhrzeit** oder **Ganztägig**, **Dauer** und **Beschreibung**. In der Beschreibung steht schon ein Auszug aus der Notiz und ein Link zurück zur Notiz. Dann wählst du einen Weg:

- **In Google Kalender öffnen**: Google Kalender öffnet sich in einem neuen Tab mit dem fertig ausgefüllten Termin, am Handy oft gleich die Kalender-App. Prüf den Termin dort und speichere ihn. Dafür musst du in der App nichts einrichten.
- **.ics herunterladen**: Lädt den Termin als Datei, die jede Kalender-App öffnen kann, zum Beispiel Outlook oder der Kalender am iPhone.

![Das Fenster zum Eintragen eines Termins mit Titel, Datum, Uhrzeit, Dauer und Beschreibung](../../public/hilfe-bilder/termin-dialog.png)

Danach steht im Hinweis **Im Kalender**, zusammen mit dem Weg und dem Namen der Person. So siehst du auch, ob jemand anderes den Termin schon eingetragen hat. Mit **Erneut** trägst du ihn trotzdem noch einmal ein, zum Beispiel in deinen eigenen Kalender.

> **Gut zu wissen:** Beim Google-Link weiß die App nur, dass du ihn geöffnet hast, nicht, ob du dort gespeichert hast.

## Direkt eintragen mit Google

Hat ein Admin das direkte Eintragen eingeschaltet, gibt es unter **Einstellungen** den Reiter **Kalender**. Fehlt der Reiter, ist es auf deiner Installation nicht eingerichtet. Die beiden Wege oben funktionieren trotzdem.

1. **Einstellungen → Kalender → Google-Konto verbinden.** Google fragt, ob Digital Brain deine Kalenderliste sehen und Termine anlegen darf. Bestätige beide Punkte. Das ist unabhängig davon, wie du dich bei Digital Brain anmeldest: Auch wer sich mit GitHub anmeldet, kann hier ein Google-Konto verbinden.
2. Unter **Zielkalender je Ort** wählst du für deine Projekte und Topics einen deiner Kalender und drückst auf **Speichern**. Jede Person wählt für sich, denn Termine landen in den Kalendern ihres eigenen Google-Kontos. Habt ihr einen gemeinsamen Familienkalender, auf den ihr beide schreiben dürft, könnt ihr ihn beide wählen. Wählst du am Topic nichts, gilt die Wahl des Projekts.
3. Im Fenster **Termin eintragen** gibt es dann zusätzlich **Direkt eintragen in „…“**. Der Termin steht sofort im Kalender, und der Hinweis zeigt **Im Kalender · direkt eingetragen** mit einem Link zum Termin.

Ohne Zielkalender für den Ort zeigt das Fenster einen Hinweis mit Link zu den Einstellungen. Mit **Trennen** nimmst du der App den Zugriff wieder weg, auch bei Google. Hast du den Zugriff bei Google selbst entfernt, steht in den Einstellungen „Getrennt“. Dann verbindest du einfach neu.

## Mit KI-Assistenten

Ein verbundener KI-Assistent kann die erkannten Termine einer Notiz lesen und dir einen fertig ausgefüllten Kalender-Link geben. Selbst eintragen kann er nichts: Bestätigen musst immer du.

## Typische Stolpersteine

- **„Die App erkennt meinen Termin nicht.“** Sie nimmt nur eindeutige Angaben. Schreib Tag und Uhrzeit aus, etwa „Freitag 15 Uhr“ oder „am 12.3. um 15:30“.
- **„Ein Datum von neulich ist kein Termin.“** Ein Datum ohne Jahr, das beim Schreiben bis zu 90 Tage zurücklag, gilt als vorbei. Schreib das Jahr dazu, wenn du das nächste Jahr meinst.
- **„Der Termin liegt am falschen Tag.“** „Morgen“ und „Freitag“ gelten ab dem Tag, an dem du die Zeile geschrieben hast. Korrigier das Datum im Fenster, bevor du einträgst.
- **„Der Reiter Kalender fehlt in den Einstellungen.“** Das direkte Eintragen ist auf deiner Installation nicht eingeschaltet. Google-Link und .ics-Datei gehen trotzdem.
- **„Die Verbindung zu Google steht auf getrennt.“** Der Zugriff wurde bei Google entfernt oder ist abgelaufen. Drück auf **Neu verbinden**. Passiert das jede Woche, sag dem Betreiber Bescheid: Dann ist die Google-App noch im Status „Test“.
