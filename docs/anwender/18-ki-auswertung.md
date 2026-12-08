# KI-Auswertung

Ein Sprachmodell kann dir in ausgewählten Projekten und Topics helfen: Es formuliert in der Suche eine Antwort aus den Treffern und fasst Notizen, Dateien und Links kurz zusammen, mit ein paar Stichworten. Das geschieht nur dort, wo es ausdrücklich eingeschaltet ist. Alles andere funktioniert ohne KI genauso wie bisher.

## Was die KI kann

- **Antworten in der Suche:** Auf Wunsch schreibt das Modell aus den besten Treffern eine kurze Antwort mit nummerierten Quellen wie [1] und [2]. Ein Klick darauf führt zur Quelle.
- **Kurzfassung und Stichworte:** Nach dem Speichern einer Notiz, Datei oder eines Links entsteht im Hintergrund eine Kurzfassung in wenigen Sätzen und drei bis acht Stichworte. Sie helfen auch der Suche.

Welches Modell das ist, legt ein Admin fest. Es kann ein Rechner im eigenen Netz sein oder ein fremder Dienst wie Claude. Das Modell kann nichts in der App verändern: Es liefert nur Text.

## KI für einen Ort einschalten

Das darf, wer ein Projekt oder Topic verwaltet (Rolle **Verwalten**).

1. Öffne das Projekt oder Topic und links unter **Einstellungen** den Punkt **KI-Auswertung**.
2. Dort wählst du unter **KI-Endpunkt** ein Modell. Topics können auch **Vom Projekt erben** oder **Keine KI-Auswertung** wählen.
3. Hake an, was dort laufen soll: **Fragen beantworten (Suche)** und **Zusammenfassen und Verschlagworten**.
4. **Speichern**.

![Der Abschnitt „KI-Auswertung“ eines Topics mit gewähltem Modell im eigenen Netz](../../public/hilfe-bilder/ki-ort.png)

> **Gut zu wissen:** Bei einem **fremden Dienst** steht ein deutlicher Hinweis: Die Inhalte dieses Ortes werden an den Dienst übertragen. Wähle dann lieber nur Orte, bei denen das in Ordnung ist. Ein Modell **im eigenen Netz** verlässt das Netz nicht.

Ohne Einstellung gilt: Projekte haben keine KI, Topics übernehmen die Einstellung ihres Projekts. Ein Topic auf **Keine KI-Auswertung** bleibt ohne KI, auch wenn das Projekt eine nutzt.

## Antworten in der Suche

Liegt mindestens ein Treffer an einem Ort mit KI, erscheint über den Treffern der Abschnitt **Antwort** mit dem Knopf **Antwort erzeugen**. Die Antwort entsteht nur, wenn du ihn drückst, und erscheint Stück für Stück. Mit **Abbrechen** hörst du auf. Gespeichert wird sie nicht.

Die Antwort nutzt nur Treffer, die du ohnehin sehen darfst, und von jedem Ort nur, wenn dort genau dieses Modell eingestellt ist. Stammen Treffer aus Orten mit unterschiedlichen Modellen, nimmt die App die Gruppe mit den besten Treffern. Darunter steht, welche Treffer **nicht berücksichtigt** wurden und warum. Mit **Stattdessen mit …** lässt du die andere Gruppe antworten. Willst du nur einen Bereich, schränke die Suche mit den Filtern ein (siehe [Suchen](07-suchen.md#filter)).

![Eine erzeugte Antwort mit Quellenangabe über den Suchtreffern](../../public/hilfe-bilder/ki-antwort.png)

Die Antwort kann Fehler enthalten. Prüfe Wichtiges in den Quellen.

## Kurzfassung und Stichworte

Auf der Seite einer Notiz, Datei oder eines Links steht der Abschnitt **Kurzfassung** mit dem Hinweis **automatisch erzeugt** und dem Modell, das sie geschrieben hat. Ein Klick auf ein Stichwort sucht danach.

![Die automatisch erzeugte Kurzfassung einer Notiz mit Stichworten](../../public/hilfe-bilder/ki-kurzfassung.png)

- Die Kurzfassung entsteht etwa zwei Minuten nach dem letzten Speichern. Kleine Änderungen lösen keine neue aus, größere schon.
- Mit Bearbeitungsrecht kannst du sie **Neu erzeugen** oder **Kurzfassung löschen**. Gelöscht bleibt sie weg, bis sich der Text deutlich ändert.
- Wird die KI für den Ort ausgeschaltet, bleiben vorhandene Kurzfassungen stehen. Neue entstehen nicht.
- Sehr große Dateien und Dateien ohne Text (zum Beispiel Bilder) bekommen keine Kurzfassung.
- Dateien und Links haben außerdem immer einen Kurzauszug **ohne KI** (Hinweis **regelbasiert, ohne KI**, siehe [Erstauswertung](23-erstauswertung.md)). Die Kurzfassung des Modells geht ihm vor; löschst du sie, erscheint wieder der regelbasierte Auszug.

## Transkription

Kann ein Endpunkt auch Sprache in Text umwandeln (der Admin hat bei ihm **Kann transkribieren** angehakt), erscheint in den Einstellungen des Ortes zusätzlich **Audio und Video transkribieren**. Dann schickt die App die Tonspur von Audio- und Videodateien dieses Ortes dorthin, sobald jemand **Transkribieren** drückt oder die Automatik greift. Ohne diesen Haken geht keine Aufnahme an den Endpunkt. Darunter legst du den **Weg** fest und ob neue Aufnahmen **automatisch** transkribiert werden. Alles Weitere steht unter [Audio und Video](22-audio-und-video.md).

Hat ein Admin die Transkription auf dem Server eingeschaltet, siehst du diese Einstellungen auch ohne KI-Endpunkt. Dann verlässt die Aufnahme den Server nicht.

Ein fertiges Transkript ist Text wie jeder andere: Ist am Ort auch **Zusammenfassen und Verschlagworten** an, entsteht daraus eine Kurzfassung.

## Wenn das Modell nicht erreichbar ist

Läuft das Modell auf einem Rechner, der gerade aus ist, meldet **Antwort erzeugen** „nicht erreichbar“. Die Treffer bleiben trotzdem da. Kurzfassungen warten („Wartet, bis der KI-Endpunkt wieder erreichbar ist“) und werden nachgeholt, sobald der Rechner wieder läuft.

## Typische Stolpersteine

| Problem | Lösung |
|---|---|
| Kein Abschnitt **KI-Auswertung** auf der Übersicht | Du brauchst die Rolle **Verwalten**, und ein Admin muss ein Modell eingerichtet haben. |
| Kein Knopf **Antwort erzeugen** | Keiner der Treffer liegt an einem Ort mit eingeschaltetem „Fragen beantworten“. |
| Ein Treffer fehlt in der Antwort | Er liegt an einem Ort ohne KI oder mit anderem Modell — siehe „nicht berücksichtigt“. |
| „Die Antwort des Modells war unbrauchbar“ | Das Modell hat kein verwertbares Ergebnis geliefert. Später **Neu erzeugen** oder den Admin nach einem anderen Modell fragen. |
