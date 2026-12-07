# Einstellungen und API-Keys

Unter **Einstellungen** regelst du deine persönlichen Dinge. Du findest sie im Konto-Menü unten in der Seitenleiste (der runde Knopf mit deinem Anfangsbuchstaben), am Handy unter **Mehr**. Es gibt die Reiter **API-Keys**, **Sicherheit** und **Erinnerungen** (Mitteilungen zu fälligen Aufgaben, siehe [Erinnerungen](17-erinnerungen.md)). Hat ein Admin das direkte Eintragen in Google Kalender eingeschaltet, kommt **Kalender** dazu (siehe [Termine in den Kalender](16-termine-und-kalender.md#direkt-eintragen-mit-google)). Hat ein Admin den Posteingang eingeschaltet, gibt es den Reiter **Posteingang**: Dort verbindest du bis zu fünf E-Mail-Postfächer und wählst je Postfach die Ordner (siehe [Postfach verbinden](20-posteingang.md#postfach-verbinden)). Im Reiter **App** installierst du Digital Brain als App (siehe [App](#app)).

## API-Keys

Ein API-Key ist ein langer geheimer Schlüssel, mit dem ein Programm in deinem Namen auf Digital Brain zugreifen darf. Du brauchst ihn in zwei Fällen:

- für einen **KI-Assistenten** (siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md)),
- als **Passwort für Git**, wenn du ein Repo klonst oder pushst (siehe [Repos und Git](09-repos-und-git.md)).

Ein Key kann nie mehr, als du selbst darfst. Du bestimmst bei jedem Key, auf welche Projekte und Topics er zugreifen darf und ob nur lesend oder auch schreibend.

### Deine Keys

Der Abschnitt **Deine Keys** listet alle Keys, die du angelegt hast. Zu jedem Key steht:

- der Name und der Anfang des Keys (`dbk_…`). Den ganzen Key zeigt die Seite nie wieder an,
- wann er angelegt wurde, wann er abläuft und wann er zuletzt benutzt wurde,
- worauf er zugreifen darf, zum Beispiel „Projekt Garten: Lesen“ oder „Topic Garten / Beete: Schreiben“,
- sein Transfer-Recht: **aus**, **ablegen** oder **lesen und ablegen**,
- **Darf Topics anlegen**, wenn du ihm das erlaubt hast.

Ein Key, der abgelaufen oder widerrufen ist, ist so markiert und funktioniert nicht mehr.

Weißt du nicht mehr, welchen Key ein KI-Assistent benutzt, frag ihn einfach („Mit welchem Key arbeitest du?“). Er nennt den Namen, den der Key gerade hat, und dahinter den Anfang `dbk_…`. Über den Anfang findest du den Eintrag in der Liste, auch wenn zwei Keys gleich heißen (siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md#was-die-ki-darf)).

![Die Seite „API-Keys“ mit einem Key unter „Deine Keys“ und dem Formular „Neuer Key“](../../public/hilfe-bilder/api-keys.png)

Steht bei einem Zugriff **kein Zugriff mehr**, hast du selbst keinen Zugriff mehr auf dieses Projekt oder Topic, etwa weil dich jemand als Mitglied entfernt hat. Dann kann auch der Key dort nichts mehr. Beim nächsten Bearbeiten fällt der Eintrag weg.

### Neuen Key anlegen

Die Schritte stehen unter [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md#api-key-anlegen). In Kürze: Name, Laufzeit, Zugriff je Projekt oder Topic, bei Bedarf **Darf Topics anlegen**, Transfer-Recht, **Key anlegen**. Den Key siehst du nur einmal.

### Key bearbeiten

Mit **Bearbeiten** neben einem Key änderst du nachträglich:

- den **Namen**,
- die **Laufzeit**: Voreingestellt ist **Unverändert**. Du kannst sie ab heute neu setzen (30 Tage, 90 Tage, 1 Jahr) oder auf **Unbegrenzt** stellen,
- den **Zugriff** je Projekt und Topic: **Lesen**, **Schreiben** oder **—** (kein Zugriff). Die Auswahl ist dieselbe wie beim Anlegen und zeigt den aktuellen Stand,
- den Haken **Darf Topics anlegen**. Was er bewirkt, steht unter [Topics anlegen lassen](12-ki-assistenten-verbinden.md#topics-anlegen-lassen),
- das **Transfer-Recht**.

Drück dann auf **Änderungen speichern**. Wie beim Anlegen braucht der Key mindestens einen Zugriff oder ein Transfer-Recht.

Gut zu wissen:

- **Der Key selbst bleibt gleich.** Programme, die ihn benutzen, musst du nicht ändern. Den Key im Klartext siehst du dabei nicht noch einmal.
- **Die Änderungen gelten sofort**, beim nächsten Aufruf des Programms. Nimmst du einem Key das Schreiben weg, kann ein KI-Assistent ab dann nur noch lesen. Manche Assistenten merken sich die Liste ihrer Werkzeuge; versucht er trotzdem zu schreiben, wird das abgelehnt.
- Ein **abgelaufener** Key wird mit einer neuen Laufzeit wieder gültig. Ein **widerrufener** Key lässt sich nicht mehr bearbeiten — leg dann einen neuen an.
- Zugriffe mit dem Vermerk **kein Zugriff mehr** stehen durchgestrichen im Formular und werden beim Speichern entfernt.

### Widerrufen

Mit **Widerrufen** sperrst du einen Key sofort. Alle Programme, die ihn benutzen, verlieren den Zugriff beim nächsten Versuch. Das ist das Mittel der Wahl, wenn ein Key verloren gegangen ist oder du ihn nicht mehr brauchst.

Willst du einem Key nur weniger erlauben, musst du ihn nicht widerrufen: **Bearbeiten** genügt.

> **Tipp:** Leg für jedes Gerät oder Programm einen eigenen Key an, mit möglichst wenig Rechten. Geht eins verloren, sperrst du nur diesen.

## Sicherheit

Hier richtest du die Zwei-Faktor-Anmeldung ein, erzeugst neue Wiederherstellungscodes oder schaltest sie ab. Alles dazu steht unter [Zwei-Faktor-Anmeldung](02-zwei-faktor-anmeldung.md).

## App

Im Reiter **App** startest du die Installation als App jederzeit von Hand, auch wenn du den Hinweis auf der Übersicht weggeklickt hast. Bietet dein Browser die Installation an, öffnet **App installieren** seinen Dialog. Sonst steht dort die Anleitung für dein Gerät (Android, iPhone/iPad oder Computer), die anderen unter **Andere Geräte**. Nutzt du Digital Brain schon als App, steht dort **Bereits installiert**. Mehr unter [Als App installieren](11-am-handy.md#als-app-installieren).

## Sitzung und Abmelden

Du bleibst nach der Anmeldung etwa 30 Tage angemeldet. Mit **Abmelden** im Konto-Menü unten in der Seitenleiste beendest du die Sitzung auf diesem Gerät sofort. Am Handy findest du den Knopf unter **Mehr**.
