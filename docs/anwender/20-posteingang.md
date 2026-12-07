# Posteingang: E-Mails übernehmen

Mit dem Posteingang holst du einzelne E-Mails als Notiz in ein Projekt oder Topic, samt Anhängen. Du verbindest dafür bis zu fünf eigene Postfächer (etwa „Privat“ und „Arbeit“) und wählst je Postfach einen oder mehrere Ordner (bei Gmail: Labels). Die App zeigt nur die Mails dieser Ordner und übernimmt nur, was du ausdrücklich auswählst.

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
- **übernommen → Notiz**, wenn du die Mail schon übernommen hast.

Liegt dieselbe Mail in einem Postfach in mehreren gewählten Labels, steht sie nur einmal da, mit allen Labels. Mit dem Feld **Filter** und **Filtern** siehst du nur die Mails eines Postfachs oder eines Ordners. **Aktualisieren** holt die Liste neu von den Servern. Es werden je Ordner die neuesten 100 Mails gezeigt.

Ist ein Postfach gerade nicht erreichbar oder die Anmeldung klappt nicht, steht über der Liste eine Zeile wie „Arbeit: Anmeldung abgelehnt“. Die Mails der anderen Postfächer siehst du trotzdem.

Tippst du eine Mail an, siehst du Absender, Empfänger, Datum, Postfach, Ordner, den Text und die Anhänge mit ihrer Größe.

> **Gut zu wissen:** Mails im HTML-Format zeigt die App nur als Text. Bilder, auch unsichtbare Zählpixel, lädt sie nie. Links bleiben klickbar und öffnen in einem neuen Tab.

## Mail übernehmen

Unter der Mail steht **Als Notiz übernehmen**:

1. Wähle das **Ziel**, also ein Projekt oder Topic, in dem du schreiben darfst.
2. Ändere bei Bedarf den **Titel der Notiz**. Vorgabe ist der Betreff.
3. Wähle die **Anhänge**, die als Dateien mitkommen sollen. Im Text eingebettete Bilder (etwa ein Logo) sind zuerst abgewählt.
4. Drücke **Als Notiz übernehmen**.

Es entsteht eine Notiz mit Von, An, Datum und Betreff oben und dem Text darunter. Jeder gewählte Anhang wird eine Datei am selben Ort, im Ordner „E-Mail-Anhänge“, und ist in der Notiz verlinkt. Danach geht es wie bei jeder Notiz weiter: Sie wird durchsuchbar, Termine im Text werden erkannt, und wo KI eingeschaltet ist, entsteht eine Kurzfassung.

Hast du die Mail schon einmal übernommen, sagt die App das und verlinkt die vorhandene Notiz. Mit **Trotzdem erneut übernehmen** legst du bewusst eine weitere an.

Sehr große Mails (über 25 MB) zeigt und übernimmt die App nicht. Anhänge über der Upload-Grenze deiner Installation werden ausgelassen und in der Notiz genannt.
