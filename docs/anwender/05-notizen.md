# Notizen schreiben

Notizen sind der Kern von Digital Brain: Texte, die du in Ruhe schreibst, formatierst und später wiederfindest. Du schreibst sie in Markdown. Das ist eine einfache Art, Text auszuzeichnen, und der Editor hilft dir dabei.

## Eine Notiz anlegen

1. Öffne ein Projekt oder Topic und dann den Reiter **Notizen**.
2. Drück auf **Neue Notiz**. Den Knopf siehst du nur, wenn du dort bearbeiten darfst.
3. Gib einen **Titel** ein und schreib los.
4. Drück auf **Anlegen**.

Erst mit **Anlegen** entsteht die Notiz. Danach siehst du sie in der Ansicht und kommst mit **Bearbeiten** in den Editor zurück.

Für einen schnellen Gedanken gibt es außerdem die Schnellnotiz auf der Übersicht (siehe [Erste Schritte](01-erste-schritte.md#die-uebersicht)).

## Der Editor

Oben im Editor steht eine Werkzeugleiste. Sie fügt für dich die Markdown-Zeichen ein, zum Beispiel für **Fett**, **Kursiv**, **Überschrift 1** bis **3**, **Aufzählung**, **Nummerierte Liste**, **Aufgabenliste**, **Zitat**, **Link**, **Codeblock**, **Tabelle** und **Trennlinie**. Markierst du Text und drückst den Knopf noch einmal, nimmst du die Formatierung wieder weg.

Diese Tastenkürzel helfen:

| Kürzel | Wirkung |
|---|---|
| Strg+B | Fett |
| Strg+I | Kursiv |
| Strg+E | Als Code |
| Strg+K | Link einfügen |
| Strg+S | Fest speichern |

Mit der Eingabetaste setzt der Editor Listen und Zitate automatisch fort. Mit Tab rückst du einen Listenpunkt ein, mit Umschalt+Tab wieder aus.

### Drei Ansichten

Rechts über dem Text wählst du die Ansicht:

- **Text:** Nur der Quelltext.
- **Geteilt:** Text und Vorschau nebeneinander. Beim Scrollen läuft die Vorschau mit.
- **Vorschau:** So sieht die fertige Notiz aus.

Auf schmalen Bildschirmen, zum Beispiel am Handy, gibt es **Geteilt** nicht. Dort wechselst du zwischen **Text** und **Vorschau**. Der Knopf **Vollbild** macht den Editor so groß wie die Seite. Unter dem Text zeigt die App Wort- und Zeichenzahl.

> **Tipp:** Kommst du mit der Tastatur in den Editor hinein, aber nicht mehr heraus, drück Esc und danach Tab.

## Automatisch speichern

Du musst nicht ans Speichern denken. Beim Bearbeiten speichert der Editor von selbst, etwa zwei Sekunden nachdem du aufgehört hast zu tippen. Das passiert auch, wenn du die Seite verlässt. Neben dem Text steht der Stand:

- **Gespeichert · Version 3** heißt: alles ist gesichert.
- **Nicht gespeichert** oder **Speichert …** heißt: es läuft gerade.
- **Offline — wird gespeichert, sobald die Verbindung zurück ist** heißt: Du hast gerade kein Netz. Die Notiz bleibt im Fenster stehen und wird nachgeholt. Schließ das Fenster bis dahin nicht.

Mit **Speichern** (oder Strg+S) legst du bewusst eine feste Version an. Mit **Schließen** speicherst du, was noch aussteht, und gehst zurück zur Ansicht.

Wolltest du die Seite verlassen und es ist noch etwas nicht gespeichert, warnt dich der Browser.

### Wenn jemand anderes dieselbe Notiz ändert

Wird die Notiz währenddessen woanders geändert, zum Beispiel von einer Kollegin oder von deinem Handy, hält das automatische Speichern an. Es wird nichts überschrieben. Du siehst einen Hinweis und hast zwei Möglichkeiten:

- **Neu laden (verwirft deinen Stand)** holt die neue Fassung.
- **Meinen Stand als Kopie sichern** legt deinen Text als neue Notiz mit dem Zusatz „(Kopie)“ ab. Dann geht nichts verloren.

## Versionen

Digital Brain hebt frühere Stände deiner Notiz auf. Über den Knopf **Versionen** auf der Notiz siehst du die Liste. Mit einem Klick auf einen Eintrag siehst du den alten Text. Mit **Diese Version wiederherstellen** machst du daraus eine neue Version. Die jüngere Fassung bleibt dabei erhalten, nichts geht verloren.

Damit die Liste nicht überläuft, fasst die App automatische Stände zusammen: Speichert der Editor innerhalb von zehn Minuten mehrmals von selbst, entsteht daraus eine einzige Version. Sie ist in der Liste mit **automatisch** markiert. Feste Versionen, also nach **Speichern**, bleiben einzeln erhalten.

## Bilder und Dateien einfügen

Du kannst Bilder und Dateien direkt in die Notiz legen:

- Ein Bild aus der Zwischenablage einfügen (Strg+V), zum Beispiel einen Screenshot.
- Dateien mit der Maus in den Text ziehen.
- Auf **Bild/Datei** drücken und eine Datei wählen.

Die Datei wird hochgeladen und landet im selben Projekt oder Topic im Ordner **Notizen-Anhänge** (siehe [Dateien](06-dateien.md)). In der Notiz erscheint sie als Bild oder als Link. Bilder wie Fotos und Screenshots werden eingebettet, andere Dateien wie PDFs als Link. Während des Hochladens steht ein Platzhalter im Text.

Löschst oder verschiebst du später die Notiz, bleiben die Dateien liegen. Du kannst sie unter **Dateien** von Hand aufräumen.

## Andere Notizen verlinken

Drück auf **Notiz verlinken**, tipp ein paar Buchstaben des Titels und wähl die Notiz aus. Der Editor setzt einen fertigen Link in den Text. Du findest nur Notizen, die du lesen darfst.

## Diagramme im Text

Einen Ablauf, eine Abfolge oder einen Plan kannst du als Text beschreiben, und die Notiz zeigt daraus ein Bild. Dafür schreibst du einen Codeblock, der mit `mermaid` beginnt:

````
```mermaid
flowchart LR
  Idee --> Notiz --> Fertig
```
````

In der Vorschau und in der fertigen Notiz erscheint daraus ein Diagramm. Steckt ein Fehler im Text, zeigt die Notiz eine Meldung. Der Rest der Seite bleibt heil. Mehr über Diagramme steht unter [Grafiken](08-grafiken.md).

Auch Codeblöcke ohne `mermaid` werden hübsch hervorgehoben, wenn du die Sprache angibst, zum Beispiel ```` ```python ````.

## Verschieben und Löschen

Unten auf der Notiz kannst du sie in ein anderes Topic desselben Projekts **Verschieben** oder mit **Notiz löschen** entfernen. Löschen nimmt alle Versionen mit und lässt sich nicht rückgängig machen. Die App fragt vorher nach.

## Findet die Suche meine Notiz?

Nach dem Speichern dauert es einen kurzen Moment, bis die Notiz in der Suche auftaucht. Auf der Notiz steht bei **Suchindex** der Stand. Steht dort etwas anderes als **indexiert**, hilft meist **Neu indexieren**. Mehr dazu unter [Suchen](07-suchen.md).
