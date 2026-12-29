# Erste Schritte

Digital Brain ist dein gemeinsamer Ablageort für Notizen, Links, Dateien, Grafiken und Quellcode. Du findest alles wieder, auch wenn du dich nur sinngemäß erinnerst. Hier lernst du, wie du hineinkommst, wie die Teile zusammenhängen und wo du dich zurechtfindest.

## Anmelden

Du kannst dich nur anmelden, wenn jemand dich eingeladen hat. Die Einladung ist deine E-Mail-Adresse: Ein Admin trägt sie ein, mehr musst du nicht tun.

1. Öffne die Adresse deiner Installation, zum Beispiel `https://brain.example.de`.
2. Wähle **Mit GitHub anmelden** oder **Mit Google anmelden**. Es zählt die E-Mail-Adresse deines Kontos bei diesem Anbieter. Sie muss dieselbe sein, mit der du eingeladen wurdest.
3. Hast du die Zwei-Faktor-Anmeldung eingerichtet, fragt dich die App danach noch nach einem Code. Mehr dazu steht unter [Zwei-Faktor-Anmeldung](02-zwei-faktor-anmeldung.md).

Kommt die Meldung „Diese E-Mail-Adresse ist nicht eingeladen oder gesperrt“, frag bei einem Admin nach. Oft liegt es an einer anderen Adresse beim Anbieter, zum Beispiel einer privaten statt der beruflichen.

Wolltest du eine bestimmte Seite öffnen, bevor du angemeldet warst? Nach der Anmeldung landest du genau dort.

> **Gut zu wissen:** Abmelden kannst du jederzeit über das Konto-Menü unten in der Seitenleiste (der runde Knopf mit deinem Anfangsbuchstaben) und dort **Abmelden**. Auf dem Handy findest du den Knopf unter **Mehr**. Angemeldet bleibst du sonst etwa 30 Tage.

## So hängt alles zusammen

Digital Brain besteht aus wenigen Bausteinen. Wenn du sie kennst, verstehst du jede Seite:

