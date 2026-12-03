# Aufgaben

Aufgaben schreibst du direkt in deine Notizen: Jede Zeile wie `- [ ] Milch kaufen` ist eine Aufgabe. Die App sammelt sie für dich im Reiter **Aufgaben** und auf der Übersicht. Die Notiz bleibt dabei das Original: Hakst du eine Aufgabe ab, ändert sich genau diese Zeile in der Notiz.

## Eine Aufgabe schreiben

Schreib in einer Notiz eine Zeile, die mit `- [ ] ` beginnt, zum Beispiel:

```
- [ ] Geschenk für Oma besorgen bis Freitag @Bea
- [ ] Steuer machen am 12.3.
- [x] Brot kaufen
```

Im Editor hilft der Knopf **Aufgabenliste** in der Werkzeugleiste. `- [x]` heißt: erledigt. Zeilen in Codeblöcken zählen nicht als Aufgaben.

### Fälligkeit

Steht in der Zeile eine Zeitangabe, wird sie zur **Fälligkeit**: zum Beispiel „morgen“, „bis Freitag“, „am 12.3.“, „12. März“, „in 3 Tagen“, „nächste Woche“ oder „Ende des Monats“, gern auch mit Uhrzeit („Freitag 15 Uhr“).

Relative Angaben wie „morgen“ gelten ab dem Zeitpunkt, an dem du die Zeile geschrieben hast. Ein „morgen“ von vorgestern ist also gestern gewesen, und die Aufgabe steht dann unter **Überfällig**. Die App erkennt nur eindeutige Angaben. „Morgens“, „Guten Morgen“ oder Vergangenes wie „letzten Montag“ werden nicht zur Fälligkeit. „Um 3 Uhr“ ohne „nachmittags“ ist mehrdeutig, dann gilt nur der Tag.

### Zuständig: @Name

Schreib `@` und einen Namen in die Zeile, zum Beispiel `@Bea`. Gehört genau eine Person dieses Projekts oder Topics zu dem Namen, ist sie zuständig. Verglichen wird mit dem Anzeigenamen, seinem ersten Wort und dem Teil der E-Mail-Adresse vor dem @. Passt der Name auf niemanden oder auf mehrere, bleibt die Aufgabe ohne Zuständige. Wer zuständig ist, kann sich erinnern lassen (siehe [Erinnerungen](17-erinnerungen.md)).

Damit du nicht raten musst, hilft der Notiz-Editor: Tippst du `@`, erscheint eine Liste mit den Personen dieses Projekts oder Topics. Tipp weiter, um sie einzugrenzen, zum Beispiel `@Be`. Wähl die Person mit den Pfeiltasten und der Eingabetaste oder tipp sie an. Der Editor setzt dann genau den Namen ein, den die App eindeutig zuordnen kann. Esc schließt die Liste. Im Feld **Neue Aufgabe** gibt es die Liste nicht, dort schreibst du den Namen selbst.

## Der Reiter Aufgaben

In jedem Projekt und Topic gibt es den Reiter **Aufgaben** gleich nach **Notizen**. Im Projekt siehst du die Aufgaben des Projekts und aller Topics, die du sehen darfst. Im Topic siehst du nur die Aufgaben dieses Topics.

Die offenen Aufgaben stehen nach Fälligkeit geordnet in Gruppen: **Überfällig** (rot), **Heute**, **Nächste 7 Tage**, **Später** und **Ohne Datum**. **Nächste 7 Tage** reicht von morgen bis heute in einer Woche, egal welcher Wochentag gerade ist. Am Sonntag steht eine Aufgabe für Montag also dort und nicht unter **Später**. Oben wählst du:

- **Alle** oder **Meine**: Bei „Meine“ siehst du nur Aufgaben, bei denen du mit @Name zuständig bist.
- **Erledigte zeigen** bzw. **Erledigte ausblenden**.

Ein Tipp auf den Namen der Notiz springt in die Notiz, direkt an die Zeile der Aufgabe.

![Der Reiter „Aufgaben“ eines Projekts mit Gruppen nach Fälligkeit](../../public/hilfe-bilder/aufgaben.png)

## Abhaken

Tipp auf das Kästchen vor der Aufgabe, im Reiter **Aufgaben**, auf der Übersicht oder in der gelesenen Notiz. Die App setzt das Häkchen in der Zeile der Notiz. Ein zweiter Tipp nimmt es wieder weg. Im Editor bleibt es Text: Dort änderst du `[ ]` und `[x]` selbst.

Jedes Abhaken ist eine Änderung der Notiz. Hakst du mehrere Aufgaben kurz nacheinander ab, fasst die App das zu einer Version zusammen, wie beim automatischen Speichern (siehe [Versionen](05-notizen.md#versionen)). Hat jemand die Zeile inzwischen geändert oder gelöscht, hakt die App nichts ab und sagt dir das. Lade die Seite dann neu.

Abhaken darf, wer die Notiz bearbeiten darf. Mit Leserecht siehst du die Aufgaben, kannst sie aber nicht abhaken.

## Schnell eine Aufgabe anlegen

Oben im Reiter **Aufgaben** steht der Knopf **+ Aufgabe**. Er klappt das Feld **Neue Aufgabe** auf (ist die Liste noch leer, ist es schon offen). Schreib die Aufgabe hinein, gern mit Fälligkeit und @Name, und drück auf **Aufgabe anlegen**. Unter **In Notiz** wählst du, wohin die Zeile kommt:

- **Sammel-Notiz „Aufgaben“**: Die App hängt die Zeile an die Notiz „Aufgaben“ dieses Ortes an. Gibt es sie noch nicht, legt die App sie an.
- Eine bestimmte Notiz: Die Zeile kommt ans Ende dieser Notiz.

## Auf der Übersicht

Ganz oben steht **Heute**: was heute fällig und was überfällig ist, dazu die nächste Aufgabe (siehe [Heute auf der Übersicht](17-erinnerungen.md#heute-auf-der-uebersicht)). Darunter zeigt die Übersicht die nächsten offenen Aufgaben aus allen Projekten und Topics, die du sehen darfst, ohne die schon unter **Heute** genannten. Deine eigenen stehen oben, darin die fälligen zuerst.

## Mit KI-Assistenten

Ein verbundener KI-Assistent kann Aufgaben auflisten, anlegen und abhaken, mit denselben Rechten wie dein API-Key (siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md)).

## Typische Stolpersteine

- **„Meine Zeile erscheint nicht als Aufgabe.“** Sie muss genau mit `- [ ] ` beginnen: Bindestrich, Leerzeichen, eckige Klammern mit Leerzeichen dazwischen, Leerzeichen. Zeilen in Codeblöcken zählen nicht.
- **„Die Fälligkeit stimmt nicht.“** Relative Angaben wie „morgen“ gelten ab dem Zeitpunkt, an dem du die Zeile geschrieben hast. Schreib im Zweifel ein Datum wie „am 12.3.“.
- **„@Ben wird nicht zugeordnet.“** Ben muss an diesem Ort Mitglied sein, und der Name muss eindeutig sein. Passt er auf zwei Personen, nimm den Teil der E-Mail-Adresse vor dem @.
- **„Ich kann nicht abhaken.“** Du darfst die Notiz nur lesen, oder die Zeile wurde inzwischen geändert. Lade die Seite neu.
- **„Erledigtes ist verschwunden.“** Erledigte Aufgaben sind ausgeblendet. Drück auf **Erledigte zeigen**.
