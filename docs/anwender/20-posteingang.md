# Posteingang: E-Mails übernehmen

Mit dem Posteingang holst du einzelne E-Mails als Notiz in ein Projekt oder Topic, samt Anhängen. Du verbindest dafür dein eigenes Postfach und wählst einen oder mehrere Ordner (bei Gmail: Labels). Die App zeigt nur die Mails dieser Ordner und übernimmt nur, was du ausdrücklich auswählst.

## Was du wissen solltest

- **Den Posteingang gibt es nur, wenn ein Admin ihn eingeschaltet hat.** Sonst fehlen der Menüpunkt und der Reiter in den Einstellungen.
- **Die App liest nur.** Sie verschickt keine Mails, löscht, verschiebt und markiert nichts in deinem Postfach. Auch „gelesen“ setzt sie nicht.
- **Nur du siehst dein Postfach.** Andere Nutzer und Admins sehen es in der App nicht. Eine übernommene Notiz ist danach ein ganz normaler Inhalt am gewählten Ort, mit dessen Rechten.
- **KI-Assistenten (API-Keys) haben keinen Zugriff** auf den Posteingang, nur auf übernommene Notizen.
- Mails werden beim Öffnen frisch vom Mailserver geholt und nicht gespeichert. Die Liste merkt sich die App höchstens fünf Minuten.

## Postfach verbinden

1. Öffne **Einstellungen** und dort den Reiter **Posteingang**.
2. Trage **IMAP-Server**, **Port** (meist 993), **Benutzername** (meist deine Mailadresse) und das **Passwort bzw. App-Passwort** ein.
3. Drücke **Prüfen und speichern**. Die App meldet sich an und sagt dir genau, wenn etwas nicht stimmt: Anmeldung abgelehnt, Server nicht gefunden, Zertifikat ungültig.

Das Passwort liegt danach verschlüsselt in der App und wird nie wieder angezeigt. Willst du später nur etwas anderes ändern, lass das Passwortfeld leer. Bei einem anderen Server oder Benutzernamen musst du es neu eingeben.

**Verbindung prüfen** testet die gespeicherten Angaben. **Verbindung entfernen** löscht Server, Benutzernamen und Passwort. Deine übernommenen Notizen bleiben.

> **Gut zu wissen:** Die App verbindet sich nur verschlüsselt. Port 993 ist von Anfang an verschlüsselt. Port 143 geht nur, wenn der Server dort auf Verschlüsselung umschaltet (STARTTLS). Andere Ports und Server im eigenen Netz lehnt die App ab.

### App-Passwort

Viele Anbieter lassen eine fremde App nicht mit deinem normalen Passwort herein. Dann brauchst du ein **App-Passwort**: ein eigenes Passwort nur für diese Verbindung, das du beim Anbieter jederzeit wieder löschen kannst. Du legst es in den Sicherheits-Einstellungen deines Mailkontos an, meist erst, wenn dort die Zwei-Faktor-Anmeldung eingeschaltet ist. Außerdem muss IMAP im Konto erlaubt sein.

Manche Anbieter lassen IMAP nur noch mit ihrer eigenen Anmeldung zu und nehmen gar kein Passwort mehr an. Solche Postfächer lassen sich hier nicht verbinden. Den Servernamen und den Port nennt die Hilfe deines Anbieters.

### Gmail

- Ein App-Passwort gibt es bei Google erst, wenn im Google-Konto die **Bestätigung in zwei Schritten** eingeschaltet ist.
- In Gmail sind **Labels** die Ordner. Ein Label erscheint aber nur, wenn in den Gmail-Einstellungen unter **Labels** bei ihm **In IMAP anzeigen** gesetzt ist.
- Verschachtelte Labels wie „Brain/Rechnungen“ erscheinen eingerückt unter „Brain“.
- Ordner wie „[Gmail]“ selbst enthalten keine Mails und lassen sich nicht wählen.

Prüf die Angaben im Zweifel in der Hilfe von Google, dort kann sich etwas ändern.

## Ordner wählen

Nach dem Verbinden steht in den Einstellungen der Abschnitt **Ordner und Labels** mit allen Ordnern deines Postfachs. Hake an, welche die App zeigen soll (höchstens 10), und drücke **Ordner speichern**. Gibt es einen Ordner „Brain“, ist er beim ersten Verbinden schon gewählt.

Hat ein Ordner Unterordner, erscheint daneben **Unterordner einschließen**. Damit zeigt die App auch alle Ordner darunter, auch solche, die du später anlegst.

So arbeitest du damit: In deinem Mailprogramm verschiebst du eine Mail in einen gewählten Ordner bzw. vergibst das Label. In der App siehst du sie dann im Posteingang.

## Der Posteingang

Den **Posteingang** findest du in der Seitenleiste unter den Hauptpunkten, am Handy unter **Mehr**, sobald dein Postfach verbunden ist. Hast du die Liste in den letzten Minuten geöffnet, steht dort und auf der Kachel **Posteingang** der Übersicht, wie viele Mails du noch nicht übernommen hast. Eine Zahl erscheint erst nach dem Öffnen: Beim bloßen Seitenwechsel fragt die App dein Postfach nicht ab. Er zeigt die Mails aller gewählten Ordner, die neuesten zuerst, je Seite 25:

- Absender, Betreff, Datum, Größe und darunter die Ordner bzw. Labels der Mail,
- eine Büroklammer, wenn die Mail Anhänge hat,
- **übernommen → Notiz**, wenn du die Mail schon übernommen hast.

Liegt dieselbe Mail in mehreren gewählten Labels, steht sie nur einmal da, mit allen Labels. Mit dem Feld **Ordner** und **Filtern** siehst du nur die Mails eines Ordners. **Aktualisieren** holt die Liste neu vom Server. Es werden je Ordner die neuesten 100 Mails gezeigt.

Tippst du eine Mail an, siehst du Absender, Empfänger, Datum, Ordner, den Text und die Anhänge mit ihrer Größe.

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
