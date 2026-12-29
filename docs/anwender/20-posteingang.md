# Posteingang: E-Mails übernehmen

Mit dem Posteingang holst du E-Mails oder ganze E-Mail-Verläufe als Notiz in ein Projekt oder Topic, samt Anhängen. Du verbindest dafür bis zu fünf eigene Postfächer (etwa „Privat“ und „Arbeit“) und wählst je Postfach einen oder mehrere Ordner (bei Gmail: Labels). Die App zeigt nur die Mails dieser Ordner und übernimmt nur, was du ausdrücklich auswählst.

## Was du wissen solltest

- **Den Posteingang gibt es nur, wenn ein Admin ihn eingeschaltet hat.** Sonst fehlen der Menüpunkt und der Reiter in den Einstellungen.
- **Die App liest nur.** Sie verschickt keine Mails, löscht, verschiebt und markiert nichts in deinen Postfächern. Auch „gelesen“ setzt sie nicht.
- **Nur du siehst deine Postfächer.** Andere Nutzer und Admins sehen sie in der App nicht. Eine übernommene Notiz ist danach ein ganz normaler Inhalt am gewählten Ort, mit dessen Rechten.
- **KI-Assistenten (API-Keys) haben keinen Zugriff** auf den Posteingang, nur auf übernommene Notizen.
- Mails werden beim Öffnen frisch von den Mailservern geholt und nicht gespeichert. Die Liste merkt sich die App höchstens fünf Minuten.

## Postfach verbinden

1. Öffne **Einstellungen** und dort den Reiter **Posteingang**. Hast du schon ein Postfach, drücke **+ Postfach**.
2. Gib eine **Bezeichnung** ein, zum Beispiel „Privat“ oder „Arbeit“. Lässt du sie leer, nimmt die App den Benutzernamen.
3. Trage **IMAP-Server**, **Port** (meist 993), **Benutzername** (meist deine Mailadresse) und das **Passwort bzw. App-Passwort** ein.
4. Drücke **Prüfen und speichern**. Die App meldet sich an und sagt dir genau, wenn etwas nicht stimmt: Anmeldung abgelehnt, Server nicht gefunden, Zertifikat ungültig. Danach wählst du die Ordner (siehe unten).

Das Passwort liegt danach verschlüsselt in der App und wird nie wieder angezeigt. Dasselbe Postfach (gleicher Server und Benutzer) lässt sich nur einmal verbinden.

### Deine Postfächer

Unter **Deine Postfächer** steht jedes Postfach als Zeile: Bezeichnung, Benutzer und Server, die Zahl der gewählten Ordner und wie die letzte Prüfung ausging („in Ordnung“ oder der Fehler, etwa „Anmeldung abgelehnt“).

- **Bearbeiten** öffnet Ordner und Zugangsdaten dieses Postfachs. Willst du nur etwas anderes ändern, lass das Passwortfeld leer. Bei einem anderen Server, Port oder Benutzernamen musst du es neu eingeben.
- **Prüfen** testet die gespeicherten Angaben.
- **Entfernen** löscht Server, Benutzernamen und Passwort dieses einen Postfachs. Die anderen Postfächer und deine übernommenen Notizen bleiben.

> **Gut zu wissen:** Die App verbindet sich nur verschlüsselt. Port 993 ist von Anfang an verschlüsselt. Port 143 geht nur, wenn der Server dort auf Verschlüsselung umschaltet (STARTTLS). Andere Ports und Server im eigenen Netz lehnt die App ab.

### App-Passwort

Dieselben Hinweise stehen auf der Seite **Einstellungen → Posteingang** unter **Anleitungen**, je Anbieter zum Aufklappen.

Viele Anbieter lassen eine fremde App nicht mit deinem normalen Passwort herein. Dann brauchst du ein **App-Passwort**: ein eigenes Passwort nur für diese Verbindung, das du beim Anbieter jederzeit wieder löschen kannst. Du legst es in den Sicherheits-Einstellungen deines Mailkontos an, meist erst, wenn dort die Zwei-Faktor-Anmeldung eingeschaltet ist. Außerdem muss IMAP im Konto erlaubt sein.

Manche Anbieter lassen IMAP nur noch mit ihrer eigenen Anmeldung zu und nehmen gar kein Passwort mehr an. Solche Postfächer lassen sich hier nicht verbinden. Den Servernamen und den Port nennt die Hilfe deines Anbieters.

