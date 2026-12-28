# Erinnerungen

Die App erinnert dich an fällige Aufgaben: mit einer Mitteilung aufs Handy oder an den PC und mit dem Bereich **Heute** auf der Übersicht. Mitteilungen schaltest du je Gerät selbst ein und jederzeit wieder aus.

## Heute auf der Übersicht

Auf der Übersicht steht **Heute** gleich unter den Kacheln, vor **Zuletzt geändert** (am Handy unter der Schnellnotiz):

- wie viele Aufgaben **heute fällig** und wie viele **überfällig** sind,
- die überfälligen und heute fälligen Aufgaben selbst, zum Abhaken; sind es mehr als sechs, führt ein Link darunter zur Seite [Aufgaben](15-aufgaben.md#alle-aufgaben-auf-einer-seite), auf der auch Aufgaben anderer stehen,
- **Als Nächstes**: die nächste Aufgabe mit späterem Datum.

Gezählt werden deine Aufgaben (mit `@`dir in der Zeile) und, wenn du es eingestellt hast, Aufgaben ohne @Name aus Projekten und Topics, in denen du bearbeiten darfst. Kästchen aus Notizen, die als Checkliste geführt werden, zählen nicht und lösen keine Erinnerung aus (siehe [Checklisten](15-aufgaben.md#checklisten-kaestchen-die-keine-aufgaben-sind)). Ganz unten stehen unter **Weitere offene Aufgaben** die übrigen offenen Aufgaben.

Der Punkt **Heute** in der Seitenleiste zeigt in Grau, wie viele Aufgaben heute fällig oder überfällig sind, und ein Klick darauf springt hierher. Gibt es Überfälliges, steht daneben eine rote Zahl; am Handy trägt sie der Punkt **Übersicht** in der Leiste unten. Oben auf der Übersicht fasst die Kachel **Heute** dasselbe zusammen, mit denselben zwei Zahlen.

## Push einschalten

1. Öffne **Einstellungen → Erinnerungen** auf dem Gerät, auf dem du erinnert werden möchtest.
2. Schalte **Push auf diesem Gerät** ein.
3. Der Browser fragt, ob die Seite Mitteilungen senden darf. Tipp auf **Zulassen**.

Erst danach fragt der Browser, nie schon beim Öffnen einer Seite. Mach das auf jedem Gerät einzeln, zum Beispiel am Handy und am PC. Mit demselben Schalter stellst du Push auf diesem Gerät wieder aus.

> **Gut zu wissen:** Am Android-Handy klappt es am zuverlässigsten, wenn du Digital Brain über Chrome als App installiert hast (siehe [Am Handy](11-am-handy.md#als-app-installieren)). Auf dem iPhone und iPad geht Push nur, wenn die App auf dem Home-Bildschirm liegt (ab iOS 16.4). Die Seite sagt dir, wenn dein Browser keine Mitteilungen kann.

![Die Seite „Einstellungen → Erinnerungen“ mit Gerät, Zeiten und stummen Orten](../../public/hilfe-bilder/erinnerungen.png)

## Meine Geräte

Unter **Meine Geräte** stehen alle Geräte, auf denen du Push eingeschaltet hast, mit grober Bezeichnung wie „Android · Chrome“.

- **Testmitteilung senden** schickt sofort eine Mitteilung an dieses Gerät. So prüfst du, ob alles ankommt.
- **Entfernen** meldet das Gerät ab. Es bekommt dann keine Erinnerungen mehr.

Ein Gerät, das sich beim Push-Dienst abgemeldet hat (zum Beispiel weil du die Browserdaten gelöscht hast), entfernt die App von selbst.

Teilt ihr euch einen Browser, gehört Push dort immer nur einem Konto: Meldet sich jemand anderes an und schaltet **Push auf diesem Gerät** ein, bekommt ab dann dieses Konto die Mitteilungen. Das Gerät verschwindet aus der Liste des vorigen Kontos.

## Wann erinnert wird

| Aufgabe | Erinnerung |
|---|---|
| mit Uhrzeit, zum Beispiel „@Freitag 15 Uhr @Bea“ | mit **Vorlauf** vor der Uhrzeit (Standard 30 Minuten) |
| mit Datum ohne Uhrzeit | morgens zur **Erinnerungszeit** (Standard 8 Uhr) |
| überfällig | einmal am Morgen nach dem Fälligkeitstag |

Morgens zur **Erinnerungszeit** bekommst du **eine** Zusammenfassung statt vieler einzelner Mitteilungen: was heute fällig ist und was neu überfällig ist. Gibt es nichts Neues, kommt auch nichts. Überfällige Aufgaben erinnern dich also nicht jeden Tag aufs Neue, sie stehen aber weiter unter **Heute**.

Erledigst du eine Aufgabe vorher, kommt keine Erinnerung. Änderst du die Fälligkeit, richtet sich die Erinnerung nach der neuen.

Notizen, Links und Dateien, die du mit **Später wieder zeigen** und dem Haken **Am Tag auch als Mitteilung** weggelegt hast, kommen an ihrem Tag zur Erinnerungszeit als eigene Mitteilung „Wieder da: …“ (siehe [Später wieder zeigen](25-spaeter-wieder-zeigen.md#als-mitteilung)).

### Wer erinnert wird

- Aufgaben mit `@Name` erinnern nur die zuständige Person.
- Aufgaben ohne @Name erscheinen, wenn du es willst, in deiner Zusammenfassung am Morgen, aber nur aus Projekten und Topics, in denen du bearbeiten darfst. Einzelne Mitteilungen gibt es dafür nicht.
- Du wirst nur an Aufgaben erinnert, die du gerade lesen darfst. Wird eine Notiz an einen Ort verschoben, den du nicht siehst, kommt keine Erinnerung.
- Aus Projekten, die du [ausgeblendet](03-projekte-und-topics.md#ausblenden) hast, und aus [archivierten Projekten](03-projekte-und-topics.md#archivieren) kommen keine Erinnerungen; sie fehlen auch unter **Heute**.

## Einstellungen

Unter **Wann und wie** stellst du die Zeiten ein und drückst danach auf **Speichern**:

- **Erinnerungszeit am Morgen**: wann die Zusammenfassung kommt.
- **Vorlauf bei Aufgaben mit Uhrzeit**: von „zur Uhrzeit“ bis „2 Stunden vorher“.
- **Ruhezeit von / bis** (Standard 22 bis 7 Uhr): In dieser Zeit kommt nichts. Was in die Ruhezeit fällt, kommt danach gebündelt in einer Mitteilung. Gleiche Zeiten heißen: keine Ruhezeit.

Darunter stehen Schalter. Sie speichern sofort:

- **Inhalt in der Mitteilung zeigen**: Standard ist an, dann stehen Titel der Aufgabe und Ort in der Mitteilung. Mitteilungen sind auf dem Sperrbildschirm zu sehen. Schaltest du das aus, steht dort nur „Du hast fällige Aufgaben“.
- **Auch nicht zugewiesene Aufgaben aus meinen Projekten**: siehe oben.
- **Zähler am App-Symbol**: Die Zahl überfälliger Aufgaben erscheint am Symbol der installierten App, wo das Gerät das kann.

### Hier nicht erinnern

Unter **Hier nicht erinnern** hat jedes Projekt und Topic einen Schalter. Eingeschaltet ist der Ort für dich stumm. Von dort kommen dann keine Mitteilungen mehr, und sie zählen nicht für die rote Zahl. Unter **Heute** auf der Übersicht stehen sie weiter. Schaltest du ihn wieder aus, wirst du wieder erinnert.

## Datenschutz

Mitteilungen laufen über den Push-Dienst deines Browsers (bei Chrome von Google, bei Firefox von Mozilla, bei Safari von Apple, bei Edge von Microsoft). Der Dienst bekommt die Mitteilung verschlüsselt und kann sie nicht lesen. Lesbar ist sie erst auf deinem Gerät. Mehr dazu in der Datenschutzerklärung, verlinkt auf der Anmeldeseite.

## Typische Stolpersteine

- **„Es kommen keine Mitteilungen.“** Sende unter **Meine Geräte** eine **Testmitteilung**. Kommt sie nicht an:
  - Prüf, ob Mitteilungen für die App erlaubt sind. Am Android-Handy: lange auf das App-Symbol tippen, **App-Info**, **Benachrichtigungen**.
  - Prüf die Ruhezeit. Die Testmitteilung kommt immer, Erinnerungen nicht in der Ruhezeit.
  - Manche Android-Handys stellen Apps zum Stromsparen schlafen. Nimm Chrome in den Einstellungen des Handys unter **Akku** von der Optimierung aus.
  - Am PC kommen Mitteilungen nur, solange der Browser läuft.
- **„Der Schalter für Push fehlt.“** Die Seite sagt, warum: Der Browser kann kein Push, auf dem iPhone fehlt die App auf dem Home-Bildschirm, oder Mitteilungen sind im Browser blockiert. Dann gib sie in den Website-Einstellungen des Browsers frei.
- **„Push ließ sich auf diesem Gerät nicht einschalten.“** Schalte noch einmal ein, der Browser meldet sich dann neu an. Klappt es wieder nicht, nimm Chrome, Edge, Firefox oder Safari.
- **„Ich werde an eine Aufgabe nicht erinnert.“** Steht `@`dein Name in der Zeile und wird er dir zugeordnet (siehe [Aufgaben](15-aufgaben.md#zustaendig-name))? Hat die Aufgabe ein Datum mit `@` davor (siehe [Fälligkeit](15-aufgaben.md#faelligkeit))? Ist der Ort stumm geschaltet?
- **„Zu viele Mitteilungen.“** Schalte **Auch nicht zugewiesene Aufgaben** aus oder einzelne Orte unter **Hier nicht erinnern** stumm.
