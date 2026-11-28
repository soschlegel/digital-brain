# Grafiken

Unter **Grafiken** legst du Diagramme und Zeichnungen ab. Es gibt zwei Arten: Mermaid, bei dem du ein Diagramm als Text beschreibst, und Excalidraw, bei dem du frei zeichnest.

## Was passt wann?

| Art | Gut für | So arbeitest du |
|---|---|---|
| **Mermaid (Text)** | Abläufe, Abfolgen, Zeitpläne, Mindmaps | Du schreibst ein paar Zeilen, rechts siehst du das Bild. |
| **Excalidraw (Zeichnung)** | Skizzen, Grundrisse, Ideen, alles Freie | Du zeichnest mit der Maus oder dem Finger. |

## Eine Grafik anlegen

1. Öffne ein Projekt oder Topic und dann den Reiter **Grafiken**.
2. Gib im Feld **Neue Grafik** einen Titel ein und wähl die Art.
3. Bei Mermaid wählst du eine **Vorlage**: **Ablauf**, **Sequenz**, **ER-Diagramm**, **Mindmap**, **Gantt** oder **Zustände**. Sie ist ein Startpunkt, den du anpasst.
4. Drück auf **Grafik anlegen**.

In der Übersicht erscheint jede Grafik als Karte mit Vorschaubild. Ein Klick öffnet sie. Unter **Bearbeiten** auf der Karte kannst du sie **Umbenennen**, **Verschieben** oder **Löschen**.

## Mermaid

Links steht der Text, rechts das fertige Bild. Das Bild aktualisiert sich kurz nach jeder Eingabe. Ein einfaches Beispiel:

```
flowchart LR
  Idee --> Plan --> Umsetzung
```

Steckt ein Fehler im Text, steht darüber **Syntaxfehler** mit einer Erklärung. Darunter siehst du weiter die letzte gültige Vorschau. Am Handy stehen Text und Bild untereinander.

Über **Vorlage einfügen …** kannst du jederzeit eine andere Vorlage laden. Ist schon Text da, fragt die App vorher nach, bevor sie ihn ersetzt.

Wichtig: Mermaid speichert **nicht** von selbst. Drück auf **Speichern** (oder Strg+S). Verlässt du die Seite mit ungespeicherten Änderungen, warnt dich der Browser.

Mit **Export SVG** und **Export PNG** lädst du das Bild auf dein Gerät. SVG bleibt bei jeder Größe scharf, PNG ist ein normales Bild.

Mermaid-Diagramme kannst du auch direkt in Notizen schreiben (siehe [Notizen](05-notizen.md#diagramme-im-text)).

## Excalidraw

Excalidraw ist eine Zeichenfläche mit Formen, Pfeilen, Text und Freihand. Die Werkzeuge findest du am Rand der Fläche.

Excalidraw speichert von selbst, etwa zwei Sekunden nach deiner letzten Änderung. Der Stand steht neben den Knöpfen, zum Beispiel **Gespeichert (Version 3)**. Mit **Speichern** legst du bewusst eine feste Version an. **Export PNG** und **Export SVG** liefern die Zeichnung als Bild.

Am Handy hilft dir **Vollbild**: Die Zeichenfläche füllt dann die ganze Seite. **Vollbild beenden** bringt dich zurück.

## Versionen

Jede Grafik behält ihre früheren Stände. Unter **Versionen** auf der Grafik siehst du die Liste. Du kannst eine alte Version ansehen, ohne etwas zu ändern. Mit **Wiederherstellen** macht die App daraus den aktuellen Stand. Die Zwischenstände bleiben erhalten.

Ändern zwei Leute gleichzeitig dieselbe Grafik, überschreibt die App nichts, sondern zeigt einen Hinweis.

## Die Suche findet Grafiken

Bei Mermaid wird der Text durchsucht, bei Excalidraw die Beschriftungen in der Zeichnung. Auch der Titel zählt. Neue Grafiken sind nach einem kurzen Moment auffindbar. Siehe [Suchen](07-suchen.md).
