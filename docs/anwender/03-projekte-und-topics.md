# Projekte und Topics

Alles, was du in Digital Brain ablegst, liegt in einem Projekt. Ein Projekt kannst du in Topics aufteilen. So behältst du die Ordnung, und du kannst genau festlegen, wer was sehen darf.

## Projekte

Ein Projekt ist ein Sammelplatz für ein Vorhaben oder ein Thema, zum Beispiel „Garten“ oder „Hausumbau“. In einem Projekt liegen Notizen, Links, Dateien, Grafiken und Repos.

Jeder, der angemeldet ist, darf Projekte anlegen:

1. Drück in der Seitenleiste unter deinen Projekten auf **+ Projekt** (oder öffne **Projekte** und drück unter der Liste auf **+ Projekt**). Das Formular **Neues Projekt** klappt auf. (Hast du noch kein Projekt, ist es schon offen.)
2. Gib einen **Namen** ein. **Kurzname** und **Beschreibung** sind freiwillig.
3. Drück auf **Projekt anlegen**.

Du bist danach der Eigentümer und hast alle Rechte. Andere lädst du später als Mitglieder ein (siehe [Mitglieder und Rechte](04-mitglieder-und-rechte.md)).

Neue Projekte stehen sofort in der Seitenleiste links. Dort findest du sie wieder, klappst ihre Topics auf und siehst an einem kleinen Punkt, wo seit deinem letzten Besuch jemand anderes etwas geändert hat (siehe [Wo finde ich was?](01-erste-schritte.md#wo-finde-ich-was)).

Der **Kurzname** ist ein Teil der Adresse im Browser, zum Beispiel `hausumbau`. Lässt du ihn leer, bildet die App ihn aus dem Namen. Umlaute schreibt sie dabei aus, aus „Küche“ wird `kueche`. Erlaubt sind kleine Buchstaben, Ziffern und Bindestriche. Ein Projekt-Kurzname gilt für die ganze Installation; ist er schon vergeben, sagt dir die App das.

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
3. Fülle es aus (**Name**, freiwillig **Kurzname** und **Beschreibung**) und drück auf **Topic anlegen**. Klappt etwas nicht, bleibt das Formular mit der Meldung offen.

![Übersicht eines Projekts mit drei Topics und dem Knopf „+ Topic“](../../public/hilfe-bilder/projekt-uebersicht.png)

Notizen, Links, Dateien, Grafiken und Repos kannst du entweder direkt am Projekt oder in einem Topic ablegen.

## Die Abschnitte

Ein Projekt und jedes Topic haben links eine Leiste mit zwei Gruppen. Unter **Inhalt** steht, was dort liegt, unter **Einstellungen**, was du dort einstellen darfst. An **Notizen** und **Aufgaben** steht eine kleine Zahl: wie viele Notizen dort liegen und wie viele Aufgaben noch offen sind.

| Abschnitt | Was du dort findest |
|---|---|
| **Übersicht** | Beschreibung, bei einem Projekt die Topics mit **+ Topic**, zuletzt Geändertes und offene Aufgaben dieses Orts |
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

Ist das Fenster schmaler (oder am Handy), steht statt der Leiste oben eine Zeile, die du seitlich wischst. Die Einstellungen stecken dort hinter **Einstellungen**; darunter erscheint dann eine zweite Zeile mit Profil, Mitglieder, KI-Auswertung sowie Export und Sicherung.

Am Projekt siehst du nur die Inhalte, die direkt dort liegen. Die Inhalte eines Topics liegen im Topic. Wer nur für einzelne Topics eingetragen ist, sieht vom Projekt nur diese Topics.

Neben dem Namen des Projekts oder Topics steht ein Etikett mit deiner Rolle dort, zum Beispiel **Deine Rolle: Verwalten**. Bist du nur für einzelne Topics eingetragen, steht am Projekt **Deine Rolle: nur einzelne Topics**. In der Liste der Topics steht die Rolle nur, wenn sie dort anders ist als im Projekt, etwa **Deine Rolle: Lesen** in einem Topic, in dem du nur lesen darfst. In der Liste **Projekte** trägt jedes Projekt ein kleines Etikett wie **Rolle: Verwalten** (oder **Rolle: einzelne Topics**).

Im Kopf des Projekts steht außerdem **Anheften**. Damit holst du das Projekt in der Seitenleiste nach oben unter **Angeheftet**; ein zweiter Klick löst es wieder. Das gilt nur für dich.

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

Zusätzlich kannst du dem Projekt ein **Symbol** geben, zum Beispiel ein Haus, einen Koffer für die Arbeit oder ein Flugzeug für eine Reise. Unter **Projekt bearbeiten**, **Symbol** wählst du eines aus rund zwei Dutzend Symbolen (jedes hat einen Namen, den du beim Zeigen mit der Maus siehst) oder **Kein Symbol** und drückst **Speichern**. Das Symbol steht dann auf dem farbigen Kästchen: in der Seitenleiste, im Kopf des Projekts, in der Liste **Projekte**, im Baum unter **Notizen** und im Schnellwechsler. Ohne Symbol bleibt es beim Kästchen, in der schmalen Leiste und der Projektliste mit dem Anfangsbuchstaben. Wie die Farbe gilt das Symbol für alle.

![Die Symbolwahl unter „Projekt bearbeiten“: „Kein Symbol“ und die Symbole zur Auswahl](../../public/hilfe-bilder/projekt-symbol.png)

![Einstellungen → Profil eines Projekts: Projekt bearbeiten mit Farbe, Symbol, Sichtbarkeit und Gefahrenbereich, links die Abschnittsleiste](../../public/hilfe-bilder/projekt-einstellungen.png)

> **Vorsicht:** Löschen entfernt alle Inhalte darin und lässt sich nicht rückgängig machen. Die App fragt vorher nach.

Änderst du einen Kurznamen, ändern sich die Adressen im Browser. Gespeicherte Lesezeichen zeigen dann nicht mehr auf das Ziel. Beim Projekt ändern sich auch die Clone-Adressen aller Repos darin. Wer ein Repo schon geklont hat, muss die Adresse in seiner Kopie anpassen. Der Kurzname eines Topics steht nicht in Clone-Adressen. Verweise, die du mit **Verweis einfügen** in Notizen gesetzt hast, bleiben gültig (siehe [Verweise einfügen](05-notizen.md#verweise-einfuegen)).

Damit das nicht aus Versehen passiert, zeigt die App einen Hinweis, sobald du den Kurznamen änderst. Beim Projekt steht dort auch, wie viele Repos betroffen sind. Vor dem **Speichern** fragt sie noch einmal nach.

## Inhalte umziehen

Notizen, Links, Dateien, Grafiken und Repos lassen sich mit **Verschieben** an einen anderen Ort bringen: in ein anderes Topic, direkt ans Projekt oder in ein **anderes Projekt**. Bei Notizen, Links und Dateien steht **Verschieben** im Menü **Mehr** oben rechts, bei Grafiken unter **Bearbeiten** auf der Karte, bei Repos in den **Einstellungen**.

Die Auswahl zeigt alle Orte, an denen du bearbeiten darfst, nach Projekten gruppiert. Das aktuelle Projekt steht oben. Orte, an denen du nur lesen darfst, fehlen. Du brauchst also das Recht **Bearbeiten** am alten **und** am neuen Ort.

Wechselt der Inhalt das Projekt, fragt die App vorher nach. Sie sagt dir, wer ihn danach sieht: die Mitglieder des neuen Projekts, nicht mehr die des alten. Alles, was zum Inhalt gehört, zieht mit um: Versionen, Aufgaben, die automatische Kurzfassung und die Suche. Danach landest du gleich beim Inhalt am neuen Ort.

- **Verweise bleiben gültig.** Verweise auf den Inhalt führen an den neuen Ort. Wer ihn dort nicht lesen darf, sieht ihn nicht.
- **Was eine Notiz verlinkt oder einbettet, bleibt, wo es ist.** Verweist die Notiz auf Inhalte im alten Projekt (auch eingefügte Bilder und Dateien), nennt die Rückfrage, wie viele es sind. Die ziehen nicht mit um. Wer nur das neue Projekt lesen darf, sieht sie nicht.
- **Gleiche Namen:** Gibt es am Ziel im selben Ordner schon eine Datei mit diesem Namen oder im Zielprojekt schon ein Repo mit diesem Kurznamen, lehnt die App ab. Benenne vorher um.
- **Repos:** Die Clone-Adresse enthält den Kurznamen des Projekts. Beim Wechsel des Projekts ändert sie sich deshalb. Die Rückfrage nennt die neue Adresse. Wer schon geklont hat, muss sie in seiner Kopie anpassen.
- **Sicherung nach GitHub und KI-Auswertung** gehören zum Ort, nicht zum Inhalt. Der Inhalt erscheint ab dem nächsten Lauf in der Sicherung des neuen Orts.

Ganze Topics lassen sich nicht in ein anderes Projekt verschieben.

## Exportieren

Du kannst ein Projekt oder ein Topic als ZIP-Datei herunterladen. Darin steht alles so, dass du es auch ohne Digital Brain nutzen kannst: Notizen als Markdown-Dateien, Dateien im Original, Links als Liste, Grafiken als Quelltext und deine Aufgaben als Übersicht.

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
