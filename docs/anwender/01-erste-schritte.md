# Erste Schritte

Digital Brain ist dein gemeinsamer Ablageort für Notizen, Links, Dateien, Grafiken und Quellcode. Du findest alles wieder, auch wenn du dich nur sinngemäß erinnerst. Hier lernst du, wie du hineinkommst, wie die Teile zusammenhängen und wo du dich zurechtfindest.

## Anmelden

Du kannst dich nur anmelden, wenn jemand dich eingeladen hat. Die Einladung ist deine E-Mail-Adresse: Ein Admin trägt sie ein, mehr musst du nicht tun.

1. Öffne die Adresse deiner Installation, zum Beispiel `https://brain.example.de`.
2. Wähle **Mit GitHub anmelden** oder **Mit Google anmelden**. Es zählt die E-Mail-Adresse deines Kontos bei diesem Anbieter. Sie muss dieselbe sein, mit der du eingeladen wurdest.
3. Hast du die Zwei-Faktor-Anmeldung eingerichtet, fragt dich die App danach noch nach einem Code. Mehr dazu steht unter [Zwei-Faktor-Anmeldung](02-zwei-faktor-anmeldung.md).

Kommt die Meldung „Diese E-Mail-Adresse ist nicht eingeladen oder gesperrt“, frag bei einem Admin nach. Oft liegt es an einer anderen Adresse beim Anbieter, zum Beispiel einer privaten statt der beruflichen.

Wolltest du eine bestimmte Seite öffnen, bevor du angemeldet warst? Nach der Anmeldung landest du genau dort.

> **Gut zu wissen:** Abmelden kannst du jederzeit über das Konto-Menü oben rechts (der runde Knopf mit deinem Anfangsbuchstaben) und dort **Abmelden**. Auf dem Handy findest du den Knopf unter **Mehr**. Angemeldet bleibst du sonst etwa 30 Tage.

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

Die **Übersicht** ist deine Startseite. Du erreichst sie jederzeit über das Logo oder den Punkt **Übersicht**. Sie zeigt:

