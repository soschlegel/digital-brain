# Projekte und Topics

Alles, was du in Digital Brain ablegst, liegt in einem Projekt. Ein Projekt kannst du in Topics aufteilen. So behältst du die Ordnung, und du kannst genau festlegen, wer was sehen darf.

## Projekte

Ein Projekt ist ein Sammelplatz für ein Vorhaben oder ein Thema, zum Beispiel „Garten“ oder „Hausumbau“. In einem Projekt liegen Notizen, Links, Dateien, Grafiken und Repos.

Jeder, der angemeldet ist, darf Projekte anlegen:

1. Drück in der Seitenleiste unter deinen Projekten auf **+ Projekt** (oder öffne **Projekte** und drück unter der Liste auf **+ Projekt**). Das Formular **Neues Projekt** klappt auf. (Hast du noch kein Projekt, ist es schon offen.)
2. Gib einen **Namen** ein. Die **Beschreibung** ist freiwillig.
3. Drück auf **Projekt anlegen**.

Du bist danach der Eigentümer und hast alle Rechte. Andere lädst du später als Mitglieder ein (siehe [Mitglieder und Rechte](04-mitglieder-und-rechte.md)).

Neue Projekte stehen sofort in der Seitenleiste links. Dort findest du sie wieder, klappst ihre Topics auf und siehst an einem kleinen Punkt, wo seit deinem letzten Besuch jemand anderes etwas geändert hat (siehe [Wo finde ich was?](01-erste-schritte.md#wo-finde-ich-was)).

Unter **Erweitert** steht der **Kurzname in der Adresse**. Das ist ein Teil der Adresse im Browser, zum Beispiel `hausumbau`. Meist brauchst du ihn nicht: Lässt du ihn leer, bildet die App ihn aus dem Namen. Umlaute schreibt sie dabei aus, aus „Küche“ wird `kueche`. Erlaubt sind kleine Buchstaben, Ziffern und Bindestriche. Ein Projekt-Kurzname gilt für die ganze Installation; ist er schon vergeben, sagt dir die App das.

## Private Projekte

Normalerweise dürfen Admins der Installation in jedes Projekt hineinschauen. Soll das bei einem Projekt nicht so sein, machst du es **privat**. Ein Admin sieht dann nur noch, **dass** es das Projekt gibt: seinen Namen, wem es gehört und wann es angelegt wurde. Notizen, Dateien, Links, Grafiken, Repos, Aufgaben, Topics und Mitglieder bleiben ihm verborgen, auch in der Suche, auf der Übersicht, im Export und über KI-Assistenten.

- **Beim Anlegen:** Setz im Formular **Neues Projekt** (unter **+ Projekt**) den Haken bei **Privates Projekt**.
- **Später:** Öffne das Projekt und links unter **Einstellungen** den Punkt **Profil**. Unter **Sichtbarkeit** steht die Zeile **Privat** mit **Privat schalten** oder **Nicht mehr privat**. Die Zeile sieht nur der Eigentümer. Verwalter und Admins können das nicht ändern.

Private Projekte tragen in der Liste und oben am Projekt die Marke **Privat**, in der Seitenleiste ein kleines Schloss.

Gut zu wissen:

- **Mitglieder sehen weiter alles,** was ihre Rolle erlaubt, auch wenn sie Admin sind. Trägst du einen Admin als Mitglied ein, hat er genau diese Rolle, nicht mehr.
- **Schaltest du ein Projekt erst später privat,** hatten Admins bis dahin Zugriff. Was sie schon gesehen oder heruntergeladen haben, holt der Schalter nicht zurück. Die App fragt deshalb vorher nach.
- **Schaltest du es wieder auf nicht privat,** sehen Admins sofort alles und können es verwalten.
- **Löschen kann ein Admin ein privates Projekt trotzdem**, etwa wenn es niemand mehr nutzt. Er muss dafür den Namen des Projekts eintippen und sieht die Inhalte auch dabei nicht.
- **Ist eine KI-Auswertung eingeschaltet** (siehe [KI-Auswertung](18-ki-auswertung.md)) und ändert ein Admin die Adresse dieses KI-Endpunkts, schaltet die App die KI-Auswertung im privaten Projekt ab. Du wählst sie dann selbst neu.

> **Ehrliche Grenze:** „Privat“ schützt in der App: im Browser, in der Suche, über KI-Assistenten, Git und den Export. Es ist keine Verschlüsselung. Wer den Server selbst betreibt, kommt an die Datenbank, die abgelegten Dateien und die Sicherungen heran und könnte die Inhalte dort lesen. Wer einen KI-Endpunkt betreibt, den du deinem Projekt zuweist, bekommt die Texte, die er auswerten soll. Lege also nur ab, was du dem Betreiber der Installation anvertrauen kannst.

## Topics

Ein Topic ist ein Unterbereich eines Projekts, zum Beispiel „Beete“ und „Gewächshaus“ im Projekt „Garten“. Es gibt nur diese eine Ebene: Topics haben keine weiteren Topics.

Ein Topic legst du an, wenn du Verwalter des Projekts bist:

1. Öffne das Projekt, dann links **Übersicht**. (Aus der Ansicht **Notizen** geht es auch: **+ Topic** unter dem Projekt führt hierher, das Formular ist dann schon offen.)
2. Drück unter der Liste der Topics auf **+ Topic**. Das Formular **Neues Topic** klappt auf (gibt es noch kein Topic, ist es schon offen).
3. Fülle es aus (**Name**, freiwillig **Beschreibung**; den Kurznamen unter **Erweitert** brauchst du meist nicht) und drück auf **Topic anlegen**. Klappt etwas nicht, bleibt das Formular mit der Meldung offen.

![Übersicht eines Projekts mit drei Topics und dem Knopf „+ Topic“](../../public/hilfe-bilder/projekt-uebersicht.png)

Notizen, Links, Dateien, Grafiken und Repos kannst du entweder direkt am Projekt oder in einem Topic ablegen.

## Die Abschnitte

Ein Projekt und jedes Topic haben links eine Leiste mit zwei Gruppen. Unter **Inhalt** steht, was dort liegt, unter **Einstellungen**, was du dort einstellen darfst. An **Notizen** und **Aufgaben** steht eine kleine Zahl: wie viele Notizen dort liegen und wie viele Aufgaben noch offen sind.

| Abschnitt | Was du dort findest |
|---|---|
| **Übersicht** | Beschreibung, bei einem Projekt die Topics mit **+ Topic**, zuletzt Geändertes und die nächsten offenen Aufgaben dieses Orts, die du dort gleich abhaken oder öffnen kannst (siehe [Aufgaben](15-aufgaben.md)), und darunter Aufgaben, die [mit diesem Ort verknüpft](15-aufgaben.md#verknuepfte-projekte) sind. Ist noch nichts da und darfst du dort schreiben, stehen dort **Neue Notiz** und **Datei hochladen** |
| **Notizen** | Deine Texte, siehe [Notizen](05-notizen.md) |
| **Aufgaben** | Alle offenen Aufgaben aus den Notizen, siehe [Aufgaben](15-aufgaben.md) |
| **Links** | Gesammelte Adressen von Webseiten, siehe [Links sammeln](05-notizen.md#links-sammeln) |
| **Dateien** | Hochgeladene Dateien, siehe [Dateien](06-dateien.md) |
| **Grafiken** | Diagramme und Zeichnungen, siehe [Grafiken](08-grafiken.md) |
| **Repos** | Quellcode, siehe [Repos und Git](09-repos-und-git.md) |
| **Profil** (Einstellungen) | Name, Kurzname, Beschreibung, beim Projekt Farbe, Symbol und **Privat**, ganz unten Löschen. Nur für Verwalter |
| **Mitglieder** (Einstellungen) | Wer mitarbeiten darf, nur für Verwalter |
| **KI-Auswertung** (Einstellungen) | Welches Sprachmodell hier arbeiten darf, nur für Verwalter, siehe [KI-Auswertung](18-ki-auswertung.md) |
| **Export und Sicherung** (Einstellungen) | Als ZIP herunterladen und die Sicherung nach GitHub, für alle, die hier etwas sehen |
| **Öffentlich teilen** (Einstellungen, nur Topics) | Das ganze Topic Menschen ohne Konto zeigen, für alle, die dort bearbeiten dürfen (im privaten Projekt nur der Eigentümer). Nur wenn ein Admin öffentliche Links eingeschaltet hat |

Ist das Fenster schmaler (oder am Handy), steht statt der Leiste oben eine Zeile, die du seitlich wischst. Die Einstellungen stecken dort hinter **Einstellungen**; darunter erscheint dann eine zweite Zeile mit Profil, Mitglieder, KI-Auswertung sowie Export und Sicherung.

Alle Reiter mit Inhalten sind gleich aufgebaut: links der Name, rechts das **?** zur Hilfe, **Auswählen** (wo es das gibt) und der Knopf zum Anlegen, zum Beispiel **+ Notiz**, **+ Link** oder **+ Datei**. Filter stehen darunter, sobald es etwas zu filtern gibt.

Am Projekt siehst du nur die Inhalte, die direkt dort liegen; nur **Aufgaben** zeigt auch die aus allen Topics. Die Inhalte eines Topics liegen im Topic. Damit ein leerer Reiter am Projekt nicht täuscht, steht dort eine Zeile wie „6 Notizen in Topics: Garten (5), Keller (1)“. Ein Tipp auf ein Topic führt in dessen Reiter. Genannt wird nur, was du sehen darfst. Auch die Zahl an **Notizen** zählt am Projekt nur die Notizen direkt dort, die Zahl an **Aufgaben** alle. Wer nur für einzelne Topics eingetragen ist, sieht vom Projekt nur diese Topics.

Neben dem Namen des Projekts oder Topics steht ein Etikett mit deiner Rolle dort, zum Beispiel **Deine Rolle: Verwalten**. Bist du nur für einzelne Topics eingetragen, steht am Projekt **Deine Rolle: nur einzelne Topics**. In der Liste der Topics steht die Rolle nur, wenn sie dort anders ist als im Projekt, etwa **Deine Rolle: Lesen** in einem Topic, in dem du nur lesen darfst. In der Liste **Projekte** trägt jedes Projekt ein kleines Etikett wie **Rolle: Verwalten** (oder **Rolle: einzelne Topics**). Am Handy fehlt das Etikett, solange du eine einzelne Notiz, einen Link, eine Datei oder eine Grafik ansiehst, damit der Inhalt höher beginnt. Bei Notizen, Links und Dateien steht die Rolle dann unter **Mehr**.

Im Kopf des Projekts steht außerdem **Anheften** (am Handy hinter dem Knopf mit den drei Punkten **…**, und gar nicht, während du einen einzelnen Inhalt ansiehst). Damit holst du das Projekt in der Seitenleiste nach oben unter **Angeheftet**; ein zweiter Klick löst es wieder. Das gilt nur für dich. Daneben steht **Ausblenden** (siehe unten).

### Lange Listen

Hat ein Reiter mehr als 100 Einträge (bei **Grafiken** mehr als 24), zeigt er sie seitenweise. Unten steht dann zum Beispiel „Seite 2 von 7“ und darunter, welche Einträge du gerade siehst und wie viele es insgesamt sind. Mit **Zurück** und **Weiter** blätterst du. Filter gelten immer für die ganze Liste, nicht nur für die gezeigte Seite. Wechselst du einen Filter, beginnst du wieder auf Seite 1.

![Das Ende einer langen Liste: „Zurück“, „Seite 2 von 3“ mit „101–200 von 240“ und „Weiter“](../../public/hilfe-bilder/blaettern.png)

## Ausblenden

Ein Projekt, das dich gerade nicht betrifft, kannst du **für dich ausblenden**: Drück im Kopf des Projekts auf **Ausblenden** oder am Computer in der Seitenleiste auf das Auge neben dem Projekt (es erscheint, wenn du mit der Maus darauf zeigst). In der Schublade am Handy gibt es das Auge nicht, dort nimmst du den Knopf **…** im Kopf des Projekts und dann **Ausblenden**. Für alle anderen ändert sich nichts, auch nicht an Rechten und Inhalten.

Unten erscheint danach für ein paar Sekunden die Meldung **„Name“ ausgeblendet** mit **Rückgängig**. Hast du dich vertippt, holst du das Projekt damit sofort zurück.

Ein ausgeblendetes Projekt

- fehlt in der Seitenleiste (außer du stehst gerade darin, dann steht es blass mit **Ausgeblendet**),
- steht in der Liste **Projekte** ganz unten im eingeklappten Bereich **Ausgeblendet**,
- fehlt in „Zuletzt geändert“, unter **Heute** und bei den offenen Aufgaben der Übersicht,
- bekommt keinen Punkt für Neues und schickt dir keine Erinnerungen,
- steht im Baum unter **Notizen** hinter **Ausgeblendete zeigen**.

Erreichbar bleibt es über seine Adresse, die [Suche](07-suchen.md) und den Schnellwechsler (dort mit dem Hinweis „ausgeblendet“ weiter unten). Ein angeheftetes Projekt verliert beim Ausblenden die Anheftung; heftest du es wieder an, ist es auch wieder eingeblendet.

Wieder einblenden: im Kopf des Projekts **Ausgeblendet · Einblenden**, in der Liste **Projekte** unter **Ausgeblendet** auf **Einblenden** oder unter **Einstellungen** → **Navigation** in der Liste **Ausgeblendete Projekte**.

## Archivieren

Ist ein Vorhaben abgeschlossen, kannst du das Projekt **archivieren**. Es bleibt vollständig erhalten, ist dann aber für **alle** nur noch lesbar, egal welche Rolle jemand hat, auch über KI-Assistenten und Git.

1. Öffne das Projekt und links unter **Einstellungen** den Punkt **Profil**.
2. Drück in der Zeile **Archivieren** auf **Archivieren**. Die App erklärt vorher, was passiert, und fragt nach.

Archivieren darf, wer das Projekt verwalten darf. Ein privates Projekt archiviert nur sein Eigentümer.

Im archivierten Projekt

- steht neben dem Namen **Archiviert**, oben ein Hinweis; die Knöpfe zum Anlegen und Bearbeiten sind weg,
- zeigt dein Rollen-Etikett als Verwalter **Verwalten (archiviert)**: Ändern geht nicht, Wiederherstellen und Löschen schon. Alle anderen sehen dort **Lesen**,
- geht weiter: lesen, suchen, als ZIP exportieren, anheften und ausblenden, Mitglieder ansehen,
- geht nicht mehr: Notizen, Dateien, Links, Grafiken und Repos anlegen, ändern, verschieben oder löschen, Aufgaben abhaken, Topics anlegen oder ändern, Mitglieder ändern, Termine eintragen, Inhalte hinein oder heraus verschieben, die KI-Auswertung oder die Sicherung nach GitHub ändern,
- ruht die Arbeit im Hintergrund: keine Erinnerungen, kein Abholen von Spiegeln, keine Sicherung nach GitHub, keine neuen KI-Kurzfassungen, kein Abruf von Webseiten.

In der Liste **Projekte** stehen archivierte Projekte im eingeklappten Bereich **Archiv**, in der Seitenleiste fehlen sie (außer du stehst gerade darin). Als Ziel beim Verschieben oder für Schnellnotizen kannst du sie nicht wählen. In der [Suche](07-suchen.md) sind sie dabei, aber hinter den übrigen Treffern.

**Wiederherstellen** geht an derselben Stelle (**Einstellungen** → **Profil**, Zeile **Archiviert**). Danach ist alles wieder wie vorher. Löschen kannst du ein archiviertes Projekt ebenfalls dort.

![Liste „Projekte“ mit den aufgeklappten Bereichen „Archiv“ und „Ausgeblendet“](../../public/hilfe-bilder/projekte-archiv.png)

![Ein archiviertes Projekt: Etikett „Archiviert“ und der Hinweis, was noch geht](../../public/hilfe-bilder/projekt-archiviert.png)

### Topics archivieren

Auch ein einzelnes **Topic** lässt sich archivieren, wenn sein Thema erledigt ist, das Projekt aber weiterläuft. Es gilt dasselbe wie beim Projekt: Das Topic ist für **alle** nur noch lesbar, bis jemand es wiederherstellt.

1. Öffne das Topic und links unter **Einstellungen** den Punkt **Profil**.
2. Drück in der Karte **Archiv** auf **Archivieren** und bestätige die Rückfrage.

Archivieren und wiederherstellen darf, wer das Topic verwalten darf. In einem archivierten Projekt geht das nicht: Dort zählt das Archiv des Projekts.

Ein archiviertes Topic

- fehlt in der Seitenleiste und in der Liste **Topics** des Projekts. Dort steht es eingeklappt unter **Archivierte Topics**,
- zeigt beim Öffnen oben einen Hinweis und neben dem Namen **Archiviert**,
- lässt sich lesen, durchsuchen und exportieren, aber nichts darin anlegen, ändern, verschieben oder abhaken,
- taucht nicht mehr unter **Aufgaben**, in **Heute** und in den Erinnerungen auf und ist kein Ziel beim Verschieben oder für Schnellnotizen,
- steht in der [Suche](07-suchen.md) hinter den übrigen Treffern, gekennzeichnet mit **archiviert**.

Ist das Topic dein Schnelleingang, ist der Eingang so lange nicht verfügbar.

**Wiederherstellen** geht an derselben Stelle. Löschen kann ein Verwalter des Projekts das Topic auch im Archiv.

### Notizen und Links archivieren

Einzelne **Notizen** und **Links** kannst du archivieren, statt sie zu löschen, zum Beispiel ein abgeschlossenes Protokoll.

- Öffne die Notiz bzw. den Link, dann **Mehr** → **Archiv** → **Archivieren**.
- Mehrere auf einmal: In der Liste **Auswählen** drücken, Einträge antippen, unten **Archivieren**.

Archivieren darf, wer dort bearbeiten darf. In einem archivierten Projekt oder Topic geht es nicht.

Eine archivierte Notiz bzw. ein archivierter Link

- verschwindet aus den Listen und aus **Zuletzt geändert**. Unter der Liste steht dann **Archiv** mit der Zahl. Dort findest du alles Archivierte dieses Orts,
- ist für alle nur lesbar: Bearbeiten, Kästchen abhaken, Stichworte, Verschieben und Löschen gehen nicht,
- nimmt ihre Kästchen aus **Aufgaben**, **Heute** und den Erinnerungen,
- steht in der [Suche](07-suchen.md) weiter unten, gekennzeichnet mit **archiviert**,
- behält ihre öffentlichen Links. Neue lassen sich nicht anlegen. Ist das ganze Topic öffentlich geteilt, verschwindet sie dort.

Deine eigene Wiedervorlage kannst du weiter setzen. **Wiederherstellen** steht im Hinweis oben auf der Seite, für mehrere in der Liste **Archiv** über **Auswählen** → **Wiederherstellen**. Ist das Topic öffentlich geteilt, steht dort ein Hinweis: Der Eintrag wird damit wieder für Besucher mit dem Link sichtbar (siehe [Hinweis beim Anlegen](21-oeffentlich-teilen.md#hinweis-beim-anlegen)).

![Eine archivierte Notiz: oben der Hinweis mit „Wiederherstellen“, kein Knopf „Bearbeiten“](../../public/hilfe-bilder/notiz-archiviert.png)

## Wie ordne ich sinnvoll?

Es gibt kein richtig oder falsch. Diese Faustregeln helfen:

- **Ein Projekt je Lebensbereich oder Vorhaben,** zum Beispiel „Haus & Garten“, „Rezepte“, „Urlaub 2027“. Wer mitarbeitet, ist meist pro Projekt gleich.
- **Ein Topic je Unterthema,** das man getrennt findet oder getrennt freigibt, zum Beispiel „Heizung“ und „Garten“.
- **Rechte bestimmen die Grenzen.** Soll jemand etwas nicht sehen, gehört es in ein eigenes Topic (oder Projekt). Rechte gibt es nur für ganze Projekte und Topics, nicht für einzelne Notizen.
- **Ein Topic „Eingang“** ist praktisch für Schnellnotizen und Geteiltes vom Handy, die du später einsortierst.
- Lieber wenige Topics mit guten Namen als viele kleine. Die Suche findet Inhalte ohnehin über alle Topics hinweg.

## Einstellungen eines Projekts

Als Verwalter findest du links unter **Einstellungen** den Punkt **Profil**. Dort änderst du Namen, Kurzname und Beschreibung eines Projekts oder Topics (**Speichern**). Danach bleibst du auf dem Profil. Ganz unten im **Gefahrenbereich** steht **Projekt löschen** beziehungsweise **Topic löschen**. Ein Topic löschen darf nur, wer das ganze Projekt verwaltet.

### Farbe und Symbol

Ein Projekt hat außerdem eine **Farbe**. Sie steht als Kästchen in der Seitenleiste, im Kopf des Projekts, in der Liste **Projekte** und als Punkt neben dem Ort in „Zuletzt geändert“ und in den Suchtreffern. So erkennst du auf einen Blick, wohin etwas gehört. Neue Projekte bekommen von selbst eine Farbe, die in deiner Installation gerade am seltensten vorkommt — so sehen die ersten Projekte gleich verschieden aus; unter **Projekt bearbeiten**, **Farbe** wählst du eine der zehn Farben aus (mit der Maus oder mit den Pfeiltasten) und drückst **Speichern**. Die Farbe gilt für alle, die das Projekt sehen. Neben jeder Farbe steht immer auch der Name, du musst die Farben also nicht unterscheiden können.

Zusätzlich kannst du dem Projekt ein **Symbol** geben, zum Beispiel ein Haus, einen Koffer für die Arbeit oder ein Flugzeug für eine Reise. Unter **Projekt bearbeiten**, **Symbol** wählst du eines aus rund zwei Dutzend Symbolen (jedes hat einen Namen, den du beim Zeigen mit der Maus siehst) oder **Kein Symbol** und drückst **Speichern**. Das Symbol steht dann auf dem farbigen Kästchen: in der Seitenleiste, im Kopf des Projekts, in der Liste **Projekte**, im Baum unter **Notizen**, bei der Wahl eines Orts und im Schnellwechsler. Ohne Symbol steht dort überall der Anfangsbuchstabe. Wie die Farbe gilt das Symbol für alle.

![Die Symbolwahl unter „Projekt bearbeiten“: „Kein Symbol“ und die Symbole zur Auswahl](../../public/hilfe-bilder/projekt-symbol.png)

![Einstellungen → Profil eines Projekts: Projekt bearbeiten mit Farbe, Symbol, Sichtbarkeit und Gefahrenbereich, links die Abschnittsleiste](../../public/hilfe-bilder/projekt-einstellungen.png)

> **Vorsicht:** Löschen entfernt alle Inhalte darin und lässt sich nicht rückgängig machen. Die App fragt vorher nach.

Änderst du einen Kurznamen, ändern sich die Adressen im Browser. Gespeicherte Lesezeichen zeigen dann nicht mehr auf das Ziel. Beim Projekt ändern sich auch die Clone-Adressen aller Repos darin. Wer ein Repo schon geklont hat, muss die Adresse in seiner Kopie anpassen. Der Kurzname eines Topics steht nicht in Clone-Adressen. Verweise, die du mit **Verweis einfügen** in Notizen gesetzt hast, bleiben gültig (siehe [Verweise einfügen](05-notizen.md#verweise-einfuegen)).

Damit das nicht aus Versehen passiert, zeigt die App einen Hinweis, sobald du den Kurznamen änderst. Beim Projekt steht dort auch, wie viele Repos betroffen sind. Vor dem **Speichern** fragt sie noch einmal nach.

## Inhalte umziehen

Notizen, Links, Dateien, Grafiken und Repos lassen sich mit **Verschieben** an einen anderen Ort bringen: in ein anderes Topic, direkt ans Projekt oder in ein **anderes Projekt**. Bei Notizen, Links und Dateien steht **Verschieben** im Menü **Mehr** oben rechts, bei Grafiken unter **Bearbeiten** auf der Karte, bei Repos in den **Einstellungen**.

Den neuen Ort wählst du mit der Ortswahl (siehe [Ort wählen](#ort-waehlen)). Sie zeigt alle Orte, an denen du bearbeiten darfst; das aktuelle Projekt steht oben. Orte, an denen du nur lesen darfst, und archivierte Projekte fehlen. Du brauchst also das Recht **Bearbeiten** am alten **und** am neuen Ort.

Wechselt der Inhalt das Projekt, fragt die App vorher nach. Sie sagt dir, wer ihn danach sieht: die Mitglieder des neuen Projekts, nicht mehr die des alten. Alles, was zum Inhalt gehört, zieht mit um: Versionen, Aufgaben, die automatische Kurzfassung und die Suche. Danach landest du gleich beim Inhalt am neuen Ort.

Ist das neue Topic **öffentlich geteilt**, fragt die App ebenfalls nach: Der Inhalt wird dort öffentlich (siehe [Ein ganzes Topic teilen](21-oeffentlich-teilen.md#ein-ganzes-topic-teilen)). Repos sind davon ausgenommen.

- **Verweise bleiben gültig.** Verweise auf den Inhalt führen an den neuen Ort. Wer ihn dort nicht lesen darf, sieht ihn nicht.
- **Eingefügte Bilder und Dateien einer Notiz ziehen mit um**, wenn nur diese Notiz sie verwendet. Gibt es am Ziel schon eine Datei mit demselben Namen, bleibt der Anhang am alten Ort. Unter der Ortswahl steht, wie viele Anhänge es betrifft. Blieb einer zurück, steht das nach dem Umzug über der Notiz, mit Grund und Link zur Datei.
- **Was eine Notiz sonst verlinkt, bleibt, wo es ist.** Verweist die Notiz auf Inhalte im alten Projekt, nennt die Rückfrage, wie viele es sind. Die ziehen nicht mit um. Wer nur das neue Projekt lesen darf, sieht sie nicht.
- **Gleiche Namen:** Gibt es am Ziel im selben Ordner schon eine Datei mit diesem Namen oder im Zielprojekt schon ein Repo mit diesem Kurznamen, lehnt die App ab. Benenne vorher um.
- **Repos:** Die Clone-Adresse enthält den Kurznamen des Projekts. Beim Wechsel des Projekts ändert sie sich deshalb. Die Rückfrage nennt die neue Adresse. Wer schon geklont hat, muss sie in seiner Kopie anpassen.
- **Sicherung nach GitHub und KI-Auswertung** gehören zum Ort, nicht zum Inhalt. Der Inhalt erscheint ab dem nächsten Lauf in der Sicherung des neuen Orts.

Ganze Topics lassen sich nicht in ein anderes Projekt verschieben.

### Mehrere auf einmal verschieben

Räumst du ein Sammel-Topic wie „Braindump“ auf, musst du nicht jeden Eintrag einzeln öffnen. In den Listen **Notizen**, **Links**, **Dateien** und **Grafiken** steht oben rechts der Knopf **Auswählen** (nur wenn du dort bearbeiten darfst). Unter **Notizen** in der Seitenleiste gibt es ihn auch, sobald du links einen Ort gewählt hast:

1. Drück auf **Auswählen**. Jede Zeile bekommt ein Kästchen. Ein Tipp auf die Zeile wählt sie aus, statt sie zu öffnen. **Alle** wählt die ganze Liste, **Keine** hebt die Auswahl auf, **Fertig** beendet das Auswählen. Hat die Liste mehrere Seiten, heißt der Knopf **Alle auf dieser Seite**: Ausgewählt und verschoben wird nur, was du gerade siehst. Blätterst du weiter, beginnt die Auswahl neu.
2. Unten steht eine Leiste mit der Zahl, etwa „3 ausgewählt“, und **Verschieben …**.
3. **Verschieben …** öffnet gleich die Ortswahl (siehe [Ort wählen](#ort-waehlen)). Am Handy kommt die Tastatur erst, wenn du ins Suchfeld tippst.
4. Danach siehst du eine kurze Vorschau: was sich verschieben lässt, was schon dort liegt und was nicht geht und warum (zum Beispiel „Am bisherigen Ort darfst du nur lesen“ oder eine gleichnamige Datei am Ziel). Darunter stehen besondere Folgen, etwa wer die Einträge danach sieht, dass ein öffentlicher Link erlischt oder dass das Ziel-Topic öffentlich geteilt ist.
5. **3 Einträge verschieben** führt es aus. Unten erscheint „3 verschoben nach …“ mit **Öffnen**. Was nicht ging, steht danach über der Liste, bis du **Schließen** drückst.

![Auswählen am Handy: zwei Notizen mit Haken, unten die Leiste mit „2 ausgewählt“, „Archivieren“ und „Verschieben …“](../../public/hilfe-bilder/mobil-auswahl.png)

![Die Vorschau „2 Einträge verschieben“ nach „Haus & Garten › Küche“ mit den Folgen für jeden Eintrag](../../public/hilfe-bilder/verschieben-vorschau.png)

Jeder Eintrag zieht für sich um, mit denselben Regeln wie oben. Klappt einer nicht, ziehen die anderen trotzdem um.

**Eingefügte Bilder und Dateien:** Bilder, die du in eine Notiz eingefügt hast, liegen im Ordner **Notizen-Anhänge** am Ort der Notiz (siehe [Bilder und Dateien einfügen](05-notizen.md#bilder-und-dateien-einfuegen)). Die App nimmt sie mit, wenn nur diese Notiz sie verwendet. Beim Verschieben mehrerer Einträge kannst du das abschalten: Den Schalter dafür (**Eingebettete Bilder und Anhänge mitnehmen**) siehst du in der Vorschau; er ist von Anfang an an. Verwendet auch eine andere Notiz das Bild, bleibt es am alten Ort, und die Vorschau sagt das. Das Bild erscheint in der Notiz weiter, nur sieht es dann nicht, wer ausschließlich den neuen Ort lesen darf.

> **Gut zu wissen:** Ohne JavaScript gibt es den Knopf **Auswählen** nicht. Einzelne Einträge verschiebst du dann wie gewohnt über **Mehr**.

## Ort wählen

Überall, wo du ein Projekt oder Topic als Ort wählst (beim Verschieben, bei der Schnellnotiz unter **Ablegen in**, beim Teilen vom Handy, beim Übernehmen aus Posteingang und Transfer und im Filter der Suche), steht ein Knopf mit dem gewählten Ort, zum Beispiel „Haus & Garten › Garten“. Ein Druck darauf öffnet die Ortswahl:

- **Öffentlich geteilt:** Wählst du beim Anlegen ein öffentlich geteiltes Topic, erscheint darunter ein Hinweis (siehe [Hinweis beim Anlegen](21-oeffentlich-teilen.md#hinweis-beim-anlegen)).
- **Suchfeld:** Tipp einfach los. Gesucht wird in Projekten **und** Topics, auch beides zusammen („garten beete“). Die passenden Stellen sind markiert.
- **Zuletzt benutzt:** oben die Orte, in denen du zuletzt warst.
- **Baum:** darunter alle Projekte. Ein Druck auf ein Projekt klappt es auf: **Direkt am Projekt** und seine Topics.
- **Ausgeblendete Projekte** stehen erst nach **Alle zeigen** dabei.

Mit der Tastatur: Pfeil hoch und runter wandert durch die Liste, Pfeil rechts und links klappt ein Projekt auf und zu, Enter wählt, Escape schließt ohne Änderung.

Am Handy öffnet sich die Ortswahl über den ganzen Bildschirm, mit großem Suchfeld: erst die Projekte, nach einem Tipp auf ein Projekt seine Orte, mit **Alle Projekte** geht es zurück. Die Tastatur springt dabei nicht von selbst auf, damit du **Zuletzt benutzt** gleich siehst. Zum Suchen tipp oben ins Suchfeld.

![Die Ortswahl beim Verschieben: Suchfeld mit „gar“, darunter die passenden Orte](../../public/hilfe-bilder/ortswahl.png)

![Die Ortswahl am Handy über den ganzen Bildschirm](../../public/hilfe-bilder/mobil-ortswahl.png)

## Exportieren

Du kannst ein Projekt oder ein Topic als ZIP-Datei herunterladen. Darin steht alles so, dass du es auch ohne Digital Brain nutzen kannst: Notizen als Markdown-Dateien, Dateien im Original, Links als Liste, Grafiken als Quelltext und deine Aufgaben mit ihren Anmerkungen als Übersicht.

1. Öffne das Projekt oder Topic und links unter **Einstellungen** den Punkt **Export und Sicherung**. Den siehst du überall, wo du etwas lesen darfst.
2. Drück in der Zeile **Als ZIP exportieren** auf **Exportieren …**. Die App zeigt dir, wie viele Notizen, Dateien, Links und Grafiken hineinkommen und wie groß das ungefähr wird.
3. Drück auf **Als ZIP herunterladen**. Der Browser lädt die Datei wie jeden anderen Download.

Gut zu wissen:

- Exportiert wird genau das, was **du lesen darfst**. Beim Projekt sind alle Topics dabei, die du lesen darfst, jedes in einem eigenen Ordner unter `topics`.
- Verweise zwischen deinen Inhalten (zum Beispiel ein Bild in einer Notiz) zeigen im ZIP auf die passende Datei im ZIP. Verweise auf Inhalte, die nicht im Export liegen, bleiben, wie sie sind. Die Datei `README.md` im ZIP zählt sie.
- **Nicht** im Export: ältere Versionen, die Git-Repositories selbst (nur ihre Clone-Adressen), der abgerufene Text von Webseiten, Mitglieder und Rechte.
- Ist ein Projekt sehr groß, sagt dir die App das vor dem Start. Exportiere dann die Topics einzeln.
- Ein Export ist keine Sicherung. Zurückspielen in die App kannst du ihn nicht.

![Einstellungen → Export und Sicherung mit den Zeilen „Als ZIP exportieren“ und „Sicherung nach GitHub“](../../public/hilfe-bilder/projekt-sicherung.png)

Denselben Inhalt kannst du auch laufend in ein privates Repository bei GitHub sichern lassen, siehe [Sicherung nach GitHub](19-sicherung-nach-github.md).

## Typische Stolpersteine

- **„Ich sehe ein Projekt, aber keine Inhalte.“** Du bist nur für einzelne Topics eingetragen. Dann siehst du vom Projekt nur deren Namen.
- **„Der Knopf + Topic fehlt.“** Topics anlegen darf nur, wer das Projekt verwalten darf.
- **„Mitglieder und Profil fehlen.“** Diese Einstellungen siehst du nur dort, wo du verwalten darfst. **Export und Sicherung** steht trotzdem da.
- **„Wo ist das Formular zum Bearbeiten hin?“** Es stand früher auf der Übersicht. Jetzt findest du es links unter **Einstellungen** → **Profil**.
- **„Ich finde einen Inhalt nicht mehr.“** Probier die [Suche](07-suchen.md). Sie durchsucht alle Projekte und Topics, die du lesen darfst.
- **„Ein Projekt ist aus der Seitenleiste verschwunden.“** Wahrscheinlich hast du es ausgeblendet oder jemand hat es archiviert. Schau in der Liste **Projekte** unter **Ausgeblendet** bzw. **Archiv**.
- **„Ich kann nichts mehr ändern, obwohl ich Verwalter bin.“** Das Projekt ist archiviert. Oben steht ein Hinweis; wiederherstellen kannst du es unter **Einstellungen** → **Profil**.
