# Dateien

Unter **Dateien** legst du alles ab, was keine Notiz ist: PDFs, Fotos, Tabellen, Verträge. Die Dateien liegen in Ordnern, behalten ihre alten Fassungen und lassen sich durchsuchen.

## Dateien hochladen

1. Öffne ein Projekt oder Topic und dann den Reiter **Dateien**.
2. Zieh Dateien in das gestrichelte Feld oder drück auf **Dateien auswählen**. Du kannst mehrere auf einmal wählen.
3. Für jede Datei läuft ein Fortschrittsbalken. Danach steht sie in der Liste.

Unter dem Feld steht, wie groß eine einzelne Datei höchstens sein darf. Die Grenze legt der Betreiber fest. Hochladen darfst du nur, wenn du dort bearbeiten darfst.

## Ordner

Mit Ordnern bringst du Ordnung in die Dateien. Gib im Feld **Neuer Unterordner** einen Namen ein und drück auf **Ordner öffnen**. Der Ordner ist dann geöffnet und leer. Er bleibt erst bestehen, sobald du die erste Datei hineinlegst. Oben zeigt dir ein Pfad, wo du bist. Ein Klick darauf bringt dich zurück.

Eine Besonderheit ist der Ordner **Notizen-Anhänge**. Dort landen Bilder und Dateien, die du in eine Notiz einfügst (siehe [Notizen](05-notizen.md#bilder-und-dateien-einfuegen)).

## Die Datei ansehen

In der Liste siehst du Name, Größe, Version, Datum der letzten Änderung und den Stand des Suchindex. Ein Klick auf den Namen öffnet die Datei. Dort gibt es:

- **Vorschau:** Texte, Markdown, Quellcode, Bilder und PDFs siehst du direkt. Markdown erscheint wie eine Notiz. PDFs zeigt der eingebaute Betrachter (siehe [PDFs ansehen](#pdfs-ansehen)). Für andere Dateitypen gibt es keine Vorschau.
- **Herunterladen:** Holt die Datei auf dein Gerät.
- **Versionen:** Jede frühere Fassung bleibt erhalten und ist einzeln herunterladbar. Mit **Ansehen** zeigt die Vorschau eine ältere Fassung, **Zur aktuellen Version** führt zurück.
- **Ersetzen (neue Version):** Mit **Neue Fassung wählen** lädst du eine neue Fassung hoch. Der Name bleibt, die alte Fassung wird zur früheren Version.
- **Umbenennen**, **Verschieben** (in einen anderen Ordner oder ein anderes Topic desselben Projekts) und **Datei löschen**.

> **Vorsicht:** **Datei löschen** entfernt auch alle Versionen und lässt sich nicht rückgängig machen. Die App fragt vorher nach.

## PDFs ansehen

PDFs öffnet die App in ihrem eigenen Betrachter. Er funktioniert in jedem Browser, auch am Handy und in der installierten App. Oben steht eine Leiste:

- **‹** und **›** blättern eine Seite zurück oder vor. In der Mitte steht, auf welcher Seite du bist, etwa **3 / 12**. Du kannst auch einfach scrollen.
- **−** und **+** verkleinern und vergrößern. **↔** (An Breite anpassen) passt die Seite wieder an die Breite des Bildschirms an.
- **Vollbild** nutzt den ganzen Bildschirm. **Vollbild beenden** oder die Taste Esc bringt dich zurück.
- **Herunterladen** holt das PDF auf dein Gerät.
- **Im Browser öffnen** zeigt das PDF in einem neuen Tab mit dem Betrachter deines Browsers. Das ist der Ausweg, falls einmal etwas nicht klappt.

Text im PDF kannst du markieren und kopieren. Links im PDF öffnen sich in einem neuen Tab, aber nur Adressen, die mit `http://` oder `https://` beginnen. Eigene Programme im PDF (JavaScript) führt der Betrachter nie aus.

Ist eine Datei kein gültiges PDF oder beschädigt, sagt der Betrachter das. Bei einem passwortgeschützten PDF fragt er nach dem Passwort. Das Passwort bleibt in deinem Browser.

> **Gut zu wissen:** Bei großen PDFs lädt der Betrachter nur die Teile, die er gerade zeigt. Die erste Seite ist deshalb auch bei dicken Dokumenten schnell da.

PDFs in der Transfer-Ablage siehst du mit **Ansehen** im selben Betrachter, PDFs in einem Repo direkt auf der Seite der Datei.

## Findet die Suche meine Dateien?

Die App liest Text aus Textdateien, Quellcode, PDFs und Word-Dateien (DOCX) und nimmt ihn in die Suche auf. Das geschieht lokal auf dem Server, nichts geht nach außen. Bilder, Archive und gescannte PDFs ohne Text lassen sich nicht durchsuchen. Bei ihnen steht **nicht indexierbar**. Das ist kein Fehler.

Der Stand steht in der Liste und auf der Datei bei **Suchindex**: **wartet**, **indexiert**, **nicht indexierbar** oder **Fehler**. Bei einem Fehler hilft oft **Neu indexieren**. Mehr dazu unter [Suchen](07-suchen.md).
