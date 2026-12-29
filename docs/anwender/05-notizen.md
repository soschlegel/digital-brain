# Notizen schreiben

Notizen sind der Kern von Digital Brain: Texte, die du in Ruhe schreibst, formatierst und später wiederfindest. Du schreibst sie in Markdown. Das ist eine einfache Art, Text auszuzeichnen, und der Editor hilft dir dabei. Gleich daneben sammelst du Links zu Webseiten (siehe [Links sammeln](#links-sammeln)).

## Alle Notizen auf einen Blick

**Notizen** in der Seitenleiste (am Handy in der Leiste unten) zeigt alle Notizen, die du lesen darfst, in drei Spalten:

1. **Links** deine Projekte mit ihren Topics, daneben die Zahl der Notizen. Aufgeklappt ist nur das Projekt, in dem du gerade bist; der Pfeil vor einem Projekt klappt es zu und auf. Darin stehen die Topics und **Direkt am Projekt**, wenn dort Notizen liegen (oder das Projekt keine Topics hat). Darfst du das gewählte Projekt verwalten, steht darunter **+ Topic**. Öffnest du hier einen Ort, gilt das als Besuch: Der Punkt „Neues“ in der Seitenleiste verschwindet.
2. **In der Mitte** die Notizen des gewählten Orts: Titel, die ersten zwei Zeilen und wann sie zuletzt geändert wurde, dazu die Zahl offener Aufgaben und Anhänge. Bei einer Checkliste steht dort **Checkliste** mit der Zahl offener Punkte. Oben wählst du die Reihenfolge, **Zuletzt geändert** oder **Titel**. Mit **+ Notiz** legst du dort eine neue an (nur mit Recht **Bearbeiten**). Sind es mehr als 50, blätterst du unten mit den Pfeilen. Ist der Ort dein Schnelleingang, steht an neuen Notizen ein kleines **neu**, und darüber wählst du **Neu** oder **Alle** (siehe [Eingang durchsehen](13-einstellungen-und-api-keys.md#eingang-durchsehen)). Mit **Auswählen** verschiebst oder archivierst du mehrere Notizen auf einmal (nur mit Recht **Bearbeiten**, siehe [Mehrere auf einmal verschieben](03-projekte-und-topics.md#mehrere-auf-einmal-verschieben)).
3. **Rechts** die gewählte Notiz, genau wie auf ihrer eigenen Seite: **Bearbeiten**, **Versionen**, **Mehr**, Termine, Kurzfassung und **Verwendet in**. **Bearbeiten** öffnet den Editor wie gewohnt.

Ohne gewählten Ort zeigt die mittlere Spalte die zuletzt geänderten Notizen aus allen Orten (**Zuletzt geändert**). Zum Auswählen mehrerer Notizen wählst du zuerst einen Ort. Über den Spalten sucht **Alle Notizen durchsuchen** mit der normalen [Suche](07-suchen.md), nur in Notizen.

Was du gerade siehst, steht in der Adresse im Browser. Du kannst die Seite also neu laden, mit **Zurück** im Browser einen Schritt zurückgehen oder die Adresse jemandem schicken. Wer den Ort nicht lesen darf, bekommt „Nicht gefunden“. Ändert jemand eine Notiz, ziehen Spalten und Zahlen nach kurzer Zeit von selbst nach.

Bei mittlerer Fensterbreite stehen nur die Liste und die Notiz nebeneinander. Mit **Projekte und Topics zeigen** blendest du die linke Spalte ein. Am Handy kommt eine Spalte nach der anderen, siehe [Notizen am Handy](11-am-handy.md#notizen-am-handy).

![Notizen in drei Spalten: Projekte und Topics mit Zahlen, die Notizen im Topic Heizung, rechts die Notiz „Wartung Gastherme“](../../public/hilfe-bilder/notizen-spalten.png)

## Eine Notiz anlegen

1. Öffne ein Projekt oder Topic und dann links **Notizen** (oder wähl in **Notizen** den Ort und drück **+ Notiz**).
2. Drück oben rechts auf **+ Notiz**. Den Knopf siehst du nur, wenn du dort bearbeiten darfst.
3. Gib einen **Titel** ein und schreib los.
4. Drück auf **Anlegen**.

Erst mit **Anlegen** entsteht die Notiz. Danach siehst du sie in der Ansicht und kommst mit **Bearbeiten** in den Editor zurück.

Für einen schnellen Gedanken gibt es außerdem die Schnellnotiz auf der Übersicht (siehe [Erste Schritte](01-erste-schritte.md#die-uebersicht)).

Ist das Topic öffentlich geteilt, steht über dem Titel ein Hinweis: Die Notiz wird samt ihren Bildern und Dateien für Besucher mit dem Link sichtbar (siehe [Hinweis beim Anlegen](21-oeffentlich-teilen.md#hinweis-beim-anlegen)). Beim Speichern eines Links ist es genauso.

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

Tippst du `@`, schlägt der Editor die Personen dieses Projekts oder Topics vor. So machst du jemanden für eine Aufgabe zuständig (siehe [Aufgaben](15-aufgaben.md#zustaendig-name)).

### Drei Ansichten

Rechts über dem Text wählst du die Ansicht:

- **Text:** Nur der Quelltext.
- **Geteilt:** Text und Vorschau nebeneinander. Beim Scrollen läuft die Vorschau mit.
- **Vorschau:** So sieht die fertige Notiz aus.

Auf schmalen Bildschirmen, zum Beispiel am Handy, gibt es **Geteilt** nicht. Dort wechselst du zwischen **Text** und **Vorschau**. Unter dem Text zeigt die App Wort- und Zeichenzahl.

Am Handy ist der Kopf der Seite beim Schreiben klein: Die Reiter des Projekts fehlen, damit mehr Platz für den Text bleibt. Zurück kommst du mit **Fertig** (beim Anlegen unten mit **Abbrechen**). Die Ansicht steht dort über der Werkzeugleiste, zusammen mit dem Speicherstand und dem Knopf **Fertig** (beim Anlegen **Anlegen**). Diese Zeile bleibt oben stehen, auch wenn du weit nach unten scrollst. **Fertig** speichert, was noch aussteht, und führt zurück zur Notiz.

![Der Notiz-Editor am Handy mit Titel, Ansicht, Speicherstand, „Fertig“, Werkzeugleiste und Text](../../public/hilfe-bilder/mobil-editor.png)

![Der Notiz-Editor in der Ansicht „Geteilt“: links der Text, rechts die Vorschau mit Diagramm und Verweisen](../../public/hilfe-bilder/notiz-editor.png)

> **Tipp:** Kommst du mit der Tastatur in den Editor hinein, aber nicht mehr heraus, drück Esc und danach Tab.

### Vollbild

Brauchst du mehr Platz zum Schreiben, drück auf **Vollbild**. Der Editor füllt dann das ganze Fenster: Text und Vorschau reichen bis zum unteren Rand, Seitenleiste und Navigation sind verdeckt. Titel, Werkzeugleiste, Ansichten und die Knöpfe **Speichern** und **Schließen** (beim Anlegen **Anlegen** und **Abbrechen**) bleiben sichtbar. Dein Text bleibt beim Umschalten unverändert.

So kommst du zurück:

- Knopf **Vollbild beenden**.
- Esc, wenn du gerade nicht im Text schreibst.
- Im Text drückst du Esc zweimal kurz hintereinander. Ein einzelnes Esc gehört dort zum Tastatur-Ausweg (Esc, dann Tab).

### Markdown in Kürze

Du musst Markdown nicht auswendig können, die Werkzeugleiste setzt die Zeichen für dich. Wer lieber tippt:

| Du schreibst | Das wird daraus |
|---|---|
| `## Überschrift` | Überschrift (mit `#` bis `###` in drei Größen) |
| `**fett**` und `*kursiv*` | **fett** und *kursiv* |
| `- Punkt` | Aufzählung |
| `1. Schritt` | Nummerierte Liste |
| `- [ ] offen` und `- [x] erledigt` | Aufgabenliste mit Kästchen |
| `> Text` | Zitat bzw. Hinweiskasten |
| `` `Code` `` | Code im Satz |
| `---` | Trennlinie |

Ein Link besteht aus dem Text in eckigen und der Adresse in runden Klammern:

```
[Anleitung zum Hochbeet](https://example.org/hochbeet)
```

Tabellen schreibst du mit senkrechten Strichen. Am einfachsten drückst du auf **Tabelle** und füllst die Vorlage aus.

## Automatisch speichern

Du musst nicht ans Speichern denken. Beim Bearbeiten speichert der Editor von selbst, etwa zwei Sekunden nachdem du aufgehört hast zu tippen. Das passiert auch, wenn du die Seite verlässt. Über dem Text neben den Ansichten steht der Stand:

- **Gespeichert · Version 3** heißt: alles ist gesichert.
- **Nicht gespeichert** oder **Speichert …** heißt: es läuft gerade.
- **Offline — wird gespeichert, sobald die Verbindung zurück ist** heißt: Du hast gerade kein Netz. Die Notiz bleibt im Fenster stehen und wird nachgeholt. Schließ das Fenster bis dahin nicht.

Mit **Speichern** (oder Strg+S) legst du bewusst eine feste Version an. Mit **Schließen** (am Handy **Fertig** oben) speicherst du, was noch aussteht, und gehst zurück zur Ansicht.

Wolltest du die Seite verlassen und es ist noch etwas nicht gespeichert, warnt dich der Browser.

Liegt die Notiz in einem öffentlich geteilten Topic, steht über dem Titel ein Hinweis: Besucher mit dem Link sehen deine Änderungen, sobald sie gespeichert sind (siehe [Hinweis beim Anlegen](21-oeffentlich-teilen.md#hinweis-beim-anlegen)).

### Wenn jemand anderes dieselbe Notiz ändert

Wird die Notiz währenddessen woanders geändert, zum Beispiel von einer Kollegin oder von deinem Handy, hält das automatische Speichern an. Es wird nichts überschrieben. Du siehst einen Hinweis und hast zwei Möglichkeiten:

- **Neu laden (verwirft deinen Stand)** holt die neue Fassung.
- **Meinen Stand als Kopie sichern** legt deinen Text als neue Notiz mit dem Zusatz „(Kopie)“ ab. Dann geht nichts verloren.

## Versionen

Digital Brain hebt frühere Stände deiner Notiz auf. Über den Knopf **Versionen** auf der Notiz siehst du die Liste (am Handy unter **Mehr** → **Alle Versionen**). Mit einem Klick auf einen Eintrag siehst du den alten Text. Mit **Diese Version wiederherstellen** machst du daraus eine neue Version. Die jüngere Fassung bleibt dabei erhalten, nichts geht verloren.

Damit die Liste nicht überläuft, fasst die App automatische Stände zusammen: Speichert der Editor innerhalb von zehn Minuten mehrmals von selbst, entsteht daraus eine einzige Version. Sie ist in der Liste mit **automatisch** markiert. Feste Versionen, also nach **Speichern**, bleiben einzeln erhalten.

Die Liste zeigt die neuesten 200 Versionen. Hat eine Notiz mehr, steht darunter ein Hinweis, dass ältere Versionen nicht aufgeführt sind. Gelöscht ist davon nichts: Ein angebundener KI-Assistent kann die ganze Liste seitenweise abrufen.

## Bilder und Dateien einfügen

Du kannst Bilder und Dateien direkt in die Notiz legen:

- Ein Bild aus der Zwischenablage einfügen (Strg+V), zum Beispiel einen Screenshot.
- Dateien mit der Maus in den Text ziehen.
- Auf **Bild/Datei** drücken und eine Datei wählen.

Die Datei wird hochgeladen und landet im selben Projekt oder Topic im Ordner **Notizen-Anhänge** (siehe [Dateien](06-dateien.md)). In der Notiz erscheint sie als Bild oder als Link. Bilder wie Fotos und Screenshots werden eingebettet, andere Dateien wie PDFs als Link. Während des Hochladens steht ein Platzhalter im Text.

Löschst du später die Notiz, bleiben die Dateien liegen. Du kannst sie unter **Dateien** von Hand aufräumen. Verschiebst du die Notiz, ziehen ihre Bilder und Dateien mit um, solange keine andere Notiz sie verwendet. Das gilt über **Mehr**, über **Auswählen** in der Liste und auch, wenn dein KI-Assistent sie verschiebt. Bleibt ein Bild am alten Ort, sehen es nur Leute, die auch dort lesen dürfen (siehe [Inhalte umziehen](03-projekte-und-topics.md#inhalte-umziehen)).

### Bilder groß ansehen

Ein Klick auf ein Bild in einer Notiz (auch in der Vorschau des Editors) zeigt es bildschirmfüllend auf dunklem Grund. Der Mauszeiger wird dabei zur Lupe. Schließen kannst du mit **Esc**, mit dem **×** oben rechts oder mit einem Klick neben das Bild. **Original öffnen** zeigt das Bild in einem neuen Tab. Am Handy tippst du das Bild an und zoomst mit zwei Fingern hinein.

Ist ein Bild selbst ein Link, öffnet ein Klick den Link. Genauso funktioniert es bei Bildern unter **Dateien** und im **Transfer**.

## Verweise einfügen

Mit **Verweis einfügen** verlinkst du alles, was schon in der App liegt: andere Notizen, Dateien (zum Beispiel ein PDF), gespeicherte Links und Grafiken.

1. Setz den Cursor an die Stelle im Text und drück auf **Verweis einfügen**.
2. Tipp ein paar Buchstaben des Titels oder Dateinamens. Mit **Notizen**, **Dateien**, **Links** oder **Grafiken** grenzt du die Suche ein.
3. Wähl einen Treffer aus. Oben stehen Treffer vom selben Ort (**Hier**), dann aus dem Projekt, dann aus anderen Projekten. Gezeigt werden höchstens 30; fehlt etwas, tipp mehr vom Titel ein.

Am Handy springt beim Öffnen die Tastatur nicht auf, damit du Filter und Treffer siehst. Willst du suchen, tipp in das Suchfeld.

![Der Dialog „Verweis einfügen“ mit der Eingabe „Wart“ und zwei Treffern vom selben Ort](../../public/hilfe-bilder/verweis-einfuegen.png)

Der Editor setzt einen fertigen Link in den Text. Bilder werden eingebettet. Du findest nur, was du lesen darfst. Mit **Abbrechen** oder Esc schließt du den Dialog, ohne etwas einzufügen.

Der Link bleibt gültig, auch wenn das Ziel später umbenannt oder in ein anderes Topic verschoben wird. In der gelesenen Notiz erkennst du Verweise an einem kleinen Zeichen vor dem Text: beschriebenes Blatt für eine Notiz, leeres Blatt für eine Datei, Lesezeichen für einen Link, verbundene Kästen für eine Grafik. Wer das Ziel nicht sehen darf oder wenn es gelöscht wurde, landet auf der Seite „Nicht gefunden“.

![Eine gelesene Notiz mit Terminhinweis, Aufgaben, Diagramm, drei Verweisen unter „Unterlagen“ und „Verwendet in“](../../public/hilfe-bilder/notiz-ansicht.png)

> **Tipp:** Ein Verweis zeigt immer auf den aktuellen Stand des Ziels. Lädst du zum Beispiel eine neue Fassung des PDFs hoch, öffnet der Verweis die neue Fassung.

### Verwendet in

Auf der Seite einer Datei, eines Links, einer Grafik oder einer Notiz steht unter **Verwendet in**, welche Notizen darauf verweisen. Steht der Verweis in der [Anmerkung zu einer Aufgabe](15-aufgaben.md#anmerkungen-zu-einer-aufgabe), erscheint dort die Aufgabe, und ein Klick öffnet sie. Du siehst nur Notizen und Aufgaben, die du lesen darfst.

Mit **Verweis kopieren** kopierst du von dort einen fertigen Verweis. Füg ihn dann im Notiz-Editor mit Strg+V ein (am Handy: lange tippen, **Einfügen**).

> **Gut zu wissen:** Nach dem Update ergänzt die App die Liste **Verwendet in** für ältere Notizen im Hintergrund. Das dauert je nach Menge einen Moment.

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

Oben rechts auf der Notiz, neben **Bearbeiten** und **Versionen**, steht der Knopf **Mehr**. Er öffnet ein kleines Menü mit dem Stand des **Suchindex**, **Neu indexieren**, **Öffentlich teilen** (wenn ein Admin es eingeschaltet hat, siehe [Inhalte öffentlich teilen](21-oeffentlich-teilen.md)), **Später wieder zeigen** (siehe [Später wieder zeigen](25-spaeter-wieder-zeigen.md)), **Verschieben** (in ein anderes Topic, ans Projekt oder in ein anderes Projekt), **Checkliste**, **Archiv** und **Notiz löschen**. Passt es nicht ganz auf den Bildschirm, scrollst du darin weiter; die Seite dahinter bleibt stehen. Hat eine Aktion geklappt, schließt sich das Menü von selbst, und unten steht kurz das Ergebnis; sonst bleibt es offen und sagt, warum. Esc oder ein Klick daneben schließt es wieder. So steht oben auf der Seite gleich der Text.

![Das geöffnete Menü „Mehr“ einer Notiz mit den Abschnitten Suchindex, Öffentlich teilen, Später wieder zeigen, Verschieben, Checkliste, Archiv und Löschen](../../public/hilfe-bilder/notiz-mehr.png)

Unter **Checkliste** führst du eine Notiz mit vielen Kästchen, etwa eine Packliste, als Checkliste: Die Kästchen bleiben in der Notiz abhakbar, stehen aber nicht mehr bei den Aufgaben. Neben dem Titel steht dann **Checkliste**. Mehr dazu unter [Checklisten](15-aufgaben.md#checklisten-kaestchen-die-keine-aufgaben-sind).

Unter **Archiv** räumst du eine erledigte Notiz weg, ohne sie zu löschen: Sie verschwindet aus den Listen und ist für alle nur noch lesbar, bleibt aber in der Suche und unter **Archiv** am Ende der Liste auffindbar. Mehr dazu unter [Notizen und Links archivieren](03-projekte-und-topics.md#notizen-und-links-archivieren).

Löschen nimmt alle Versionen mit und lässt sich nicht rückgängig machen. Die App fragt vorher nach. Verschieben und Löschen siehst du nur, wenn du dort bearbeiten darfst.

Beim Verschieben ziehen Versionen und Aufgaben mit. Wechselst du dabei das Projekt, fragt die App vorher nach: Sie nennt, wer die Notiz danach sieht, und wie viele verlinkte oder eingebettete Inhalte im alten Projekt bleiben. Den Ort wählst du mit der Ortswahl: Suchfeld, zuletzt benutzte Orte und alle Projekte zum Aufklappen (siehe [Ort wählen](03-projekte-und-topics.md#ort-waehlen)). Mehr dazu unter [Inhalte umziehen](03-projekte-und-topics.md#inhalte-umziehen).

## Findet die Suche meine Notiz?

Nach dem Speichern dauert es einen kurzen Moment, bis die Notiz in der Suche auftaucht. Den Stand findest du im Menü **Mehr** bei **Suchindex**. Wartet die Notiz noch oder hat es nicht geklappt, steht neben den Knöpfen zusätzlich ein kleiner Hinweis wie **wird für die Suche vorbereitet** oder **Fehler** (am Handy nur **Fehler**); in der Liste der Notizen ebenso, bis sie fertig ist. Steht dort etwas anderes als **durchsuchbar**, hilft meist **Neu indexieren** im selben Menü (es liest die Notiz noch einmal für die Suche ein). Mehr dazu unter [Suchen](07-suchen.md).

## Tipps für gute Notizen

- **Ein Thema je Notiz,** mit einem Titel, der sagt, worum es geht. „Wartung Gastherme“ findest du leichter als „Heizung 2“.
- **Zwischenüberschriften helfen der Suche.** Die App zerlegt Notizen an den Überschriften und zeigt im Treffer, unter welcher Überschrift er steht.
- **Verweisen statt kopieren:** Liegt ein Vertrag schon als PDF unter **Dateien**, setz einen Verweis darauf, statt den Text abzutippen.
- **Aufgabenlisten** (`- [ ]`) sind echte Aufgaben: Die App sammelt sie im Reiter **Aufgaben**, und du hakst sie in der gelesenen Notiz mit einem Tipp ab. Erledigte sammeln sich dort eingeklappt unter **Erledigt** unter ihrer Liste (siehe [Erledigte in der gelesenen Notiz](15-aufgaben.md#erledigte-in-der-gelesenen-notiz)). Mit `@Freitag` oder `@Name` in der Zeile bekommen sie eine Fälligkeit und eine zuständige Person (siehe [Aufgaben](15-aufgaben.md)).
- **Zeitangaben** wie „Freitag 18 Uhr Kino“ erkennt die App und bietet sie oben in der Notiz als Termin an (siehe [Termine in den Kalender](16-termine-und-kalender.md)).
- **Lange Texte** gliederst du mit Überschriften. In der Ansicht **Geteilt** läuft die Vorschau beim Scrollen mit.

## Typische Stolpersteine

- **„Der Knopf + Notiz fehlt.“** Du darfst an diesem Ort nur lesen.
- **„Meine Änderung ist weg.“** Schau unter **Versionen**. Automatische Stände sind dort zusammengefasst, aber nicht verloren.
- **„Der Editor speichert nicht mehr.“** Steht ein Hinweis, dass die Notiz woanders geändert wurde, wähl eine der beiden Möglichkeiten im Hinweis. Steht **Offline**, warte auf die Verbindung und lass das Fenster offen.
- **„Das Diagramm zeigt eine Fehlermeldung.“** Im Mermaid-Text steckt ein Tippfehler. Probier ihn unter **Grafiken** aus, dort siehst du die Fehlermeldung direkt neben dem Text.
- **„Ein Verweis führt auf Nicht gefunden.“** Das Ziel wurde gelöscht, oder du darfst es nicht sehen.

## Links sammeln

Eine gute Seite im Netz, ein Artikel für später, die Anleitung zu einem Gerät: Solche Adressen sammelst du im Reiter **Links**, direkt neben **Notizen**. Es gibt ihn in jedem Projekt und jedem Topic.

### Einen Link speichern

1. Öffne ein Projekt oder Topic und dann den Reiter **Links**.
2. Drück oben rechts auf **+ Link**. Das Formular klappt auf (gibt es hier und in den Topics noch keinen Link, ist es schon offen).
3. Füg bei **Adresse** die Adresse ein, zum Beispiel `https://example.org/anleitung`.
4. Drück auf **Link speichern**.

Mehr brauchst du nicht. Unter **Titel und Beschreibung** kannst du einen eigenen Titel und ein paar Worte dazu schreiben. Lässt du den Titel leer, sucht die App selbst einen passenden aus (siehe [Sprechende Titel](#sprechende-titel)). Den Knopf **+ Link** siehst du nur, wenn du dort bearbeiten darfst.

Erlaubt sind nur Adressen, die mit `http://` oder `https://` beginnen. Fehlt der Anfang, ergänzt die App `https://`. Adressen mit Name und Passwort darin nimmt die App nicht an. Solche Zugangsdaten gehören nicht in einen Link.

Ist dieselbe Adresse dort schon gespeichert, sagt dir die App das. Du kannst den vorhandenen Link öffnen oder mit **Trotzdem anlegen** einen zweiten speichern.

### Die Liste

Jeder Link zeigt seinen Titel, die Website (zum Beispiel „example.org“), den Anfang der Beschreibung und wer ihn wann gespeichert hat. Ein Tipp auf den Titel öffnet die Seite in einem neuen Tab. Über **Filtern** findest du Links nach Titel, Beschreibung oder Adresse, auch auf den hinteren Seiten einer langen Liste (siehe [Lange Listen](03-projekte-und-topics.md#lange-listen)).

![Der Reiter „Links“ eines Topics mit zwei gespeicherten Links](../../public/hilfe-bilder/links.png)

Dein Browser lädt nichts von der fremden Seite, auch kein Vorschaubild und kein Symbol.

### Die Seite hinter dem Link

Hat ein Admin **Zielseiten gespeicherter Links abrufen** eingeschaltet, holt der Server die Seite hinter jedem Link einmal ab: gleich nach dem Speichern, wenn du die Adresse änderst, und wenn du **Neu abrufen** drückst. Den Text der Seite nimmt er in die Suche auf. Ist der Schalter aus, passiert nichts davon.

Auf der Seite des Links steht unter **Zielseite**, wie es gelaufen ist:

| Anzeige | Bedeutung |
|---|---|
| Wird abgerufen … | Der Abruf läuft oder wartet auf einen neuen Versuch. Die Seite aktualisiert sich von selbst. |
| Abgerufen am … | Geklappt. Unter **Text der Seite** klappst du den gelesenen Text auf. Bei sehr langen Seiten speichert die App nur die ersten 100.000 Zeichen; das steht dann dabei. |
| Abruf fehlgeschlagen | Die Seite war nicht erreichbar oder gibt es nicht mehr. Der Grund steht darunter. |
| Nicht abgerufen — Adresse nicht erlaubt | Die Adresse zeigt ins eigene Netz, zum Beispiel auf den Router oder ein Gerät zu Hause. Solche Ziele ruft der Server nie ab. |
| Abgerufen, aber nicht auswertbar | Zum Beispiel ein Bild, eine sehr große Datei oder eine Seite, die ihren Inhalt erst mit JavaScript aufbaut. |

Mit **Neu abrufen** (bzw. **Jetzt abrufen**) holst du die Seite noch einmal, etwa wenn sie sich geändert hat. Den Knopf siehst du, wenn du dort bearbeiten darfst. In der Liste steht neben dem Link ein kurzer Hinweis wie „Seite abgerufen“.

Hat die App den Titel selbst ausgesucht, nimmt der Link danach den Titel der Seite, wenn der etwas aussagt. Eine leere Beschreibung füllt er mit der Kurzbeschreibung der Seite. Was du selbst eingetragen hast, bleibt immer stehen.

### Sprechende Titel

Lässt du den Titel leer, sucht die App ihn in dieser Reihenfolge aus:

1. den Titel der Seite, wenn ein Admin den Abruf eingeschaltet hat (siehe oben),
2. den Titel, den die teilende App mitgeschickt hat,
3. den Anfang des mitgeschickten Texts bzw. der Beschreibung,
4. sonst die Adresse mit Thema, zum Beispiel „reddit.com · r/Kochen · Sauerteig anfängerfragen“ statt einer langen Adresse voller Zeichen.

Titel, die nichts sagen, überspringt sie: nur der Name der Website („Reddit“, „YouTube“), ein Werbespruch wie „TikTok - Make Your Day“ oder eine Hinweisseite wie „Just a moment…“. Hilft es, setzt sie den Namen der Website davor, etwa „TikTok: Brot backen ohne Kneten“.

Wird der mitgeschickte Text zum Titel und steht darin nichts weiter, zeigt die Liste ihn nur einmal, als Titel. Unter **Bearbeiten** findest du ihn weiter als Beschreibung.

Einen Titel, den du selbst eingetragen oder geändert hast, ändert die App nie. Leerst du das Feld **Titel** unter **Bearbeiten**, sucht sie wieder selbst aus.

Ältere Links mit nichtssagendem Titel bleiben, wie sie sind. Auf ihrer Seite steht unter dem Titel ein **Titelvorschlag**. Mit **Übernehmen** setzt du ihn.

> **Gut zu wissen:** Der Server ruft nur diese eine Seite ab, ohne Anmeldung und ohne Cookies. Bilder, Skripte und weitere Seiten lädt er nicht. Der Betreiber der Seite sieht dabei die Adresse des Servers, aber nichts über dich. Seiten hinter einer Anmeldung liefern deshalb meist nur die Anmeldeseite.

Ist der Link ein **YouTube-Video**, steht auf seiner Seite zusätzlich der Abschnitt **Transkript**. Dort holst du die Untertitel des Videos als durchsuchbaren Text. Wie das geht, steht unter [Audio und Video](22-audio-und-video.md#untertitel-von-youtube).

### Bearbeiten, Verschieben und Löschen

Über **Details** kommst du zum einzelnen Link. Dort kannst du Adresse, Titel und Beschreibung ändern und auf **Speichern** drücken. In einem öffentlich geteilten Topic erinnert dich ein Hinweis daran, dass Besucher die Änderung sehen. Ein leerer Titel heißt: Die App sucht ihn aus. Oben rechts öffnet **Mehr** ein Menü wie bei Notizen: Suchindex, **Verschieben** (in ein anderes Topic oder ein anderes Projekt, der abgerufene Text der Seite zieht mit), **Archiv** (wie bei [Notizen](03-projekte-und-topics.md#notizen-und-links-archivieren)) und **Link löschen**. Die Webseite selbst bleibt davon natürlich unberührt.

### Links finden

Die Suche findet Links nach Titel, Beschreibung und Adresse. Ist der Abruf eingeschaltet, findet sie auch Wörter, die nur auf der Seite selbst stehen. Solche Treffer sind mit „Aus dem Text der abgerufenen Zielseite“ gekennzeichnet. Ein Treffer führt dich immer zum Link in der App. Auch unter **Zuletzt geändert** auf der Übersicht tauchen neue Links auf.

> **Gut zu wissen:** Schreibst du in die Schnellnotiz nur eine Adresse, wird daraus gleich ein Link: Der Knopf heißt dann **Als Link speichern**, daneben steht **Als Notiz anlegen**, falls du doch eine Notiz willst. Am Android-Handy kannst du eine Seite auch direkt an Digital Brain teilen und dort **Als Link speichern** wählen (siehe [Am Handy](11-am-handy.md#teilen-an-digital-brain-android)).
