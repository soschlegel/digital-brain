# Inhalte öffentlich teilen

Eine Notiz, einen gespeicherten Link, eine Datei, eine Grafik oder ein ganzes Topic kannst du Menschen ohne Konto zeigen: Du erzeugst eine Adresse, und wer sie hat, kann den Inhalt lesen — nur lesen, immer im aktuellen Stand, auf Wunsch mit Passwort und Ablaufdatum. Die Funktion gibt es nur, wenn ein Admin sie eingeschaltet hat.

Solange sie ausgeschaltet ist, sehen nur Admins im Menü **Mehr** den Hinweis **Öffentlich teilen ist ausgeschaltet** mit einem Link zur Einstellung. Alle anderen sehen nichts davon.

## Was du wissen solltest

> **Gut zu wissen:** Jeder mit dem Link kann den aktuellen Inhalt lesen — auch spätere Änderungen und die Bilder und Anhänge, die in der Notiz stecken. Gib den Link nur weiter, wo das in Ordnung ist.

- Geteilt wird **genau ein Inhalt** — eine Notiz, ein gespeicherter Link, eine Datei oder eine Grafik — oder **ein ganzes Topic** (siehe [Ein ganzes Topic teilen](#ein-ganzes-topic-teilen)). Projekte und Repos kannst du nicht teilen.
- Die Seite zeigt den **Titel** und den **Inhalt**. Sie zeigt nicht, wo der Inhalt liegt, wer ihn geschrieben hat, keine Versionen und keine anderen Inhalte.
- **Verweise** auf andere Notizen, Dateien, Links oder Grafiken erscheinen dort nur als Text, ohne Adresse. Nur in einem geteilten Topic lassen sich Verweise auf Inhalte desselben Topics anklicken.
- **Bilder und Anhänge** erscheinen, wenn sie in der Notiz eingebunden sind und am selben Ort liegen wie die Notiz (so ist es bei allem, was du im Editor einfügst). Nimmst du ein Bild aus der Notiz heraus, ist es auch über den Link sofort weg.
- Bilder von fremden Webseiten zeigt die öffentliche Seite nicht an, nur ihre Beschreibung.
- Bei einem **gespeicherten Link** sieht man Titel, Adresse und Beschreibung — nicht den Text, den die App vielleicht von der Zielseite abgerufen hat.
- Bei einer **Datei** sieht man Name, Größe und den Knopf **Herunterladen**. Bilder, PDFs, Ton, Videos und Texte zeigt die Seite gleich an, Word- und andere Office-Dateien lassen sich nur herunterladen. HTML-Dateien können Besucher wie du mit **Vorschau** starten (siehe [HTML-Dateien ausprobieren](06-dateien.md#html-dateien-ausprobieren)). Es gibt immer nur die aktuelle Version, nie ältere.
- Eine **Grafik** sieht man als Bild. Bearbeiten lässt sie sich dort nicht. Bei Mermaid bekommt der Browser auch den Quelltext — schreib also keine geheimen Kommentare hinein.
- Aufgaben-Kästchen sind sichtbar, lassen sich dort aber nicht abhaken.

## Link anlegen

Teilen darf, wer den Inhalt **bearbeiten** darf. In einem privaten Projekt darf das nur der Eigentümer, in einem archivierten Projekt niemand.

1. Öffne die Notiz, den Link, die Datei oder die Grafik und tippe oben rechts auf **Mehr**.
2. Wähle **Öffentlich teilen …**.
3. Wähle unter **Gültig**, wie lange der Link gelten soll: **1 Tag**, **7 Tage** (Vorgabe), **30 Tage**, **Bis zu einem Datum …** oder **Unbegrenzt**. Unbegrenzt heißt: bis du ihn widerrufst.
4. Wenn du willst, setze ein **Passwort** (mindestens 8 Zeichen). Gib es auf einem anderen Weg weiter als den Link.
5. Tippe auf **Link anlegen**.

Danach erscheint die Adresse hervorgehoben, das Formular klappt sich ein. In der Liste **Aktive Links** darunter steht bei diesem Link nur „Gerade angelegt — die Adresse steht oben.“, damit du sie nicht zweimal siehst. Brauchst du noch einen Link (etwa mit anderem Ablauf), tippe auf **Weiteren Link anlegen**. Tippe auf **Kopieren** — am Handy gibt es auch **Teilen …** für das Teilen-Menü des Telefons. **QR-Code** klappt einen QR-Code auf, den andere mit der Handykamera abfotografieren können. Du kannst ihn **Als PNG herunterladen** (oder **Als SVG**), etwa für einen Aushang oder eine Folie.

Die Adresse musst du dir nicht sofort sichern: Unter **Freigaben** findest du sie wieder, solange der Link gilt (siehe unten).

![Die Seite „Öffentlich teilen“ nach dem Anlegen: oben der Hinweis, darunter die Adresse mit „Kopieren“ und „QR-Code“, unten „Aktive Links“](../../public/hilfe-bilder/teilen-dialog.png)

## Ein ganzes Topic teilen

Willst du mehrere Inhalte zusammen zeigen, teile das Topic. Das darf, wer dort **bearbeiten** darf. In einem privaten Projekt darf es nur der Eigentümer.

1. Öffne das Topic und wähle links unter **Einstellungen** den Punkt **Öffentlich teilen** (am Handy unter dem Reiter **Einstellungen**).
2. Weiter geht es wie oben: Gültigkeit wählen, auf Wunsch ein Passwort setzen, **Link anlegen**.

![Die Seite „Öffentlich teilen“ für das Topic „Heizung“: oben der Warnhinweis, dass jeder mit dem Link alles in diesem Topic lesen kann, darunter „Neuer Link“](../../public/hilfe-bilder/topic-teilen.png)

Besucher sehen Name und Beschreibung des Topics und darunter seine Notizen, Links, Dateien und Grafiken. Jeder Eintrag öffnet sich auf einer eigenen Seite.

![Das geteilte Topic „Heizung“, wie Besucher es ohne Konto sehen: eine Liste mit Notiz, Link, Datei und Grafik](../../public/hilfe-bilder/topic-oeffentlich.png)

> **Vorsicht:** Der Link zeigt **immer den aktuellen Inhalt**. Alles, was du oder andere später in diesem Topic anlegen oder dorthin verschieben, ist sofort öffentlich. Wer dort etwas anlegt, sieht einen Hinweis (siehe [Hinweis beim Anlegen](#hinweis-beim-anlegen)). Sag anderen, die mitarbeiten, trotzdem vorher Bescheid.

- **Nicht zu sehen** sind archivierte Notizen und Links samt ihren Bildern, Repos und alles außerhalb des Topics. Stellst du einen archivierten Eintrag wieder her, erscheint er auch über den Link wieder.
- Bilder und Anhänge einer Notiz stehen in der Notiz, nicht extra in der Liste der Dateien.
- **Verschiebst** du etwas in ein geteiltes Topic, sagt die App vorher, dass es damit öffentlich wird, auch beim Verschieben mehrerer Einträge. Verschiebst du es wieder heraus, ist es über den Link weg.
- Verschiebt ein KI-Assistent etwas dorthin, steht der Hinweis in seiner Antwort.

### Hinweis beim Anlegen

Legst du in einem öffentlich geteilten Topic etwas an, steht am Formular: **Dieses Topic ist öffentlich geteilt. Der Eintrag wird für Besucher mit dem Link sichtbar.** Du musst nichts bestätigen, gespeichert wird wie immer. Soll der Eintrag nicht öffentlich sein, leg ihn an einem anderen Ort an.

![Das Formular für einen neuen Link in einem geteilten Topic mit dem Hinweis „Dieses Topic ist öffentlich geteilt …“](../../public/hilfe-bilder/topic-hinweis.png)

- Der Hinweis steht bei neuen Notizen, Links, Dateien, Grafiken und Aufgaben, bei der Schnellnotiz, beim Teilen vom Handy und beim Übernehmen aus Posteingang, Transfer und Transkripten. Wo du den Ort wählst, erscheint er, sobald du ein geteiltes Topic auswählst.
- Stellst du eine archivierte Notiz oder einen archivierten Link **wieder her**, steht er über dem Knopf **Wiederherstellen**, auch bei mehreren auf einmal.
- **Bearbeitest** du etwas, das schon in einem geteilten Topic liegt, heißt der Hinweis: **Dieses Topic ist öffentlich geteilt. Änderungen sind für Besucher mit dem Link sichtbar.** Er steht im Editor von Notizen und Grafiken, beim Bearbeiten eines Links, bei **Neue Version** und **Umbenennen** einer Datei, beim Wiederherstellen einer älteren Version und im Posteingang bei **Neue Mails zur Notiz hinzufügen**. Auch hier musst du nichts bestätigen.
- Notizen und die Zeichenfläche speichern von selbst. Was du dort tippst oder zeichnest, sehen Besucher also schon nach wenigen Sekunden.
- Beim Feld **+ Eintrag** unter einer Aufgabenliste erscheint der Hinweis, sobald du tippst. Beim Abhaken steht keiner.
- **Bilder und Dateien in einer Notiz** werden mit der Notiz öffentlich, auch wenn du sie später einfügst. Einen eigenen Hinweis dafür gibt es nicht, es gilt der an der Notiz.
- Bei **Repos** steht kein Hinweis, denn der Link zeigt sie nie.
- Ist in deinem Browser JavaScript ausgeschaltet, steht in der Auswahlliste der Orte **(öffentlich geteilt)** hinter dem Topic.
- Ist der Link abgelaufen oder widerrufen, verschwindet der Hinweis.
- **KI-Assistenten** sehen vorher, welche Topics öffentlich geteilt sind, und bekommen nach dem Anlegen, Ändern oder Wiederherstellen denselben Satz.

## So sieht es für andere aus

Wer den Link öffnet, braucht kein Konto. Mit Passwort fragt die Seite zuerst danach; danach bleibt sie zwei Stunden offen. Die Seite hat keine Navigation der App, unten steht nur „Geteilt über Digital Brain“ und ein Link zur Datenschutzerklärung. Suchmaschinen werden gebeten, sie nicht aufzunehmen.

![Öffentliche Seite einer geteilten Notiz](../../public/hilfe-bilder/teilen-oeffentlich.png)

Ist ein Link abgelaufen, widerrufen oder gibt es ihn nicht, sieht man nur „Nicht gefunden“ — ohne Hinweis, warum.

## Woran du geteilte Inhalte erkennst

Unter dem Titel eines geteilten Inhalts steht **Öffentlich geteilt** mit dem Ablaufdatum (oder „ohne Ablauf“). Das sieht jede Person, die den Inhalt lesen darf — so weiß jeder, dass er draußen lesbar ist. Wer teilen oder verwalten darf, kommt über dieses Etikett zur Liste der Links.

Ist ein ganzes Topic geteilt, steht das Etikett neben dem Namen des Topics. An jedem Inhalt darin steht **Topic öffentlich geteilt**.

## Freigaben verwalten

**Freigaben** ist ein eigener Punkt im Menü, wie **Transfer** und **Suche** (am Handy unter **Mehr**). Er erscheint nur, wenn ein Admin öffentliche Links eingeschaltet hat. Früher stand diese Liste unter **Einstellungen → Geteilte Links**.

- **Freigaben** zeigt alle deine aktiven Links: welcher Inhalt, wo er liegt, wie lange der Link gilt, ob ein Passwort gesetzt ist, wann er zuletzt abgerufen wurde und wie oft.
- Bei jedem deiner Links steht die **Adresse** mit **Kopieren**, **Teilen …** und **QR-Code** — wie direkt nach dem Anlegen. Die Adresse siehst nur du, nicht die Verwalter des Projekts und auch kein Admin.
- Steht dort **Ruht**, darfst du an diesem Ort gerade nicht mehr teilen. Wer die Adresse öffnet, sieht dann „Nicht gefunden“, bis du das Recht wieder hast.
- Bei Links, die vor der Freigabeverwaltung angelegt wurden, kennt die App die Adresse nicht. Statt der Adresse steht dann ein Hinweis. Selten steht dort, dass die Adresse sich nicht mehr lesen lässt (der Betreiber hat einen Schlüssel des Servers geändert). In beiden Fällen gilt der Link weiter. Brauchst du die Adresse, lege am Inhalt einen neuen Link an und widerrufe den alten.
- **Widerrufen** beendet einen Link sofort. Abgelaufene und widerrufene Links verschwinden aus der Liste, ihre Adresse vergisst die App.
- Passwörter zeigt die App nie wieder an.
- Wer ein Projekt oder Topic verwaltet, sieht auf der Seite **Mitglieder** auch die öffentlichen Links dieses Orts und kann sie widerrufen — die Adresse aber nur bei eigenen Links.

## Wann ein Link von selbst endet

- wenn er abläuft,
- wenn der Inhalt **gelöscht** oder **verschoben** wird — auch in ein anderes Topic desselben Projekts (eine Datei nur in einen anderen Ordner zu legen, ändert nichts). Beim Verschieben fragt die App vorher nach. Willst du ihn danach wieder teilen, legst du einen neuen Link an,
- wenn das Projekt **privat** geschaltet wird und der Link nicht vom Eigentümer stammt,
- wenn die Person, die ihn angelegt hat, gesperrt wird oder hier nicht mehr bearbeiten darf,
- solange ein Admin die Funktion ausgeschaltet hat.

In einem **archivierten** Projekt oder Topic laufen bestehende Links bis zu ihrem Ablauf weiter.
