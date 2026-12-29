# KI-Auswertung

Ein Sprachmodell kann dir in ausgewählten Projekten und Topics helfen: Es formuliert in der Suche eine Antwort aus den Treffern, fasst Notizen, Dateien und Links kurz zusammen, schlägt Termine und Aufgaben vor und liest Scans und Fotos. Das geschieht nur dort, wo es ausdrücklich eingeschaltet ist. Alles andere funktioniert ohne KI genauso wie bisher.

## Was die KI kann

- **Antworten in der Suche:** Auf Wunsch schreibt das Modell aus den besten Treffern eine kurze Antwort mit nummerierten Quellen wie [1] und [2]. Ein Klick darauf führt zur Quelle.
- **Kurzfassung und Stichworte:** Nach dem Speichern einer Notiz, Datei oder eines Links entsteht im Hintergrund eine Kurzfassung in wenigen Sätzen und drei bis acht Stichworte. Sie helfen auch der Suche.
- **Termine und Aufgaben vorschlagen:** Das Modell findet Termine, Fristen und Aufgaben, die die festen Regeln nicht erkennen, und schlägt sie dir vor.
- **Scans und Fotos lesen:** Ein Modell mit Bildverständnis liest gescannte Seiten und Fotos, wenn die normale Texterkennung dort nichts findet.

Welches Modell das ist, legt ein Admin fest. Es kann ein Rechner im eigenen Netz sein oder ein fremder Dienst wie Claude. Das Modell kann nichts in der App verändern: Es liefert nur Text.

## KI für einen Ort einschalten

Das darf, wer ein Projekt oder Topic verwaltet (Rolle **Verwalten**).

1. Öffne das Projekt oder Topic und links unter **Einstellungen** den Punkt **KI-Auswertung**.
2. Dort wählst du unter **KI-Endpunkt** ein Modell. Topics können auch **Vom Projekt erben** oder **Keine KI-Auswertung** wählen.
3. Hake an, was dort laufen soll: **Fragen beantworten (Suche)**, **Zusammenfassen und Verschlagworten**, **Termine und Aufgaben vorschlagen** und, wenn das Modell Bilder versteht, **Scans und Fotos lesen**.
4. **Speichern**.

![Der Abschnitt „KI-Auswertung“ eines Topics mit gewähltem Modell im eigenen Netz](../../public/hilfe-bilder/ki-ort.png)

> **Gut zu wissen:** Bei einem **fremden Dienst** steht ein deutlicher Hinweis: Die Inhalte dieses Ortes werden an den Dienst übertragen. Wähle dann lieber nur Orte, bei denen das in Ordnung ist. Ein Modell **im eigenen Netz** verlässt das Netz nicht.

Ohne Einstellung gilt: Projekte haben keine KI, Topics übernehmen die Einstellung ihres Projekts. Ein Topic auf **Keine KI-Auswertung** bleibt ohne KI, auch wenn das Projekt eine nutzt.

## Antworten in der Suche

Liegt mindestens ein Treffer an einem Ort mit KI, erscheint über den Treffern der Abschnitt **Antwort** mit dem Knopf **Antwort erzeugen**. Die Antwort entsteht nur, wenn du ihn drückst, und erscheint Stück für Stück. Mit **Abbrechen** hörst du auf. Gespeichert wird sie nicht.

