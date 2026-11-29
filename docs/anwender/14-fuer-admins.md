# Für Admins

Dieses Thema siehst nur du, weil du Admin bist. Admins laden neue Leute ein, sperren Konten und entscheiden über die Zwei-Faktor-Anmeldung. Im Menü steht dafür der Punkt **Verwaltung**.

Admins haben in allen Projekten alle Rechte. Wer kein Admin ist, sieht den Punkt **Verwaltung** gar nicht.

![Die Verwaltung mit den Abschnitten Zwei-Faktor-Anmeldung, Adresse des KI-Connectors und Nutzer einladen](../../public/hilfe-bilder/verwaltung.png)

## Nutzer einladen

Nur wer eingeladen ist, kann sich anmelden. Das geht so:

1. Öffne **Verwaltung**.
2. Gib im Feld **Nutzer einladen** die **E-Mail**-Adresse der Person ein. Es muss die Adresse sein, die ihr Konto bei GitHub oder Google verwendet.
3. Der **Name** ist freiwillig.
4. Wähl die **Rolle**: **Nutzer** oder **Admin**.
5. Drück auf **Einladen**.

Die Person meldet sich danach an der Adresse deiner Installation an, zum Beispiel `https://brain.example.de`. Bis dahin steht sie in der Liste als **Eingeladen**, danach als **Aktiv**.

Damit sie in Projekten mitarbeiten kann, muss ein Verwalter des Projekts sie noch als Mitglied eintragen (siehe [Mitglieder und Rechte](04-mitglieder-und-rechte.md)). Du als Admin siehst dort eine Auswahlliste aller Nutzer.

## Nutzer verwalten

Im Abschnitt **Nutzer** siehst du für jede Person: Status, wann sie zuletzt angemeldet war und ob sie die Zwei-Faktor-Anmeldung eingerichtet hat („MFA aktiv“ oder „ohne MFA“). Dort kannst du:

- die **Rolle ändern** (Nutzer oder Admin) mit **Ändern**,
- ein Konto **Sperren** und später wieder **Entsperren**. Beim Sperren endet jede laufende Sitzung der Person sofort. Gesperrte können sich nicht mehr anmelden,
- eine **MFA zurücksetzen**, wenn jemand Handy und Wiederherstellungscodes verloren hat. Auch dabei enden alle Sitzungen. Die Person richtet die Zwei-Faktor-Anmeldung danach neu ein.

Dich selbst kannst du nicht sperren, und der letzte aktive Admin lässt sich weder sperren noch zum Nutzer machen. So sperrst du dich nie versehentlich aus.

## Zwei-Faktor-Anmeldung für alle zur Pflicht machen

Im Abschnitt **Zwei-Faktor-Anmeldung (MFA)** siehst du, ob die MFA freiwillig oder Pflicht ist.

- **MFA für alle Pflicht machen:** Wer noch keine hat, richtet sie bei der nächsten Anmeldung ein.
- **Pflicht aufheben:** Macht sie wieder freiwillig.

Du kannst die Pflicht nur einschalten, wenn du selbst die MFA eingerichtet hast (unter **Einstellungen**, **Sicherheit**). Bei Pflicht kann niemand sie mehr abschalten. Wie sie funktioniert, steht unter [Zwei-Faktor-Anmeldung](02-zwei-faktor-anmeldung.md).

## Adresse des KI-Connectors

Wer claude.ai, Claude Desktop oder die Handy-App mit Digital Brain verbinden will, braucht dafür eine öffentliche Adresse, den Connector. Du trägst sie im Abschnitt **Adresse des KI-Connectors** ein und drückst auf **Speichern**. Sie muss mit `https://` beginnen. Die Nutzer sehen sie danach auf der Seite **API-Keys** und können sie kopieren (siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md)).

Lässt du das Feld leer, gilt die Adresse, die der Betreiber beim Aufsetzen der Installation hinterlegt hat. Unter dem Feld steht, ob es sie gibt.

## Betreiber für Datenschutz und Nutzungsbedingungen

Digital Brain hat zwei Seiten, die jeder ohne Anmeldung lesen kann: die Datenschutzerklärung unter `/datenschutz` und die Nutzungsbedingungen unter `/nutzungsbedingungen`. Beide sind unten auf der Anmeldeseite verlinkt. Sie beschreiben, welche Daten die App verarbeitet und was für die Nutzung gilt.

Im Abschnitt **Betreiber (Datenschutz und Nutzungsbedingungen)** trägst du **Name**, **Kontaktadresse** und, wenn du willst, eine **Anschrift** ein und drückst auf **Speichern**. Die Seiten nennen diese Angaben als Verantwortlichen und als Kontakt für Anfragen.

> **Achtung:** Was du hier einträgst, ist öffentlich sichtbar, auch für Fremde. Lässt du die Felder leer, steht auf den Seiten nur „die Person, die diese Instanz betreibt“.

Die Texte passen sich an: Der Abschnitt zu Google Kalender erscheint nur, wenn das direkte Eintragen eingeschaltet ist. Ob die Texte für deine Installation rechtlich ausreichen, musst du selbst beurteilen.

## Google Kalender einschalten

Termine aus Notizen kann jeder ohne Einrichtung über den Google-Link oder als .ics-Datei übernehmen. Das direkte Eintragen in einen Zielkalender je Topic (siehe [Termine in den Kalender](16-termine-und-kalender.md#direkt-eintragen-mit-google)) ist zuerst ausgeschaltet und für alle unsichtbar. Erst muss der Betreiber das Google-Cloud-Projekt vorbereiten (Anleitung `docs/betrieb/zugangsdaten.md`, Abschnitt 9). Danach drückst du im Abschnitt **Google Kalender (direkt eintragen)** auf **Einschalten**. Dort steht auch die Weiterleitungsadresse, die bei Google eingetragen sein muss. Mit **Ausschalten** blendest du alles wieder aus.

## Checkliste für eine neue Installation

1. Unter **Einstellungen**, **Sicherheit** die eigene Zwei-Faktor-Anmeldung einrichten.
2. In der **Verwaltung** **MFA für alle Pflicht machen**.
3. Die Personen einladen, die mitarbeiten sollen.
4. Ein erstes Projekt anlegen und die Eingeladenen dort als Mitglieder eintragen.
5. Wenn gewünscht: die Adresse des KI-Connectors eintragen und Google Kalender einschalten.

## Typische Stolpersteine

- **„Jemand kommt trotz Einladung nicht hinein.“** Die eingeladene Adresse muss genau die sein, die das Konto bei GitHub oder Google meldet. Lade im Zweifel die andere Adresse ein.
- **„MFA für alle Pflicht machen geht nicht.“** Du musst die Zwei-Faktor-Anmeldung zuerst selbst einrichten.
- **„Ich kann einen Admin nicht zum Nutzer machen.“** Der letzte aktive Admin bleibt immer Admin, damit sich niemand aussperrt.
- **„Ein neuer Nutzer sieht keine Projekte.“** Einladen allein gibt noch keinen Zugriff. Trag die Person in einem Projekt als Mitglied ein.

## Mehr für den Betrieb

Alles, was das Aufsetzen und den Betrieb betrifft, steht nicht hier, sondern in den Anleitungen im Ordner `docs/betrieb` des Projekts: Installation mit Portainer, Datensicherung und der Connector für claude.ai. Auf der Seite [Neuigkeiten](/neuigkeiten) siehst du als Admin bei jedem Release auch die Hinweise „Für den Betrieb“, zum Beispiel was beim Update zu beachten ist.