- **Zuletzt geändert:** Die jüngsten Notizen, Links, Dateien, Grafiken und Pushes aus allem, was du lesen darfst. Ein kleines Symbol zeigt die Art (📝 Notiz, 🔗 Link, 📄 Datei, 📐 Grafik, 🗃️ Repo). Dazu steht, wann es war, zum Beispiel „vor 2 Std.“ oder „gestern“, ab einer Woche das Datum. Die genaue Uhrzeit siehst du, wenn du mit der Maus darauf zeigst. Hat jemand anderes etwas geändert, steht sein Name dabei; deine eigenen Änderungen stehen ohne Namen.
- **Schnellnotiz:** Ein Textfeld für schnelle Gedanken. Du schreibst, wählst bei **Ablegen in** das Projekt oder Topic und drückst **Notiz anlegen**. Mit Strg+Enter geht es noch schneller. Den Titel kannst du leer lassen, dann nimmt die App die erste Zeile. Steht im Feld nur eine Adresse wie `https://example.org/artikel`, kannst du sie mit **Als Link speichern** in die Sammlung legen (siehe [Links sammeln](05-notizen.md#links-sammeln)).
- **Heute und offene Aufgaben:** Was heute fällig und was überfällig ist, die nächste Aufgabe und darunter die weiteren offenen Aufgaben aus allen Notizen, die du sehen darfst, deine eigenen zuerst (siehe [Aufgaben](15-aufgaben.md) und [Erinnerungen](17-erinnerungen.md)). Ist etwas überfällig, zeigt der Punkt **Übersicht** eine rote Zahl.
- **Projekte:** Kacheln deiner Projekte. **Alle Projekte** zeigt die vollständige Liste.
- **Transfer-Hinweis:** Liegt etwas für dich im Transfer, erscheint ein Hinweis mit Link. Mehr dazu unter [Transfer zwischen Geräten](10-transfer.md).

![Die Übersicht mit „Zuletzt geändert“ und Schnellnotiz](../../public/hilfe-bilder/uebersicht.png)

Am Handy steht auf der Übersicht zusätzlich ein großes **Suchfeld**, weil die Kopfzeile dort keines hat.

Hast du noch kein Projekt, erscheint stattdessen ein Willkommensfeld. Dort kannst du mit **Erstes Projekt anlegen** loslegen. Wurdest du zu einem Projekt eingeladen, taucht es hier auf, sobald dich jemand als Mitglied einträgt.

Die Listen aktualisieren sich von selbst. Hat jemand anderes oder ein anderes Gerät etwas geändert, siehst du es nach kurzer Zeit ohne Neuladen.

> **Tipp:** Die Schnellnotiz merkt sich, wo du zuletzt abgelegt hast. Für ein Sammel-Topic wie „Eingang“ musst du das Ziel also nur einmal wählen.

## Das Suchfeld oben

Oben in der Kopfzeile steckt auf jeder Seite ein Suchfeld. Mit der Taste `/` oder mit Strg+K springst du direkt hinein, wenn du gerade nicht in ein Textfeld tippst. Am Handy fehlt es oben; dort tippst du unten auf **Suche** oder nutzt das Feld auf der Übersicht.

## Wo finde ich was?

In der Kopfzeile stehen die vier Hauptpunkte:

| Punkt | Wofür |
|---|---|
| **Übersicht** | Startseite mit Schnellnotiz und Neuestem |
| **Projekte** | Alle deine Projekte und ihre Topics |
| **Suche** | Alles durchsuchen, mit Filtern |
| **Transfer** | Dinge zwischen deinen Geräten weitergeben |

Ganz rechts sitzt das **Konto-Menü**: ein runder Knopf mit deinem Anfangsbuchstaben, auf breiten Bildschirmen auch mit deinem Namen. Ein Klick öffnet es, Esc oder ein Klick daneben schließt es wieder. Darin stehen:

| Punkt | Wofür |
|---|---|
| **Einstellungen** | API-Keys, Sicherheit (Zwei-Faktor-Anmeldung) und Erinnerungen |
| **Hilfe** | Diese Seiten |
| **Verwaltung** und **Benutzerverwaltung** | Nur für Admins |
| **Abmelden** | Sitzung auf diesem Gerät beenden |

![Das geöffnete Konto-Menü oben rechts mit Einstellungen, Hilfe, Verwaltung und Abmelden](../../public/hilfe-bilder/konto-menue.png)

Auf dem Handy sind die vier Hauptpunkte in einer Leiste unten. Was oben im Konto-Menü steht, steckt dort unter **Mehr**. Mehr dazu unter [Am Handy](11-am-handy.md).

Auf vielen Seiten steht oben rechts **Wie funktioniert das?**. Der Link führt direkt zur passenden Stelle dieser Hilfe.

## Erste Schritte in fünf Minuten

1. Öffne **Projekte**, drück auf **+ Projekt**, gib einen Namen ein und drück auf **Projekt anlegen**.
2. Leg auf der **Übersicht** des Projekts mit **+ Topic** ein oder zwei Topics an.
3. Öffne ein Topic, Reiter **Notizen**, und schreib mit **Neue Notiz** deine erste Notiz.
4. Zieh im Reiter **Dateien** ein PDF oder Foto in das gestrichelte Feld.
5. Warte einen Moment und such auf der **Übersicht** nach einem Wort aus der Notiz.
6. Richte im Konto-Menü unter **Einstellungen**, **Sicherheit** die Zwei-Faktor-Anmeldung ein.

## Was ist neu?

Nach einem Update zeigt dir die App einmal einen Hinweis „Was ist neu?“. Mit **Gelesen** klickst du ihn weg. Alle bisherigen Neuigkeiten findest du jederzeit unter [Neuigkeiten](/neuigkeiten).

Der Hinweis merkt sich in deinem Browser, was du schon gesehen hast. Auf einem neuen Gerät oder nach dem Löschen der Cookies erscheint er deshalb noch einmal.