### Gmail

- Server `imap.gmail.com`, Port `993`, Benutzername ist deine vollständige Adresse.
- Ein App-Passwort gibt es bei Google erst, wenn im Google-Konto die **Bestätigung in zwei Schritten** eingeschaltet ist.
- In Gmail sind **Labels** die Ordner. Ein Label erscheint aber nur, wenn in den Gmail-Einstellungen unter **Labels** bei ihm **In IMAP anzeigen** gesetzt ist.
- Verschachtelte Labels wie „Brain/Rechnungen“ erscheinen eingerückt unter „Brain“.
- Ordner wie „[Gmail]“ selbst enthalten keine Mails und lassen sich nicht wählen.

Prüf die Angaben im Zweifel in der Hilfe von Google, dort kann sich etwas ändern.

## Ordner wählen

Nach dem Verbinden (und später über **Bearbeiten**) steht in den Einstellungen der Abschnitt **Ordner und Labels** mit allen Ordnern dieses Postfachs. Hake an, welche die App zeigen soll (höchstens 10), und drücke **Ordner speichern**. Gibt es einen Ordner „Brain“, ist er beim ersten Verbinden schon gewählt.

Hat ein Ordner Unterordner, erscheint daneben **Unterordner einschließen**. Damit zeigt die App auch alle Ordner darunter, auch solche, die du später anlegst.

So arbeitest du damit: In deinem Mailprogramm verschiebst du eine Mail in einen gewählten Ordner bzw. vergibst das Label. In der App siehst du sie dann im Posteingang.

## Der Posteingang

Den **Posteingang** findest du in der Seitenleiste unter den Hauptpunkten, am Handy unter **Mehr**, sobald ein Postfach verbunden ist. Er zeigt die Mails aller gewählten Ordner aller Postfächer in einer Liste, die neuesten zuerst, je Seite 25. Hast du die Liste in den letzten Minuten geöffnet, steht in der Seitenleiste und auf der Kachel **Posteingang** der Übersicht, wie viele Mails aller Postfächer du noch nicht übernommen hast. Eine Zahl erscheint erst nach dem Öffnen: Beim bloßen Seitenwechsel fragt die App deine Postfächer nicht ab.

- Absender, Betreff, Datum, Größe und darunter das Postfach (bei mehreren) und die Ordner bzw. Labels der Mail,
- eine Büroklammer, wenn die Mail Anhänge hat,
- **übernommen → Notiz**, wenn du die Mail schon übernommen hast, oder **teilweise übernommen (neue Mails)**, wenn in einem übernommenen Verlauf seither neue Mails angekommen sind.

Liegt dieselbe Mail in einem Postfach in mehreren gewählten Labels, steht sie nur einmal da, mit allen Labels.

### Verläufe

Antworten und Weiterleitungen zu einer Mail fasst die App zu **einem Eintrag** zusammen, dem Verlauf. Er zeigt den Betreff (ohne „AW:“ und „Re:“), die Absender, das Datum der jüngsten Mail und daneben die Zahl der Mails. Die Mails eines Verlaufs dürfen in verschiedenen Ordnern bzw. Labels desselben Postfachs liegen. Mails aus verschiedenen Postfächern fasst die App nie zusammen.

Erkannt wird ein Verlauf an den Angaben, die Mailprogramme beim Antworten mitschicken. Fehlen sie, hilft der Betreff: Eine Mail mit „AW:“ oder „Re:“ gehört dazu, wenn der Betreff sonst gleich ist, dieselben Leute beteiligt sind und sie höchstens 30 Tage nach der vorigen Mail kam. Zwei Mails mit gleichem Betreff ohne „AW:“, etwa jeden Monat eine „Rechnung“, bleiben getrennt.

Willst du alle Mails einzeln sehen, drücke **Verläufe zusammenfassen: an**. Dann steht dort „aus“, und die Liste zeigt wieder jede Mail für sich. Die App merkt sich deine Wahl. Mit dem Feld **Filter** und **Filtern** siehst du nur die Mails eines Postfachs oder eines Ordners. **Aktualisieren** holt die Liste neu von den Servern. Es werden je Ordner die neuesten 100 Mails gezeigt.

Ist ein Postfach gerade nicht erreichbar oder die Anmeldung klappt nicht, steht über der Liste eine Zeile wie „Arbeit: Anmeldung abgelehnt“. Die Mails der anderen Postfächer siehst du trotzdem.