| Baustein | Was es ist | Mehr dazu |
|---|---|---|
| **Projekt** | Ein Sammelplatz für ein Vorhaben, zum Beispiel „Haus & Garten“. Alles liegt in einem Projekt. | [Projekte und Topics](03-projekte-und-topics.md) |
| **Topic** | Ein Unterbereich eines Projekts, zum Beispiel „Heizung“. Es gibt nur diese eine Ebene. | [Projekte und Topics](03-projekte-und-topics.md#topics) |
| **Rechte** | Wer ein Projekt oder Topic lesen, bearbeiten oder verwalten darf. | [Mitglieder und Rechte](04-mitglieder-und-rechte.md) |
| **Inhalte** | Notizen, Links, Dateien, Grafiken und Repos. Sie liegen direkt am Projekt oder in einem Topic. | [Notizen](05-notizen.md), [Dateien](06-dateien.md), [Grafiken](08-grafiken.md), [Repos](09-repos-und-git.md) |
| **Aufgaben und Termine** | Zeilen wie `- [ ] Milch kaufen` in Notizen sind Aufgaben; Zeitangaben wie „Freitag 18 Uhr“ schlägt die App als Termin vor. | [Aufgaben](15-aufgaben.md), [Termine](16-termine-und-kalender.md) |
| **Suchindex** | Die App liest jeden Inhalt nach dem Speichern ein, damit die Suche ihn findet. Das dauert einen Moment. | [Suchen](07-suchen.md) |
| **Transfer** | Deine persönliche Ablage, um Dinge zwischen deinen eigenen Geräten weiterzugeben. Gehört zu keinem Projekt. | [Transfer](10-transfer.md) |
| **API-Key** | Ein Schlüssel, mit dem ein Programm in deinem Namen zugreift: ein KI-Assistent oder Git. Er darf nie mehr als du. | [Einstellungen und API-Keys](13-einstellungen-und-api-keys.md) |
| **KI-Assistent** | Zum Beispiel Claude. Er sucht mit deinem API-Key in Digital Brain und formuliert die Antworten. | [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md) |

Ein Beispiel, wie das zusammenspielt:

1. Anna legt das Projekt „Haus & Garten“ an und darin die Topics „Garten“, „Heizung“ und „Küche“.
2. Sie lädt den Wartungsvertrag der Heizung als PDF ins Topic „Heizung“ und schreibt dort eine Notiz „Wartung Gastherme“, die auf das PDF verweist.
3. Ben ist Mitglied mit der Rolle **Bearbeiten**. Er sieht beides und kann ergänzen.
4. Kurz darauf findet die Suche die Notiz und das PDF, auch mit der Frage „Wann muss die Therme gewartet werden?“.
5. Anna legt einen API-Key nur mit **Lesen** für „Haus & Garten“ an und verbindet Claude damit. Claude kann jetzt dieselbe Frage beantworten und dabei auf die Notiz verweisen. Ändern oder löschen kann er nichts.

## Die Übersicht

Die **Übersicht** ist deine Startseite. Du erreichst sie jederzeit über das Logo oder den Punkt **Übersicht**. Oben stehen Kacheln, darunter was heute ansteht und dann das Neueste:

- **Heute** (Kachel): Wie viele Aufgaben heute fällig und wie viele überfällig sind, zum Beispiel „3 fällig · 6 überfällig“, mit den ersten davon. Ein Klick springt zum Abschnitt **Heute** darunter.
- **Posteingang:** Nur wenn dein Postfach verbunden ist: wie viele Mails du noch nicht übernommen hast (siehe [Posteingang](20-posteingang.md)).
- **Transfer:** Wie viele Einträge in deinem Transfer liegen und von welchem Gerät der neueste kam (siehe [Transfer zwischen Geräten](10-transfer.md)).
- **Heute:** Was heute fällig und was überfällig ist, zum Abhaken, dazu die nächste Aufgabe (siehe [Erinnerungen](17-erinnerungen.md)).
- **Zuletzt geändert:** Die acht jüngsten Notizen, Links, Dateien, Grafiken und Pushes aus allem, was du lesen darfst. Links zeigt ein Symbol die Art: beschriebenes Blatt für eine Notiz, leeres Blatt für eine Datei (Bilder haben ein eigenes), Lesezeichen für einen Link, verbundene Kästen für eine Grafik, eine Verzweigung für ein Repo. Darunter steht der Ort mit einem Farbpunkt des Projekts, rechts, wann es war, zum Beispiel „vor 2 Std.“ oder „gestern“, ab einer Woche das Datum. Die genaue Uhrzeit siehst du, wenn du mit der Maus darauf zeigst. Hat jemand anderes etwas geändert, steht sein Name dabei; deine eigenen Änderungen stehen ohne Namen.
- **Schnellnotiz:** Ein Textfeld für schnelle Gedanken. Du schreibst, wählst bei **Ablegen in** das Projekt oder Topic und drückst **Notiz anlegen**. Mit Strg+Enter geht es noch schneller. Den Titel kannst du leer lassen, dann nimmt die App die erste Zeile. Steht im Feld nur eine Adresse wie `https://example.org/artikel`, kannst du sie mit **Als Link speichern** in die Sammlung legen (siehe [Links sammeln](05-notizen.md#links-sammeln)). Stellst du oben von **Notiz** auf **Aufgabe** um, wird aus deiner Zeile eine Aufgabe (siehe [Schnell eine Aufgabe anlegen](15-aufgaben.md#schnell-eine-aufgabe-anlegen)).
- **Wieder da:** Nur wenn es etwas gibt: Notizen, Links und Dateien, die du dir mit **Später wieder zeigen** für heute oder früher gemerkt hast, mit **Gesehen** und **Später** (siehe [Später wieder zeigen](25-spaeter-wieder-zeigen.md)).
- **Weitere offene Aufgaben:** Ganz unten die übrigen offenen Aufgaben aus allen Notizen, die du sehen darfst, deine eigenen zuerst. **Alle Aufgaben** führt zur Seite mit allen Aufgaben (siehe [Aufgaben](15-aufgaben.md)).

![Die Übersicht mit Seitenleiste, Kacheln, „Heute“ mit einer fälligen und einer überfälligen Aufgabe, „Zuletzt geändert“ und Schnellnotiz](../../public/hilfe-bilder/uebersicht.png)

Am Handy sind die Kacheln kleiner, und die Schnellnotiz ist zuerst nur eine Zeile. Direkt darunter steht **Heute**. Tippst du hinein, klappt sie mit **Ablegen in** und dem Knopf auf.

Hast du noch kein Projekt, erscheint stattdessen ein Willkommensfeld. Dort kannst du mit **Erstes Projekt anlegen** loslegen. Wurdest du zu einem Projekt eingeladen, taucht es hier auf, sobald dich jemand als Mitglied einträgt.

Die Listen aktualisieren sich von selbst. Hat jemand anderes oder ein anderes Gerät etwas geändert, siehst du es nach kurzer Zeit ohne Neuladen.

> **Tipp:** Die Schnellnotiz merkt sich, wo du zuletzt abgelegt hast und ob zuletzt **Notiz** oder **Aufgabe** gewählt war. Für ein Sammel-Topic wie „Eingang“ musst du das Ziel also nur einmal wählen.

Noch schneller geht es mit einem festen **Schnelleingang**: Du legst unter **Einstellungen → Schnelleingang** einen Ort fest, zum Beispiel ein Topic „Braindump“. Dann fragt die Schnellnotiz weder nach Titel noch nach Ort. Du schreibst und drückst **Sichern**, fertig. Darunter steht **Landet in: …** mit **ändern**, falls du ausnahmsweise woandershin willst. Ins Feld **Wofür?** kannst du ein Stichwort schreiben, es darf auch leer bleiben. Unten erscheint kurz **Gesichert in …** mit **Öffnen** und **Rückgängig**. Wie das am Handy aussieht, auch mit Teilen, steht unter [Schnelleingang ohne Rückfrage](11-am-handy.md#schnelleingang-ohne-rueckfrage).

Statt zu tippen kannst du auch sprechen: Neben dem Feld steht **Diktieren** (am Handy nur ein Mikrofon), wenn dein Browser Spracherkennung anbietet (zum Beispiel Chrome). Der Text erscheint beim Sprechen im Feld, gesichert wird erst mit dem Knopf. Mehr unter [Diktieren](22-audio-und-video.md#diktieren).

## Ruhige Startansicht

Dir ist die Übersicht zu voll? Unter **Einstellungen → Darstellung** stellst du bei **Startansicht** von **Übersicht (alles)** auf **Ruhig** um. Das gilt nur für dich, auf allen deinen Geräten. Deine Startseite heißt dann **Heute** und zeigt nur drei Dinge:

- **Das Eingabefeld**, genau wie sonst: mit Notiz oder Aufgabe, deinem Schnelleingang und **Diktieren**, wo der Browser es anbietet.
- **Heute:** höchstens drei Dinge, die heute anstehen. Zuerst deine Aufgaben, die heute fällig sind oder schon warten, dann Aufgaben ohne Zuständige aus Orten, an denen du mitarbeitest, danach Notizen, Links und Dateien, die heute [wieder da](25-spaeter-wieder-zeigen.md#wieder-da-auf-der-uebersicht) sind. Aufgaben hakst du direkt ab (mit **Rückgängig**), bei „Wieder da“ gibt es **Gesehen** und **Später**. Statt „überfällig“ in Rot steht ruhig „seit gestern“ oder „seit 12.12.“. Gibt es mehr, führt **Mehr ansehen** zur ganzen Übersicht. Steht nichts an, liest du einfach: „Heute steht nichts an.“
- **Fundstück:** eine ältere Notiz oder ein Link von dir, mit Ort und dem Anfang des Textes. Am selben Tag ist es immer dasselbe. **Anderes zeigen** holt ein anderes. Ganz Neues der letzten zwei Wochen, Checklisten und Einträge aus archivierten oder ausgeblendeten Projekten kommen nicht vor.

Zahlen gibt es in dieser Ansicht nicht, auch nicht in der Navigation: Die Zähler an **Heute**, **Übersicht** und **Posteingang** fallen weg, die installierte App zeigt am Symbol keine Zahl. Der Punkt **Heute** führt auf diese Startseite, **Übersicht** zur ganzen Übersicht; am Handy heißt der erste Punkt unten **Heute**, und **Übersicht** steht unter **Mehr**. Die ganze Übersicht erreichst du außerdem jederzeit über **Ganze Übersicht** unten auf der Seite. Mit **Übersicht (alles)** ist alles wieder wie vorher.

![Die ruhige Startansicht „Heute“ am Handy: Eingabefeld mit Mikrofon, unter „Heute“ zwei Einträge, die wieder da sind, darunter „Fundstück“ mit einer älteren Notiz](../../public/hilfe-bilder/mobil-ruhig.png)

## Suchen

Oben in der Seitenleiste steht **Suchen oder springen …**. Ein Klick öffnet den **Schnellwechsler**: Du tippst ein paar Buchstaben und springst mit Enter zu einem Projekt, Topic, einer Seite der App oder einer Notiz, Datei, einem Link, einer Grafik oder einem Repo mit passendem Titel. Die letzte Zeile **In allen Inhalten suchen** führt zur Seite **Suche**. Schneller geht es mit Strg+K (am Mac ⌘K) oder der Taste `/`, wenn du gerade nicht in ein Textfeld tippst. Am Handy tippst du oben rechts auf die Lupe; die Suchseite selbst steht unter **Mehr**. Mehr dazu unter [Der Schnellwechsler](07-suchen.md#schnellwechsler).

## Wo finde ich was?

Links steht auf jeder Seite die **Seitenleiste**. Ganz oben die Hauptpunkte:

| Punkt | Wofür |
|---|---|
| **Übersicht** | Startseite mit Schnellnotiz und Neuestem |
| **Heute** | Springt zu den heute fälligen Aufgaben auf der Übersicht. Die graue Zahl zählt heute fällige und überfällige Aufgaben, eine rote Zahl die überfälligen. |
| **Aufgaben** | Alle Aufgaben aus allen Projekten und Topics auf einer Seite, mit Filtern (siehe [Alle Aufgaben auf einer Seite](15-aufgaben.md#alle-aufgaben-auf-einer-seite)) |
| **Notizen** | Alle Notizen in drei Spalten: Projekte und Topics, die Notizen eines Orts, die gewählte Notiz (siehe [Alle Notizen auf einen Blick](05-notizen.md#alle-notizen-auf-einen-blick)) |
| **Posteingang** | Nur mit verbundenem Postfach: deine Mails zum Übernehmen als Notiz |
| **Projekte** | Liste aller deiner Projekte, zum Anlegen und Ordnen |
| **Transfer** | Dinge zwischen deinen Geräten weitergeben |
| **Suche** | Die Suchseite mit Filtern |

Welche dieser Punkte in deiner Seitenleiste stehen, bestimmst du selbst unter **Einstellungen**, **Navigation**. Dort kannst du auch **Hilfe** als eigenen Punkt dazunehmen. Was du ausblendest, bleibt über den Schnellwechsler und seine Adresse erreichbar (siehe [Navigation](13-einstellungen-und-api-keys.md#navigation)).

Darunter folgen **deine Projekte**, jedes mit einem farbigen Kästchen, auf Wunsch mit einem Symbol (siehe [Farbe und Symbol](03-projekte-und-topics.md#farbe-und-symbol)). Der Pfeil rechts neben einem Projekt klappt seine Topics auf; das Projekt, in dem du gerade bist, ist schon aufgeklappt und hervorgehoben. **+ Projekt** legt ein neues an. Ob die Projekte nach Namen oder zuletzt benutzt zuerst stehen, stellst du ebenfalls unter **Navigation** ein.

![Die Seitenleiste mit angeheftetem Projekt, Projekten mit Farben und Symbolen](../../public/hilfe-bilder/seitenleiste-symbole.png)

- **Punkt „Neues“:** Ein kleiner farbiger Punkt neben einem Projekt oder Topic heißt: Seit deinem letzten Besuch hat dort jemand anderes etwas angelegt, geändert, verschoben oder gelöscht. Öffnest du den Ort, auch unter **Notizen**, verschwindet der Punkt. Deine eigenen Änderungen lösen ihn nie aus. Älteres als zwei Wochen zählt nicht mehr als neu.
- **Anheften:** Fährst du mit der Maus über ein Projekt, erscheint eine Nadel. Ein Klick heftet das Projekt an; es steht dann zusätzlich oben unter **Angeheftet**. Dasselbe geht mit **Anheften** im Kopf des Projekts. Ein zweiter Klick löst es wieder. Was du anheftest, gilt nur für dich.
- **Schmale Leiste:** Der Knopf oben neben dem Logo klappt die Seitenleiste zu einer schmalen Symbolleiste ein. Die Projekte stehen dann als farbige Kästchen mit ihrem Symbol oder Anfangsbuchstaben da. Die App merkt sich deine Wahl in diesem Browser.

Unten in der Seitenleiste sitzt das **Konto-Menü**: ein runder Knopf mit deinem Anfangsbuchstaben und deinem Namen. Ein Klick öffnet es nach oben, Esc oder ein Klick daneben schließt es wieder. Oben stehen dein Name, deine E-Mail-Adresse und klein darunter die **Version** der App, die gerade läuft (am Handy ganz unten unter **Mehr**). Darunter findest du:

| Punkt | Wofür |
|---|---|
| **Einstellungen** | Profil, Darstellung (hell oder dunkel), Navigation, Erinnerungen, Sicherheit, API-Keys und mehr (siehe [Einstellungen](13-einstellungen-und-api-keys.md)) |
| **Hilfe** | Diese Seiten |
| **App installieren** | Digital Brain als App einrichten, solange du sie noch nicht installiert hast (siehe [Als App installieren](11-am-handy.md#als-app-installieren)) |
| **Verwaltung** und **Benutzerverwaltung** | Nur für Admins |
| **Abmelden** | Sitzung auf diesem Gerät beenden |

![Das geöffnete Konto-Menü unten in der Seitenleiste mit Einstellungen, Hilfe, App installieren, Verwaltung, Benutzerverwaltung und Abmelden](../../public/hilfe-bilder/konto-menue.png)

![Die eingeklappte Seitenleiste mit Symbolen und farbigen Projektkästchen](../../public/hilfe-bilder/leiste-schmal.png)

Auf dem Handy stehen bis zu drei Hauptpunkte in einer Leiste unten (anfangs **Übersicht**, **Aufgaben**, **Notizen**), die Projekte öffnest du mit dem Knopf oben links. Was unten keinen Platz hat und was in der Seitenleiste im Konto-Menü steht, steckt dort unter **Mehr**. Mehr dazu unter [Am Handy](11-am-handy.md).

Wer nur mit der Tastatur arbeitet: Der erste Druck auf die Tab-Taste zeigt **Zum Inhalt**. Damit springst du an der Seitenleiste vorbei direkt in die Seite.

Auf vielen Seiten steht oben rechts **Wie funktioniert das?**. Der Link führt direkt zur passenden Stelle dieser Hilfe. Neben einzelnen Abschnitten und in den Reitern eines Projekts steht dafür nur ein **?** im Kreis.

## Erste Schritte in fünf Minuten

1. Drück in der Seitenleiste auf **+ Projekt**, gib einen Namen ein und drück auf **Projekt anlegen**.
2. Leg auf der **Übersicht** des Projekts mit **+ Topic** ein oder zwei Topics an.
3. Öffne ein Topic, links **Notizen**, und schreib mit **+ Notiz** deine erste Notiz.
4. Zieh unter **Dateien** ein PDF oder Foto in das gestrichelte Feld.
5. Drück Strg+K und tipp den Anfang des Titels deiner Notiz — Enter öffnet sie. Für die Suche im Text nimmst du die letzte Zeile **In allen Inhalten suchen: …**.
6. Richte im Konto-Menü unter **Einstellungen**, **Sicherheit (Zwei-Faktor)** die Zwei-Faktor-Anmeldung ein.

## Was ist neu?

Nach einem Update zeigt dir die App einmal einen Hinweis „Was ist neu?“. Mit **Gelesen** klickst du ihn weg. Alle bisherigen Neuigkeiten findest du jederzeit unter [Neuigkeiten](/neuigkeiten). Oben auf der Seite steht, welche Version du gerade nutzt, zum Beispiel „Du nutzt Version 2026-12-29.7.“: das Datum der Version und die laufende Nummer an diesem Tag.

Der Hinweis merkt sich in deinem Browser, was du schon gesehen hast. Auf einem neuen Gerät oder nach dem Löschen der Cookies erscheint er deshalb noch einmal.
