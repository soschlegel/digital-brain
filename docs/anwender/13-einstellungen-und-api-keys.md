# Einstellungen und API-Keys

Unter **Einstellungen** regelst du deine persönlichen Dinge. Es gibt zwei Reiter: **API-Keys** und **Sicherheit**.

## API-Keys

Ein API-Key ist ein langer geheimer Schlüssel, mit dem ein Programm in deinem Namen auf Digital Brain zugreifen darf. Du brauchst ihn in zwei Fällen:

- für einen **KI-Assistenten** (siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md)),
- als **Passwort für Git**, wenn du ein Repo klonst oder pushst (siehe [Repos und Git](09-repos-und-git.md)).

Ein Key kann nie mehr, als du selbst darfst. Du bestimmst bei jedem Key, auf welche Projekte und Topics er zugreifen darf und ob nur lesend oder auch schreibend.

### Deine Keys

Der Abschnitt **Deine Keys** listet alle Keys, die du angelegt hast. Zu jedem Key steht:

- der Name und der Anfang des Keys (`dbk_…`). Den ganzen Key zeigt die Seite nie wieder an,
- wann er angelegt wurde, wann er abläuft und wann er zuletzt benutzt wurde,
- worauf er zugreifen darf, zum Beispiel „Projekt Garten: Lesen“,
- sein Transfer-Recht: **aus**, **ablegen** oder **lesen und ablegen**.

Ein Key, der abgelaufen oder widerrufen ist, ist so markiert und funktioniert nicht mehr.

### Neuen Key anlegen

Die Schritte stehen unter [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md#api-key-anlegen). In Kürze: Name, Laufzeit, Zugriff je Projekt oder Topic, Transfer-Recht, **Key anlegen**. Den Key siehst du nur einmal.

### Widerrufen

Mit **Widerrufen** sperrst du einen Key sofort. Alle Programme, die ihn benutzen, verlieren den Zugriff beim nächsten Versuch. Das ist das Mittel der Wahl, wenn ein Key verloren gegangen ist oder du ihn nicht mehr brauchst.

> **Tipp:** Leg für jedes Gerät oder Programm einen eigenen Key an, mit möglichst wenig Rechten. Geht eins verloren, sperrst du nur diesen.

## Sicherheit

Hier richtest du die Zwei-Faktor-Anmeldung ein, erzeugst neue Wiederherstellungscodes oder schaltest sie ab. Alles dazu steht unter [Zwei-Faktor-Anmeldung](02-zwei-faktor-anmeldung.md).

## Sitzung und Abmelden

Du bleibst nach der Anmeldung etwa 30 Tage angemeldet. Mit **Abmelden** beendest du die Sitzung auf diesem Gerät sofort. Am Handy findest du den Knopf unter **Mehr**.
