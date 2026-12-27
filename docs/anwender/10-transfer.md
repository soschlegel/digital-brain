# Transfer zwischen Geräten

Mit **Transfer** schickst du dir selbst etwas von einem Gerät auf ein anderes: einen Link vom Handy an den Laptop, ein Foto an den PC oder einen Text, den du woanders brauchst. Es ist wie ein digitaler Zettel, den du auf einem Gerät hinlegst und auf dem anderen aufhebst.

## So funktioniert es

Du legst etwas auf einem Gerät ab. Auf all deinen anderen Geräten, auf denen du angemeldet bist und die Seite **Transfer** offen hast, erscheint der Eintrag sofort, ohne Neuladen. Neue Einträge von anderen Geräten sind kurz markiert.

Die Einträge sind nur für dich sichtbar. Niemand sonst sieht sie.

> **Gut zu wissen:** Einträge sind nicht für immer gedacht. Sie verschwinden nach einer gewissen Zeit von selbst, in der Regel nach 24 Stunden. Auf der Seite steht die genaue Dauer, und an jedem Eintrag, wie lange er noch da ist („noch 23 Std.“).

## Etwas ablegen

Auf der Seite **Transfer** hast du mehrere Wege:

- **Text:** Tipp oder füg den Text in das Feld ein und drück auf **Text ablegen**. Mit Strg+Enter geht es auch.
- **Dateien:** Zieh sie auf die Seite oder drück auf **Dateien wählen**.
- **Einfügen:** Drück irgendwo auf der Seite Strg+V. Text wird zu einem Eintrag, Bilder und Dateien aus der Zwischenablage werden hochgeladen.
- **Am Handy:** Zusätzlich gibt es **Foto aufnehmen**, das die Kamera-App öffnet, und **Einfügen**, das die Zwischenablage ausliest.

Über dem Eintrag steht, von welchem Gerät er kam, zum Beispiel „Windows · Chrome“. Wie viel du ablegen darfst, ist begrenzt (Größe je Datei, Zahl der Einträge und Gesamtgröße). Die aktuellen Grenzen und wie viel du schon belegst, stehen unter den Knöpfen, etwa „Höchstens 100.0 MB je Datei · belegt 0 B von 2.0 GB, 2 von 200 Einträgen“. Wird es zu viel, meldet die App das.

![Die Seite „Transfer“ mit zwei Text-Einträgen, einer vom Computer und einer vom KI-Assistenten](../../public/hilfe-bilder/transfer.png)

Oben rechts im Feld siehst du, ob die Live-Verbindung steht: **Live verbunden** heißt, neue Einträge von anderen Geräten erscheinen sofort.

## Auf dem anderen Gerät benutzen

An jedem Eintrag findest du:

- **Kopieren:** Bei Text. Der Text landet in der Zwischenablage. Lange Texte lassen sich mit **Ganzen Text anzeigen** aufklappen.
- **Bild antippen:** Bei Bildern. Zeigt es bildschirmfüllend (siehe [Bilder groß ansehen](05-notizen.md#bilder-gross-ansehen)).
- **Ansehen:** Bei PDFs. Zeigt das PDF im Betrachter der App, auch am Handy (siehe [PDFs ansehen](06-dateien.md#pdfs-ansehen)). **Ansicht schließen** klappt ihn wieder zu.
- **Herunterladen:** Holt die Datei auf das Gerät.
- **Herausziehen:** Bei Dateien und Texten am Computer kannst du den Eintrag mit der Maus aus dem Browser auf den Desktop oder in ein anderes Programm ziehen. Das klappt nur in Chrome, Edge und anderen Chromium-Browsern. Sonst nimm **Herunterladen**.
- **Verlängern:** Setzt die Frist neu, ab jetzt.
- **In Projekt übernehmen:** Macht den Eintrag zu einem festen Teil eines Projekts.
- **Löschen:** Entfernt nur diesen Eintrag. **Alle löschen** räumt alles weg.

## In ein Projekt übernehmen

Mit **In Projekt übernehmen** machst du aus dem Zettel einen dauerhaften Inhalt:

1. Wähle bei **Ziel** das Projekt oder Topic. Du siehst nur Orte, an denen du bearbeiten darfst.
2. Bei Text wählst du, ob er eine **Notiz** oder eine **Textdatei** werden soll. Eine Datei bleibt, was sie ist. Besteht der Text nur aus einer Web-Adresse, steht dort **als Link** statt **als Notiz**: Er landet dann bei den [Links](05-notizen.md#links-sammeln). Ist die Adresse am Ziel schon gespeichert, legt die App nichts doppelt an und führt dich zum vorhandenen Link.
3. Gib bei Bedarf einen **Titel** oder **Dateinamen** an. Sonst nimmt die App die erste Zeile, bei Links einen Titel aus der Adresse und bei Dateien deren Namen.
4. Setz den Haken bei **danach aus Transfer entfernen**, wenn der Zettel danach weg soll.
5. Drück auf **Übernehmen**.

## Und mein KI-Assistent?

Ein KI-Assistent kann dir etwas in den Transfer legen, wenn sein API-Key das Recht **Ablegen** hat. Er kann nur dann mitlesen, was gerade im Transfer liegt, wenn der Key **Lesen und ablegen** darf. Standardmäßig ist das aus. Siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md).

Was ein Assistent ablegt, ist mit „KI-Assistent“ gekennzeichnet. So bittest du ihn zum Beispiel: „Schick mir die Einkaufsliste aufs Handy.“ Verlängern, löschen oder in ein Projekt übernehmen kann ein Assistent Einträge nicht, das machst nur du.

## Transfer oder Projekt?

| Nimm den Transfer, wenn … | Nimm ein Projekt, wenn … |
|---|---|
| du etwas nur kurz auf ein anderes Gerät bringen willst | du es behalten willst |
| es nur für dich ist | andere es sehen sollen |
| es nicht gesucht werden muss | du es später über die Suche finden willst |

Der Transfer wird nicht durchsucht und verschwindet nach Ablauf der Frist. Was bleiben soll, übernimmst du mit **In Projekt übernehmen**.

## Typische Stolpersteine

- **„Auf dem anderen Gerät erscheint nichts.“** Bist du dort mit demselben Konto angemeldet? Steht oben **Live verbunden**? Sonst lad die Seite neu.
- **„Herausziehen klappt nicht.“** Das geht nur am Computer in Chrome, Edge und anderen Chromium-Browsern. Nimm sonst **Herunterladen**.
- **„Ein Eintrag ist weg.“** Die Frist ist abgelaufen. Mit **Verlängern** verhinderst du das, solange der Eintrag noch da ist.
- **„Die App meldet, das Kontingent sei voll.“** Lösch Einträge, die du nicht mehr brauchst, oder übernimm sie in ein Projekt.
