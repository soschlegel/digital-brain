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

Links steht der Text (**Quelltext**), rechts das fertige Bild (**Vorschau**). Das Bild aktualisiert sich kurz nach jeder Eingabe. Ein einfaches Beispiel:

```
flowchart LR
  Idee --> Plan --> Umsetzung
```

![Der Mermaid-Editor: links der Quelltext eines Ablaufs, rechts die Vorschau](../../public/hilfe-bilder/grafik-mermaid.png)

Ein paar Bausteine für Abläufe (`flowchart`):

| Du schreibst | Das wird daraus |
|---|---|
| `A[Text]` | Kasten mit Text |
| `B{Frage?}` | Raute für eine Entscheidung |
| `A --> B` | Pfeil von A nach B |
| `A -- ja --> B` | Pfeil mit Beschriftung |
| `flowchart LR` bzw. `flowchart TD` | Ablauf von links nach rechts bzw. von oben nach unten |

Für andere Arten (Sequenz, Gantt, Mindmap …) nimm am besten eine **Vorlage** und ändere sie ab.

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

## Grafiken in Notizen

Eine gespeicherte Grafik verlinkst du in einer Notiz mit **Verweis einfügen** (siehe [Verweise einfügen](05-notizen.md#verweise-einfuegen)). Auf der Seite der Grafik steht dann unter **Verwendet in**, welche Notizen darauf zeigen.

Ein kleines Mermaid-Diagramm kannst du auch direkt in die Notiz schreiben (siehe [Diagramme im Text](05-notizen.md#diagramme-im-text)). Das lohnt sich, wenn das Diagramm nur zu dieser einen Notiz gehört. Eine eigene Grafik lohnt sich, wenn du sie an mehreren Stellen brauchst, Versionen willst oder sie als Bild exportieren möchtest.

## Typische Stolpersteine

- **„Meine Mermaid-Änderung ist weg.“** Mermaid speichert nicht von selbst. Drück auf **Speichern**, bevor du die Seite verlässt.
- **„Syntaxfehler, aber ich sehe den Fehler nicht.“** Häufig fehlt ein Leerzeichen um `-->`, oder ein Text enthält Klammern. Setz solche Texte in Anführungszeichen: `A["Wartung (jährlich)"]`.
- **„Die Zeichnung ist am Handy zu klein.“** Nimm **Vollbild**.
- **„Ich habe etwas Falsches gespeichert.“** Unter **Versionen** holst du jeden früheren Stand zurück.
