# Suchen

Die Suche in Digital Brain versteht, worum es geht, und nicht nur, welche Wörter da stehen. Du kannst eine Frage so stellen, wie du sie einem Menschen stellen würdest.

## So suchst du

Tipp eine Frage oder ein paar Stichworte in ein Suchfeld und drück auf **Suchen**. Suchfelder findest du:

- in der Kopfzeile auf jeder Seite (Tastenkürzel: `/` oder Strg+K),
- auf der Übersicht,
- auf der Seite **Suche**, die zusätzliche Filter hat.

Beispiele:

- „Wie war das mit der Datensicherung?“
- „Wann kommt der Schornsteinfeger?“
- „Rezept Linsensuppe“

Zu jedem Treffer zeigt die App einen Ausschnitt, wo er steht (zum Beispiel Überschrift oder Seitenzahl) und woher er kommt: Art, Projekt und Topic. Ein Klick bringt dich zur Quelle.

## Warum sinngemäße Fragen funktionieren

Digital Brain zerlegt deine Texte in kleine Abschnitte und merkt sich zu jedem, wovon er handelt. Bei einer Suche vergleicht die App deine Frage mit diesen Abschnitten nach Bedeutung. Deshalb findest du „Heizung warten“ auch dann, wenn in der Notiz „Brenner prüfen lassen“ steht.

Zusätzlich sucht die App klassisch nach den eingegebenen Wörtern, auch im Titel. Beides zusammen ergibt die Trefferliste. Aus einer einzelnen Quelle zeigt die App höchstens drei Treffer.

Das alles läuft auf dem Server der Installation. Deine Inhalte gehen dafür nirgends hin. Die Suche formuliert auch keine Antworten, sie zeigt dir nur, wo etwas steht. Antworten formuliert bei Bedarf ein KI-Assistent (siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md)).

Passt gar nichts, sagt die App „Keine Treffer“. Dann hilft es oft, andere Wörter zu nehmen oder die Frage kürzer zu fassen.

## Filter

Auf der Seite **Suche** kannst du die Treffer eingrenzen:

- **Projekt:** Nur ein Projekt oder **Alle Projekte**.
- **Topic:** Nur ein Topic oder **Alle Topics**.
- **Quellart:** Haken bei **Notizen**, **Dateien**, **Grafiken**, **Repos** oder **Links**. Ohne Haken wird alles durchsucht.

Die Filter wirken zusammen. Beispiel: Projekt „Garten“ und nur **Notizen**.

## Was die Suche findet und was nicht

- Du bekommst nur Treffer aus Orten, die du lesen darfst. Alles andere gibt es für dich nicht.
- Neue und geänderte Inhalte tauchen nach einem kurzen Moment auf. Die App muss sie erst einlesen. Neue Notizen brauchen dafür oft eine halbe Minute. Auf der Notiz oder Datei steht bei **Suchindex**, wie weit sie ist.
- Durchsuchbar sind Notizen, Textdateien, Quellcode, PDFs, Word-Dateien (DOCX), Grafiken (Mermaid-Text und Texte in Excalidraw-Zeichnungen), Links (Titel, Beschreibung und Adresse, nicht der Inhalt der Webseite) und der Code in Repos. Bilder und gescannte PDFs ohne Text nicht.
- Steht in einer Datei etwas, das eher zur Frage passt, aber das Wort kommt nicht vor, findet die Bedeutungssuche es meist trotzdem. Ganz abwegige Fragen ergeben keine Treffer. Das ist Absicht, damit du nicht mit unpassenden Treffern überschüttet wirst.