Die Antwort nutzt nur Treffer, die du ohnehin sehen darfst, und von jedem Ort nur, wenn dort genau dieses Modell eingestellt ist. Stammen Treffer aus Orten mit unterschiedlichen Modellen, nimmt die App die Gruppe mit den besten Treffern. Darunter steht, welche Treffer **nicht berücksichtigt** wurden und warum. Mit **Stattdessen mit …** lässt du die andere Gruppe antworten. Willst du nur einen Bereich, schränke die Suche mit den Filtern ein (siehe [Suchen](07-suchen.md#filter)).

![Eine erzeugte Antwort mit Quellenangabe über den Suchtreffern](../../public/hilfe-bilder/ki-antwort.png)

Unter der Antwort stehen die **Quellen**, jede nur einmal. Stammen mehrere Stellen aus derselben Notiz oder Datei, stehen ihre Nummern zusammen vor dem Titel, zum Beispiel „[1] [3] Vorratskammer“. Ein Tipp auf eine Nummer führt an genau diese Stelle (bei Aufnahmen zur Zeitmarke), ein Tipp auf den Titel zur Quelle.

Die Antwort kann Fehler enthalten. Prüfe Wichtiges in den Quellen.

## Kurzfassung und Stichworte

Auf der Seite einer Notiz, Datei oder eines Links steht der Abschnitt **Kurzfassung** mit dem Hinweis **automatisch erzeugt** und dem Modell, das sie geschrieben hat. Ein Klick auf ein Stichwort sucht danach.

![Die automatisch erzeugte Kurzfassung einer Notiz mit Stichworten](../../public/hilfe-bilder/ki-kurzfassung.png)

- Die Kurzfassung entsteht etwa zwei Minuten nach dem letzten Speichern. Kleine Änderungen lösen keine neue aus, größere schon.
- Mit Bearbeitungsrecht kannst du sie **Neu erzeugen** oder **Kurzfassung löschen**. Gelöscht bleibt sie weg, bis sich der Text deutlich ändert.
- Wird die KI für den Ort ausgeschaltet, bleiben vorhandene Kurzfassungen stehen. Neue entstehen nicht.
- Sehr große Dateien und Dateien ohne Text (zum Beispiel Bilder) bekommen keine Kurzfassung.
- Dateien und Links haben außerdem immer einen Kurzauszug **ohne KI** (Hinweis **regelbasiert, ohne KI**, siehe [Erstauswertung](23-erstauswertung.md)). Die Kurzfassung des Modells geht ihm vor; löschst du sie, erscheint wieder der regelbasierte Auszug.

## Termine und Aufgaben vorschlagen

Die App erkennt Termine schon ohne KI (siehe [Termine und Kalender](16-termine-und-kalender.md) und [Erstauswertung](23-erstauswertung.md#termine-betraege-und-ibans)). Ist am Ort **Termine und Aufgaben vorschlagen** an, liest zusätzlich das Modell den Text einer Notiz, Datei oder eines Links und ergänzt, was die Regeln nicht finden: zum Beispiel „übernächsten Dienstag“ in einem älteren Brief, „binnen 14 Tagen“ oder „Antrag bis Freitag einreichen“.

Die Vorschläge stehen in derselben aufklappbaren Zeile wie die anderen erkannten Termine („2 Termine und 1 Aufgabe erkannt“), jeweils mit dem Hinweis **KI-Vorschlag** und darunter der **Beleg**: die Textstelle, auf der der Vorschlag beruht.

- **Termine** trägst du wie gewohnt über **In den Kalender** ein. Erst im Dialog bestätigst du Titel, Datum und Uhrzeit. **Kein Termin** blendet den Vorschlag für alle aus.
- **Aufgaben** übernimmst du mit **Als Aufgabe übernehmen**. Bei einer Notiz kommt die Aufgabe als Zeile mit Kästchen ans Ende dieser Notiz. Bei einer Datei oder einem Link kommt sie in die Notiz **Aufgaben** am selben Ort. Gibt es die noch nicht, legt die App sie an. Nennt der Vorschlag eine Frist, steht sie als „bis @TT.MM.JJJJ“ dahinter, und die Aufgabe ist an dem Tag fällig. **Verwerfen** blendet den Vorschlag für alle aus.
- Findet das Modell denselben Tag wie die Regeln, siehst du nur einen Vorschlag, den der Regeln.
- Relative Angaben rechnet das Modell vom Datum des Dokuments aus: bei Notizen vom letzten Speichern, bei Dateien vom Erstelldatum bzw. Hochladen, bei Links vom Veröffentlichen bzw. Abrufen.

Übernehmen, Verwerfen und **Kein Termin** brauchen Bearbeitungsrecht. In archivierten Projekten gibt es nichts mehr zu übernehmen. Jede Fassung eines Textes geht nur einmal an das Modell. Erst wenn du ihn änderst, entstehen neue Vorschläge, wieder etwa zwei Minuten nach dem letzten Speichern.

> **Gut zu wissen:** Die Vorschläge können falsch sein. Das Modell kann nichts selbst eintragen oder ändern. Es macht nur Vorschläge, und du entscheidest.

## Scans und Fotos lesen

Gescannte PDFs und Fotos liest zuerst die normale Texterkennung auf dem Server, ohne KI (siehe [Erstauswertung](23-erstauswertung.md#texterkennung)). Hat der Admin dem Modell **Versteht Bilder** gegeben und ist am Ort **Scans und Fotos lesen** an, springt das Modell ein:

- **von selbst**, wenn die Texterkennung nichts oder kaum etwas gefunden hat oder auf dem Server ausgeschaltet ist, für jede Fassung einer Datei höchstens einmal,
- **auf Wunsch** mit **Mit KI lesen** im Abschnitt **Erstauswertung** der Datei (Bearbeitungsrecht nötig).

Dann gehen die Seiten als Bilder an das Modell, in der Regel höchstens 10 Seiten je Datei. Seiten, die schon eigenen Text haben, lässt die App aus. Bleiben Seiten übrig, steht das in der Erstauswertung, etwa „Nur 10 von 34 Seiten ohne Text mit KI gelesen“. Steht auf einer Seite außergewöhnlich viel Text, übernimmt die App nur die ersten 20.000 Zeichen und sagt das dort ebenfalls. Hört die KI mitten auf einer Seite auf, steht dort „Auf Seite 3 hat die KI vorzeitig aufgehört; der Text ist vermutlich unvollständig“. Hatte vorher auch die Texterkennung nur einen Teil gelesen, steht das dahinter unter „Texterkennung davor“. Bei schon gelesenen Dateien erscheint der Hinweis erst, wenn du **Erneut mit KI lesen** wählst. Fotos dürfen höchstens 5 MB groß sein und müssen als PNG, JPEG, WebP oder GIF vorliegen. Der gelesene Text kommt in die Suche. In der Erstauswertung steht dann „Text per KI gelesen“ mit dem Modell, sonst „regelbasiert ohne KI“.

## Transkription

Kann ein Endpunkt auch Sprache in Text umwandeln (der Admin hat bei ihm **Kann transkribieren** angehakt), erscheint in den Einstellungen des Ortes zusätzlich **Audio und Video transkribieren**. Dann schickt die App die Tonspur von Audio- und Videodateien dieses Ortes dorthin, sobald jemand **Transkribieren** drückt oder die Automatik greift. Ohne diesen Haken geht keine Aufnahme an den Endpunkt. Darunter legst du den **Weg** fest und ob neue Aufnahmen **automatisch** transkribiert werden. Alles Weitere steht unter [Audio und Video](22-audio-und-video.md).

Hat ein Admin die Transkription auf dem Server eingeschaltet, siehst du diese Einstellungen auch ohne KI-Endpunkt. Dann verlässt die Aufnahme den Server nicht.

Ein fertiges Transkript ist Text wie jeder andere: Ist am Ort auch **Zusammenfassen und Verschlagworten** an, entsteht daraus eine Kurzfassung.

## Wenn das Modell nicht erreichbar ist

Läuft das Modell auf einem Rechner, der gerade aus ist, meldet **Antwort erzeugen** „nicht erreichbar“. Die Treffer bleiben trotzdem da. Kurzfassungen, Vorschläge und das Lesen von Scans warten („Wartet, bis der KI-Endpunkt wieder erreichbar ist“) und werden nachgeholt, sobald der Rechner wieder läuft.

## Typische Stolpersteine

| Problem | Lösung |
|---|---|
| Kein Abschnitt **KI-Auswertung** auf der Übersicht | Du brauchst die Rolle **Verwalten**, und ein Admin muss ein Modell eingerichtet haben. |
| Kein Knopf **Antwort erzeugen** | Keiner der Treffer liegt an einem Ort mit eingeschaltetem „Fragen beantworten“. |
| Ein Treffer fehlt in der Antwort | Er liegt an einem Ort ohne KI oder mit anderem Modell — siehe „nicht berücksichtigt“. |
| „Die Antwort des Modells war unbrauchbar“ | Das Modell hat kein verwertbares Ergebnis geliefert. Später **Neu erzeugen** oder den Admin nach einem anderen Modell fragen. |
| Keine KI-Vorschläge zu einem Termin im Text | Die Regeln haben ihn schon gefunden (dann steht er ohne **KI-Vorschlag** da), er liegt in der Vergangenheit, oder das Modell konnte die Textstelle nicht wörtlich belegen. Vorschläge ohne Beleg zeigt die App nicht. |
| „hat die KI vorzeitig aufgehört“ beim Lesen eines Scans | Das Modell durfte nicht länger antworten. Bitte einen Admin, am KI-Endpunkt **Antwort (Token)** zu erhöhen, und wähle dann **Erneut mit KI lesen**. |
| Kein Knopf **Mit KI lesen** | Am Ort ist **Scans und Fotos lesen** nicht an, das Modell versteht keine Bilder, oder die Datei ist kein Scan und kein Foto. TIFF- und BMP-Bilder liest nur die normale Texterkennung. Auch ein PDF, in dem nur einzelne Seiten eingescannt sind, zählt nicht als Scan. |