Tippst du eine Mail an, siehst du Absender, Empfänger, Datum, Postfach, Ordner, den Text und die Anhänge mit ihrer Größe.

Bei einem Verlauf steht die jüngste Mail oben. Darunter unter **Verlauf** die älteren Mails, die älteste zuerst, jeweils nur mit Absender und Datum. Tippe eine an, um sie aufzuklappen. Zitierten Text, den eine Antwort aus der vorigen Mail wiederholt („Am … schrieb …“), klappt die App ein: Mit **Zitierten Text anzeigen** siehst du ihn trotzdem. Bei langen Verläufen lädt die App zuerst nur die neuesten zehn Mails. **Alle Mails laden** holt die übrigen.

Unter **Anhänge des Verlaufs** stehen die Anhänge aller Mails. Kam dieselbe Datei mehrmals mit, etwa weil sie bei jeder Antwort wieder angehängt war, steht sie nur einmal da, mit dem Hinweis „in 3 Mails“.

> **Gut zu wissen:** Mails im HTML-Format zeigt die App nur als Text. Bilder, auch unsichtbare Zählpixel, lädt sie nie. Links bleiben klickbar und öffnen in einem neuen Tab.

## Mail übernehmen

Unter der Mail steht **Als Notiz übernehmen**:

1. Wähle das **Ziel**, also ein Projekt oder Topic, in dem du schreiben darfst.
2. Ändere bei Bedarf den **Titel der Notiz**. Vorgabe ist der Betreff.
3. Wähle die **Anhänge**, die als Dateien mitkommen sollen. Im Text eingebettete Bilder und vermutliche Signaturbilder oder Logos sind zuerst abgewählt.
4. Drücke **Als Notiz übernehmen**.

Es entsteht eine Notiz mit Von, An, Datum und Betreff oben und dem Text darunter. Jeder gewählte Anhang wird eine Datei am selben Ort, im Ordner „E-Mail-Anhänge“, und ist in der Notiz verlinkt. Danach geht es wie bei jeder Notiz weiter: Sie wird durchsuchbar, Termine im Text werden erkannt, und wo KI eingeschaltet ist, entsteht eine Kurzfassung.

Hast du die Mail schon einmal übernommen, sagt die App das und verlinkt die vorhandene Notiz. Mit **Trotzdem erneut übernehmen** legst du bewusst eine weitere an.

### Verlauf übernehmen

Bei einem Verlauf wird der **ganze Verlauf eine Notiz**. Oben stehen Betreff, Teilnehmer, Zeitraum und die Zahl der Mails. Darunter folgen die Mails, die älteste zuerst, jede mit Datum und Absender als Zwischenüberschrift. Wiederholt eine Antwort nur den Text der vorigen Mail als Zitat, lässt die App dieses Zitat weg und vermerkt das. Zitate, die nicht aus dem Verlauf stammen, etwa eine weitergeleitete Mail, bleiben stehen. Jeder Anhang kommt nur einmal mit, auch wenn er in mehreren Mails steckte.

Kommt später eine neue Antwort zu einem übernommenen Verlauf, steht in der Liste **teilweise übernommen (neue Mails)**. Öffnest du den Verlauf, hast du zwei Möglichkeiten:

- **Neue Mails zur Notiz hinzufügen** hängt nur die neuen Mails und ihre neuen Anhänge unten an die vorhandene Notiz an. Die Notiz bekommt dabei eine neue Version. Hat jemand die Notiz gerade geändert, bricht die App ab. Lade dann die Seite neu und versuch es noch einmal. Liegt die Notiz in einem öffentlich geteilten Topic, steht über dem Knopf ein Hinweis: Besucher mit dem Link sehen dann auch die neuen Mails.
- **Als neue Notiz übernehmen** legt eine neue Notiz mit dem ganzen Verlauf an.

Das gilt auch, wenn du früher eine einzelne Mail eines Verlaufs übernommen hast.

Ein Verlauf wird mit höchstens 50 MB auf einmal übernommen. Mails, die nicht mehr hineinpassen oder nicht mehr im Ordner liegen, nennt die Notiz. Solche Mails kannst du über **Einzeln öffnen** für sich übernehmen.

Sehr große Mails (über 25 MB) zeigt und übernimmt die App nicht. Anhänge über der Upload-Grenze deiner Installation werden ausgelassen und in der Notiz genannt.
