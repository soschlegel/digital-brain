# Stichworte

Mit Stichworten hältst du zusammen, was zusammengehört, auch wenn es in verschiedenen Projekten und Topics liegt. Ein Tipp auf ein Stichwort wie „Beikost“ zeigt alle Notizen, Links und Dateien dazu auf einer Seite.

## Stichworte vergeben

Unter dem Titel einer Notiz (am Handy unter dem Text), unter der Beschreibung eines Links und unter dem Namen einer Datei stehen ihre Stichworte als kleine Etiketten. Darfst du dort schreiben, steht daneben **+ Stichwort**:

1. Tipp auf **+ Stichwort**.
2. Darunter erscheinen die Stichworte, die du schon verwendest, die häufigsten zuerst. Tipp eines an, und es hängt sofort am Eintrag.
3. Ein neues Stichwort tippst du ins Feld und bestätigst mit **Hinzufügen** oder Enter. Beim Tippen schrumpft die Liste der Vorschläge auf passende.
4. **Fertig** schließt die Auswahl.

Am Handy öffnet sich die Tastatur erst, wenn du ins Feld tippst. So siehst du zuerst die Vorschläge.

![Eine Notiz mit den Stichworten „Jahrestermine“ und „Wartung“ unter dem Titel, darunter die geöffnete Auswahl mit Feld und Vorschlägen](../../public/hilfe-bilder/notiz-stichworte.png)

Mit dem **×** neben einem Etikett nimmst du das Stichwort wieder ab. Ein Stichwort zu vergeben oder zu entfernen ist keine neue Version der Notiz.

Ein paar Regeln:

- Groß- und Kleinschreibung spielt keine Rolle: „Beikost“ und „beikost“ sind dasselbe Stichwort. Angezeigt wird die Schreibweise, die zuerst verwendet wurde.
- Ein Stichwort hat höchstens 40 Zeichen, Leerzeichen sind erlaubt („Kita Anmeldung“). Komma, Semikolon und `#` gehen nicht.
- Ein Eintrag trägt höchstens 20 Stichworte.

## Stichworte im Text

Du musst nicht klicken: Schreibst du in eine Notiz `#Beikost`, wird beim Speichern das Stichwort „Beikost“ daraus. Der Text bleibt, wie er ist. Das gilt auch für die Beschreibung eines Links.

Ebenso zählt eine Zeile am Anfang oder Ende der Notiz wie diese:

```
Stichworte: Beikost, Brei, Kita Anmeldung
```

Statt „Stichworte:“ geht auch „Schlagworte:“ oder „Tags:“.

Nicht als Stichwort gelten:

- Überschriften (`# Titel` mit Leerzeichen nach der Raute),
- Zahlen wie `#123`,
- Anker in Adressen wie `seite.html#abschnitt`,
- alles in Code-Blöcken und in `Code`.

Löschst du `#Beikost` wieder aus dem Text, verschwindet auch das Stichwort. Stichworte, die du mit **+ Stichwort** vergeben hast, bleiben dagegen, bis du sie mit **×** abnimmst. Nimmst du ein Stichwort mit **×** ab, das noch als `#wort` im Text steht, kommt es beim nächsten Speichern wieder.

### Vorhandene Angaben übernehmen

Notizen von früher, in denen schon `#wort` steht, bekommen ihre Stichworte beim nächsten Speichern. Wer ein Projekt verwaltet, kann das für alle Notizen und Links auf einmal nachholen: **Einstellungen** des Projekts → **Profil** → **Stichworte aus dem Text übernehmen** → **Übernehmen**. Am Text ändert sich nichts.

## Alles zu einem Stichwort

Tipp auf ein Etikett, und du landest auf der Seite des Stichworts. Dort stehen alle Notizen, Links und Dateien damit, das zuletzt Geänderte zuerst, jeweils mit Projekt und Topic. Mit **Notizen**, **Links** und **Dateien** grenzt du die Liste ein.

![Die Seite des Stichworts „Wartung“ am Handy mit einer Notiz, einem Link und einer Datei aus dem Topic Heizung](../../public/hilfe-bilder/mobil-stichwort.png)

Die Übersicht **Stichworte** zeigt alle deine Stichworte mit ihrer Anzahl. Du findest sie

- auf der Seite **Suche** über **Stichworte ansehen**,
- im **Schnellwechsler** (Strg+K): Tipp „Stichworte“ oder den Anfang eines Stichworts.

> **Gut zu wissen:** Du siehst ein Stichwort nur an Einträgen, die du lesen darfst. Liegt „Beikost“ auch in einem Projekt, zu dem du keinen Zugang hast, zählt die Übersicht diese Einträge nicht mit, und auch der Name taucht nirgends auf.

## In der Suche

Auf der Seite eines Stichworts führt **Darin suchen** zur [Suche](07-suchen.md), die dann nur Einträge mit diesem Stichwort durchsucht. Über dem Suchfeld steht **Nur mit Stichwort** samt Etikett; **Filter entfernen** sucht wieder überall.

Suchst du nach einem Wort, das genau einem Stichwort entspricht, zeigt die Suche oben einen Hinweis mit dem Stichwort und der Anzahl der Einträge.

## Mit KI-Assistenten

Über die [Verbindung zu KI-Assistenten](12-ki-assistenten-verbinden.md) kann ein Assistent Stichworte lesen, danach filtern („Zeig mir alles zu Beikost“) und, wenn der Key schreiben darf, Stichworte vergeben. Auch er sieht nur, was sein Key lesen darf.

## Im Export

Beim [Export](03-projekte-und-topics.md#exportieren) und in der [Sicherung nach GitHub](19-sicherung-nach-github.md) stehen die Stichworte im Kopf jeder Notiz (`tags:`) und in der Linkliste. Die Stichworte von Dateien stehen gesammelt in `dateien.json`, denn die Dateien selbst bleiben unverändert.

## Typische Stolpersteine

- **Kein + Stichwort zu sehen:** Du darfst an diesem Ort nur lesen, oder das Projekt ist archiviert.
- **Ein Stichwort kommt immer wieder:** Es steht noch als `#wort` im Text. Lösch es dort.
- **Eine ältere Notiz fehlt auf der Stichwort-Seite:** Ihr `#wort` wird erst beim nächsten Speichern erkannt, oder ein Verwalter nutzt **Stichworte aus dem Text übernehmen**.
