# Für Admins

Dieses Thema siehst nur du, weil du Admin bist. Admins laden neue Leute ein, vergeben ihre Rechte in Projekten, sperren Konten und kümmern sich um die Einstellungen der ganzen Installation. Im Konto-Menü unten in der Seitenleiste stehen dafür die Punkte **Verwaltung** und **Benutzerverwaltung**, am Handy unter **Mehr**. So erreichst du die Liste der Nutzer mit einem Klick.

Admins haben in allen Projekten alle Rechte, außer in **privaten Projekten** (siehe [Private Projekte](#private-projekte)). Wer kein Admin ist, sieht den Punkt **Verwaltung** gar nicht.

Die **Verwaltung** steht in derselben Leiste wie deine persönlichen Einstellungen, in der Gruppe **Instanz (Admin)** (siehe [Aufbau der Einstellungen](13-einstellungen-und-api-keys.md#aufbau-der-einstellungen)). Die Adressen sind dieselben geblieben (`/verwaltung`, `/verwaltung/benutzer` …). Die Gruppe hat fünf Einträge — im Folgenden heißen sie wie bisher Reiter:

- **Administration:** Einstellungen für alle, also Zwei-Faktor-Pflicht, Betreiber für Datenschutz und Nutzungsbedingungen, Adresse des KI-Connectors, Google Kalender, Posteingang, Abruf von Zielseiten, Texterkennung, Transkription, öffentliche Links und die laufende Version (siehe [Aufbau der Administration](#aufbau-der-administration)). Diese Seite öffnet **Verwaltung** im Konto-Menü.
- **Benutzerverwaltung:** die Liste aller Nutzer, das Einladen und je Person eine Seite mit ihren Rechten in allen Projekten und Topics.
- **KI-Endpunkte:** Sprachmodelle für die KI-Auswertung (siehe [KI-Endpunkte](#ki-endpunkte)).
- **Private Projekte:** Projekte, in die du nicht hineinsehen darfst, nur mit Name und Eigentümer.
- **Betreiber und Rechtliches:** springt auf der Seite **Administration** zum Abschnitt **Betreiber** (siehe [Betreiber für Datenschutz und Nutzungsbedingungen](#betreiber-fuer-datenschutz-und-nutzungsbedingungen)).

Mit **Einstellung suchen** findest du auch hier schnell hin, zum Beispiel mit „einladen“ oder „Impressum“. Nicht-Admins sehen die Gruppe **Instanz** nicht.

![Der Reiter Administration mit den ersten Abschnitten](../../public/hilfe-bilder/verwaltung.png)

## Aufbau der Administration

Oben auf der Seite steht eine Liste aller Abschnitte. Ein Klick springt direkt hin. Die Abschnitte sind in fünf Gruppen geordnet:

- **Anmeldung und Rechtliches:** MFA-Pflicht, Betreiber
- **Verbindungen:** KI-Connector, Google Kalender, Posteingang
- **Inhalte auswerten:** Zielseiten von Links, Texterkennung, Transkription
- **Teilen:** Öffentliche Links
- **Installation:** Laufende Version

Alles, was nur an oder aus sein kann, hat einen **Schalter** rechts neben dem Namen. Er **speichert sofort**, einen Knopf **Speichern** gibt es dafür nicht. Darunter steht der Zustand und nach dem Umschalten eine kurze Bestätigung. Klappt es nicht, springt der Schalter zurück, und die App sagt, warum. Bei weitreichenden Änderungen fragt sie vorher nach. Texte und Auswahllisten speicherst du wie bisher mit **Speichern**.

Was eine Einstellung genau bewirkt, steht jeweils eingeklappt unter **Erläuterung**.

## Benutzerverwaltung

Im Reiter **Benutzerverwaltung** siehst du alle Personen mit Rolle, Status, wann sie zuletzt angemeldet waren und ob sie die Zwei-Faktor-Anmeldung eingerichtet haben („MFA aktiv“ oder „ohne MFA“). Ein Tipp auf die E-Mail-Adresse öffnet die Seite der Person.

Über der Liste kannst du suchen und filtern. Ins Feld **Nutzer suchen** tippst du einen Teil des Namens oder der E-Mail-Adresse. Mehrere Wörter müssen alle vorkommen. Bei **Status** wählst du **Eingeladen** oder **Aktiv**. Darunter steht, wie viele Personen gerade zu sehen sind.

Gesperrte Konten stehen nicht in der Liste, sondern darunter in der eingeklappten Zeile **Gesperrte Nutzer** mit ihrer Anzahl. Ein Klick klappt sie auf; dort entsperrst du sie wieder. Die Suche gilt auch für diese Zeile.

![Der Reiter Benutzerverwaltung mit dem Formular Nutzer einladen und der Liste der Nutzer](../../public/hilfe-bilder/benutzerverwaltung.png)

### Nutzer einladen

Nur wer eingeladen ist, kann sich anmelden. Das geht so:

1. Öffne **Verwaltung** und dort den Reiter **Benutzerverwaltung**.
2. Gib im Feld **Nutzer einladen** die **E-Mail**-Adresse der Person ein. Es muss die Adresse sein, die ihr Konto bei GitHub oder Google verwendet.
3. Der **Name** ist freiwillig.
4. Wähl die **Rolle**: **Nutzer** oder **Admin**.
5. Drück auf **Einladen**.

Die Person meldet sich danach an der Adresse deiner Installation an, zum Beispiel `https://brain.example.de`. Bis dahin steht sie in der Liste als **Eingeladen**, danach als **Aktiv**.

Einladen allein gibt noch keinen Zugriff auf Projekte. Den vergibst du auf der Seite der Person (siehe [Rechte in Projekten und Topics](#rechte-in-projekten-und-topics)) oder ein Verwalter des Projekts im Reiter **Mitglieder** (siehe [Mitglieder und Rechte](04-mitglieder-und-rechte.md)).

### Nutzer verwalten

In der Liste und oben auf der Seite einer Person kannst du:

- die **Rolle ändern** (Nutzer oder Admin): neue Rolle wählen, dann **Ändern**. Der Knopf erscheint erst, wenn du eine andere Rolle gewählt hast; danach steht **Rolle gespeichert.** daneben,
- ein Konto **Sperren** und später wieder **Entsperren**. Beim Sperren endet jede laufende Sitzung der Person sofort. Gesperrte können sich nicht mehr anmelden,
- eine **MFA zurücksetzen**, wenn jemand Handy und Wiederherstellungscodes verloren hat. Auch dabei enden alle Sitzungen. Die Person richtet die Zwei-Faktor-Anmeldung danach neu ein.

Dich selbst kannst du nicht sperren, und der letzte aktive Admin lässt sich weder sperren noch zum Nutzer machen. So sperrst du dich nie versehentlich aus.

### Nutzer löschen

Hast du dich bei einer Einladung vertippt oder jemanden eingeladen, der nie gekommen ist, kannst du die Person **Löschen**. Die App fragt vorher nach. Mitgelöscht werden ihre Mitgliedschaften in Projekten und Topics, API-Keys, Sitzungen und persönlichen Einstellungen.

Löschen geht nur, solange die Person **noch nichts hinterlassen** hat: keine Notizen, Versionen, Dateien, Links, Grafiken, Repos, Transfer-Einträge oder Termine, kein eigenes Projekt, keine zugewiesenen Aufgaben, keine geänderten KI-Einstellungen oder Sicherungen, keine eingeladenen Personen und keine Einträge im Protokoll (dazu zählen auch das Einrichten der Zwei-Faktor-Anmeldung oder ein angelegter API-Key; eine bloße Anmeldung zählt nicht). Sonst verlören Inhalte und Protokoll ihren Urheber. Für solche Personen fehlt der Knopf; auf ihrer Seite steht, warum, zum Beispiel „Hat bereits Inhalte oder Spuren – nur sperren möglich.“ Dann sperrst du das Konto stattdessen. Einträge im Protokoll verfallen nach einer Frist, normalerweise nach einem Jahr, und zählen dann nicht mehr.

Dich selbst und den letzten aktiven Admin kannst du nicht löschen. Das Löschen steht im Protokoll, bis die Frist abläuft.

## Rechte in Projekten und Topics

Auf der Seite einer Person steht unter **Projekte und Topics** jedes Projekt der Installation, zuerst eingeklappt. Daneben siehst du die Rolle der Person, zum Beispiel **Bearbeiten**, **Kein Zugriff** oder **Eigentümer**, und wie viele Topics davon abweichen. Mit **Projekt oder Topic suchen** findest du ein Projekt schnell. **Nur Projekte mit Zugriff** blendet alle anderen aus.

Tipp auf ein Projekt, um es aufzuklappen:

1. Wähl bei **Rolle im Projekt** **Kein Zugriff**, **Lesen**, **Bearbeiten** oder **Verwalten**.
2. Drück auf **Speichern** in derselben Zeile. Jede Zeile speichert für sich, der Knopf wird erst nach einer Änderung aktiv.

Darunter stehen alle Topics des Projekts. Bei jedem steht, welche Rolle dort **wirksam** ist und woher sie kommt, zum Beispiel „Bearbeiten – vom Projekt geerbt“ oder „Kein Zugriff – eigene Topic-Rolle“. Für ein Topic wählst du:

- **Wie Projekt (geerbt):** Es gilt die Rolle im Projekt. Das ist der Normalfall.
- **Kein Zugriff**, **Lesen**, **Bearbeiten** oder **Verwalten:** eine eigene Rolle nur für dieses Topic. Sie ersetzt die Projekt-Rolle dort, nach oben und nach unten.

![Seite einer Person mit aufgeklapptem Projekt: Rolle im Projekt Bearbeiten, ein Topic mit Kein Zugriff, die übrigen vom Projekt geerbt](../../public/hilfe-bilder/benutzer-rechte.png)

### Die Projekt-Rolle gilt auch für neue Topics

Die **Rolle im Projekt** gilt für alle Topics, auch für solche, die erst später angelegt werden. Gibst du Ben im Projekt „Haus & Garten“ **Bearbeiten**, darf er auch im Topic „Keller“ bearbeiten, das jemand nächste Woche anlegt. Du musst dafür nichts tun. Das gilt auch für seine API-Keys, die für das ganze Projekt freigegeben sind.

Nur wo du bei einem Topic etwas anderes als **Wie Projekt (geerbt)** einträgst, gilt dort diese eigene Rolle.

### Abweichungen wieder entfernen

**Topic-Abweichungen entfernen** setzt in diesem Projekt alle Topics der Person auf **Wie Projekt (geerbt)**. Danach gilt überall wieder die Rolle im Projekt. Der Knopf ist nur aktiv, wenn es Abweichungen gibt. Es gilt alles oder nichts: Geht unterwegs etwas schief, bleiben alle Topic-Rollen wie vorher, und die App zeigt einen Fehler.

### Was beim Entfernen der Projekt-Rolle passiert

Stellst du die **Rolle im Projekt** auf **Kein Zugriff**, bleiben eigene Topic-Rollen bestehen. Die Person sieht dann vom Projekt nur den Namen und genau die Topics, in denen sie eine eigene Rolle hat. Die App fragt vorher nach, und auf der Seite steht danach ein Hinweis. Soll die Person gar nichts mehr sehen, drück zusätzlich auf **Topic-Abweichungen entfernen**.

### Eigentümer und Admins

- Wer ein Projekt angelegt hat, ist dort **Eigentümer** und hat immer alle Rechte, in jedem Topic. Bei diesem Projekt gibt es deshalb nichts auszuwählen.
- Admins haben überall **Verwalten**, außer in privaten Projekten. Was du bei einem Admin einträgst, gilt erst, wenn du seine Rolle wieder auf **Nutzer** stellst. Ein Hinweis oben auf der Seite erinnert daran.
- Gesperrten Personen kannst du Rechte nur wegnehmen, nicht neu geben.
- **Private Projekte** stehen hier nur, wenn du sie selbst verwalten darfst. Alle anderen fehlen in der Liste. Hat die Person dort Zugang, steht oben nur ihre Zahl, zum Beispiel „Dazu kommt 1 privates Projekt“. Rollen darin vergeben Eigentümer und Verwalter des Projekts, nicht du.

Auf dem Reiter **Mitglieder** eines Projekts oder Topics ist jede E-Mail-Adresse für dich ein Link auf die Seite der Person.

## Zwei-Faktor-Anmeldung für alle zur Pflicht machen

Im Reiter **Administration** steht der Schalter **Zwei-Faktor-Anmeldung (MFA) für alle Pflicht**.

- **Eingeschaltet:** Wer noch keine MFA hat, richtet sie bei der nächsten Anmeldung ein.
- **Ausgeschaltet:** Die MFA ist freiwillig.

Du kannst die Pflicht nur einschalten, wenn du selbst die MFA eingerichtet hast (unter **Einstellungen**, **Sicherheit**). Bei Pflicht kann niemand sie mehr abschalten. Wie sie funktioniert, steht unter [Zwei-Faktor-Anmeldung](02-zwei-faktor-anmeldung.md).

## Adresse des KI-Connectors

Wer claude.ai, Claude Desktop oder die Handy-App mit Digital Brain verbinden will, braucht dafür eine öffentliche Adresse, den Connector. Du trägst sie im Reiter **Administration**, Abschnitt **Adresse des KI-Connectors** ein und drückst auf **Speichern**. Sie muss mit `https://` beginnen. Die Nutzer sehen sie danach auf der Seite **API-Keys** und können sie kopieren (siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md)).

Lässt du das Feld leer, gilt die Adresse, die der Betreiber beim Aufsetzen der Installation hinterlegt hat. Unter dem Feld steht, ob es sie gibt.

## Betreiber für Datenschutz und Nutzungsbedingungen

Digital Brain hat zwei Seiten, die jeder ohne Anmeldung lesen kann: die Datenschutzerklärung unter `/datenschutz` und die Nutzungsbedingungen unter `/nutzungsbedingungen`. Beide sind unten auf der Anmeldeseite verlinkt. Sie beschreiben, welche Daten die App verarbeitet und was für die Nutzung gilt.

Im Reiter **Administration**, Abschnitt **Betreiber (Datenschutz und Nutzungsbedingungen)**, trägst du **Name**, **Kontaktadresse** und, wenn du willst, eine **Anschrift** ein und drückst auf **Speichern**. Die Seiten nennen diese Angaben als Verantwortlichen und als Kontakt für Anfragen.

> **Achtung:** Was du hier einträgst, ist öffentlich sichtbar, auch für Fremde. Lässt du die Felder leer, steht auf den Seiten nur „die Person, die diese Instanz betreibt“.

Die Texte passen sich an: Der Abschnitt zu Google Kalender erscheint nur, wenn das direkte Eintragen eingeschaltet ist. Ebenso nennt die Datenschutzerklärung die Betreiber fremder Webseiten nur dann als Empfänger, wenn der Abruf der Zielseiten eingeschaltet ist. Ob die Texte für deine Installation rechtlich ausreichen, musst du selbst beurteilen.

## Google Kalender einschalten

Termine aus Notizen kann jeder ohne Einrichtung über den Google-Link oder als .ics-Datei übernehmen. Das direkte Eintragen in einen Zielkalender je Topic (siehe [Termine in den Kalender](16-termine-und-kalender.md#direkt-eintragen-mit-google)) ist zuerst ausgeschaltet und für alle unsichtbar. Erst muss der Betreiber das Google-Cloud-Projekt vorbereiten (Anleitung `docs/betrieb/zugangsdaten.md`, Abschnitt 9). Danach schaltest du im Reiter **Administration** den Schalter **Google Kalender (direkt eintragen)** ein. Vorher ist er gesperrt. Dort steht auch die Weiterleitungsadresse, die bei Google eingetragen sein muss. Schaltest du ihn aus, verschwindet alles wieder.

## Zielseiten gespeicherter Links abrufen

Normalerweise kennt Digital Brain von einem Link nur Titel, Beschreibung und Adresse. Im Reiter **Administration** legst du mit dem Schalter **Zielseiten gespeicherter Links abrufen** für die ganze Installation fest, dass der Server die Seite hinter jedem Link abruft und ihren Text in die Suche aufnimmt (siehe [Die Seite hinter dem Link](05-notizen.md#die-seite-hinter-dem-link)). Nach dem Einschalten holt er auch alle bisher gespeicherten Links nach und nach ab, etwa einen alle drei Sekunden.

Was du wissen solltest, bevor du einschaltest:

- Der Server geht dafür ins Internet. Die Betreiber der Seiten sehen die Adresse deines Servers und wann abgerufen wurde, aber nichts über die Person, die den Link gespeichert hat.
- Abgerufen werden nur öffentliche Seiten. Adressen im eigenen Netz (Router, NAS, der Server selbst) lehnt die App immer ab, auch wenn eine Seite dorthin weiterleitet.
- Die Datenschutzerklärung nennt den Abruf, solange er eingeschaltet ist.
- Der Schalter gibt außerdem frei, dass KI-Assistenten Dateien von Internetadressen in Digital Brain ablegen lassen, aber nur mit einem Key, bei dem der Haken **Darf Dateien von Adressen laden** gesetzt ist (siehe [Dateien übergeben](12-ki-assistenten-verbinden.md#dateien-uebergeben)). Ausschalten sperrt auch das sofort.

Schaltest du ihn aus, enden alle weiteren Abrufe sofort. Schon gelesener Text bleibt gespeichert und durchsuchbar.

## Posteingang

Im Reiter **Administration** schaltest du mit dem Schalter **Posteingang (E-Mail per IMAP)** für die ganze Installation den Posteingang ein (siehe [Posteingang](20-posteingang.md)). Zuerst ist er aus und für alle unsichtbar. Eingeschaltet kann jede Person bis zu fünf eigene Postfächer verbinden und Mails als Notiz übernehmen.

Was du wissen solltest, bevor du einschaltest:

- Der Server verbindet sich dafür mit den Mailservern, die die Leute eintragen. Nur verschlüsselt, nur über die Ports 993 und 143 und nie mit Adressen im eigenen Netz.
- Die Passwörter liegen verschlüsselt in der Datenbank. Mails selbst speichert die App nicht, nur was jemand ausdrücklich übernimmt.
- Du als Admin siehst fremde Postfächer nicht, auch nicht in der Verwaltung.
- Die Datenschutzerklärung nennt den Posteingang, solange er eingeschaltet ist.

Schaltest du ihn aus, verschwindet der Posteingang wieder für alle. Gespeicherte Verbindungen bleiben erhalten, werden aber nicht mehr benutzt.

## Öffentliche Links

Im Reiter **Administration** erlaubst du mit dem Schalter **Öffentliche Teilen-Links** für die ganze Installation, dass Notizen, gespeicherte Links, Dateien, Grafiken und ganze Topics über eine Adresse **ohne Anmeldung** gezeigt werden können (siehe [Inhalte öffentlich teilen](21-oeffentlich-teilen.md)). Zuerst ist das aus und für die meisten unsichtbar. Du als Admin findest im Menü **Mehr** einer Notiz, eines Links, einer Datei oder einer Grafik dann den Hinweis **Öffentlich teilen ist ausgeschaltet** mit Link hierher.

Was du wissen solltest, bevor du einschaltest:

- Teilen darf, wer den Inhalt bearbeiten darf, auch ein ganzes Topic. Ein geteiltes Topic zeigt auch alles, was später dazukommt. In privaten Projekten nur der Eigentümer — auch du als Admin nicht. KI-Assistenten (API-Keys) können nie teilen.
- Die Seiten unter `/s/…` sind aus dem Internet erreichbar, sobald deine Installation es ist. Steht vor der App eine zusätzliche Anmeldung des Reverse-Proxys, musst du `/s/` dort ausnehmen.
- Die Zugriffslogs deines Reverse-Proxys enthalten die vollständige Adresse eines Links — und damit sein Geheimnis. Schütze diese Logs oder kürze dort den Pfad (Betriebsdoku, Abschnitt Reverse-Proxy).
- Die Datenschutzerklärung nennt die Funktion, solange sie eingeschaltet ist.
- Eingeschaltet erscheint für alle der Menüpunkt **Freigaben**. Dort sieht jede Person die Adressen **ihrer eigenen** Links. Dafür speichert die App die Adressen verschlüsselt. Den Schlüssel leitet sie aus dem Server-Geheimnis ab (Betriebsdoku, `AUTH_SECRET`). Wer eine Sicherung der Datenbank **und** dieses Geheimnis hat, kann die Adressen aller aktiven Links lesen — bewahre beides getrennt auf. Auch du als Admin siehst fremde Adressen in der App nicht.

Schaltest du aus, liefern sofort **alle** vorhandenen Links „Nicht gefunden“. Sie bleiben aber gespeichert: Schaltest du wieder ein, gelten sie wieder, sofern sie nicht abgelaufen oder widerrufen sind. Einzelne Links beendet man mit **Widerrufen**.

## KI-Endpunkte

Im Reiter **KI-Endpunkte** der Verwaltung richtest du Sprachmodelle ein, die Fragen in der Suche beantworten, Inhalte zusammenfassen, Termine und Aufgaben vorschlagen und Scans lesen können (siehe [KI-Auswertung](18-ki-auswertung.md)). Ein Endpunkt allein bewirkt noch nichts: Erst wenn ein Verwalter ihn einem Projekt oder Topic zuweist, gehen dessen Inhalte dorthin.

![Die Seite KI-Endpunkte mit einem Endpunkt im eigenen Netz](../../public/hilfe-bilder/ki-endpunkte.png)

Unter **Neuer KI-Endpunkt** trägst du ein:

- **Name** und **Schnittstelle**: **OpenAI-kompatibel** für Ollama, LM Studio und viele Anbieter, **Anthropic Messages API** für Claude.
- **Adresse** und **Modell**, genau so, wie der Dienst sie nennt. Adressen im eigenen Netz sind erlaubt.
- **API-Schlüssel**, falls der Dienst einen braucht. Er wird verschlüsselt gespeichert und danach nur noch als „gesetzt“ angezeigt.
- **Wo läuft der Endpunkt?** **Im eigenen Netz** oder **Fremder Dienst**. Fremde Dienste werden bei der Auswahl deutlich gekennzeichnet, und die Datenschutzerklärung nennt sie (ohne Namen).
- Grenzen für Kontext, Antwortlänge, Zeitlimit und gleichzeitige Anfragen, dazu **Eingeschaltet** und **Allgemein wählbar**. Ist ein Endpunkt nicht allgemein wählbar, dürfen nur Admins ihn zuweisen.
- **Versteht Bilder (Scans und Fotos lesen)**, wenn das Modell Bilder lesen kann (zum Beispiel ein Vision-Modell in Ollama oder Claude). Nur dann können Verwalter an ihren Orten **Scans und Fotos lesen** einschalten.

Danach **Verbindung testen**. Die Karte zeigt den Status (erreichbar, letzter Fehler, nächster Versuch), von wie vielen Orten der Endpunkt genutzt wird und den Verbrauch.

Später schaltest du einen Endpunkt mit dem Schalter **Eingeschaltet** auf seiner Karte aus und wieder ein. Er speichert sofort. Die Orte, die ihn nutzen, bleiben zugewiesen und arbeiten so lange ohne KI-Auswertung.

### Verbrauch je Endpunkt

Unter jedem Endpunkt stehen Anfragen, Fehler und Token (ein / aus) für **heute**, **7 Tage** und **30 Tage**. Aufgeklappt zeigt **30 Tage je Funktion**, wofür die Anfragen waren: Antworten, Kurzfassungen, Termine/Aufgaben, Bilder lesen, Transkription und Verbindungstests. Die Token meldet der Dienst selbst. Meldet er keine, schätzt die App sie (Zeichen geteilt durch 4).

Bei einem **fremden Dienst** steht ein Hinweis darunter: Anfragen kosten dort in der Regel Geld, und Inhalte der zugewiesenen Orte verlassen das eigene Netz. Die Zahlen hier sind ein Anhaltspunkt, keine Abrechnung. Die genauen Kosten nennt der Anbieter.

> **Gut zu wissen:** Ist der Rechner mit dem Modell aus, läuft die App normal weiter. Kurzfassungen, Vorschläge und das Lesen von Scans werden nachgeholt, sobald er wieder antwortet. **Endpunkt löschen** stellt alle Orte, die ihn nutzen, auf „keine KI-Auswertung“. Kein Topic fällt dabei still auf das Modell seines Projekts zurück.

Änderst du beim **Bearbeiten** die **Adresse** oder die **Schnittstelle** eines Endpunkts, stehen alle Orte in privaten Projekten, die ihn nutzen, danach auf „keine KI-Auswertung“. Sonst könnten Inhalte privater Projekte unbemerkt an einen anderen Server gehen. Die Meldung nach dem Speichern nennt nur die Zahl. Die Verwalter dort wählen den Endpunkt bei Bedarf neu.

Schritt für Schritt für einen Windows-Rechner mit Ollama oder LM Studio: `docs/betrieb/lokales-llm.md`, für Claude: `docs/betrieb/zugangsdaten.md`, Abschnitt 11.

Soll ein Endpunkt auch **transkribieren** (Audio und Video in Text, siehe [Audio und Video](22-audio-und-video.md)), hake beim Anlegen oder **Bearbeiten** unter **Transkription (Audio und Video)** an: **Kann transkribieren**. Das geht nur mit **OpenAI-kompatibel** (Schnittstelle `/v1/audio/transcriptions`, zum Beispiel speaches, LocalAI oder der Server von whisper.cpp). Unter **Modell für Transkription** steht der Name des Sprach-Modells (leer = das Modell oben), unter **Größte Datei (MB)** die Grenze des Dienstes. Längere Aufnahmen teilt die App in Abschnitte. Anleitung für einen Rechner im eigenen Netz: `docs/betrieb/whisper-endpunkt.md`.

## Transkription auf diesem Server

Ohne KI-Endpunkt kann der Server selbst transkribieren. Der Abschnitt **Transkription auf diesem Server** in der **Administration** ist zunächst aus.

1. Schalte **Transkription auf diesem Server** ein. Darunter klappt **Modell und Sprache** auf: Wähle die **Modellgröße** und die **Sprache der Aufnahmen** und drück auf **Speichern**.
2. Drücke bei der gewählten Größe **Modell laden**. Die App holt die Modelldatei einmalig aus dem offiziellen Speicher des whisper.cpp-Projekts bei Hugging Face und prüft ihre Prüfsumme. Der Fortschritt steht in der Liste.
3. Steht oben **Bereit**, können Verwalter in ihren Projekten und Topics unter **KI-Auswertung** den Weg wählen und die Automatik einschalten.

| Größe | Datei | Einordnung (Richtwert) |
|---|---|---|
| tiny | 75 MB | am schnellsten, mehr Fehler |
| base | 141 MB | guter Mittelweg (Vorgabe) |
| small | 465 MB | genauer, auf einer NAS-CPU oft langsamer als die Aufnahme lang ist |

Es läuft immer nur eine Transkription zugleich, mit niedriger Priorität. Andere Hintergrundarbeit wie Suchindex und Erinnerungen läuft weiter, wird aber langsamer, solange transkribiert wird. Modelle musst du nicht sichern: **Löschen** gibt Platz frei, **Modell laden** holt sie jederzeit neu. Mehr für den Betrieb (Speicher, Variablen): `docs/betrieb/transkription.md`.

## Texterkennung

Gescannte PDFs ohne Textebene und Fotos liest der Server selbst (Programm Tesseract, Deutsch und Englisch, ohne KI, nichts verlässt den Server). Der Text kommt in die Suche und in die [Erstauswertung](23-erstauswertung.md#texterkennung). Der Abschnitt **Texterkennung für Scans und Fotos** in der **Administration** ist zunächst **eingeschaltet** und zeigt, ob die nötigen Programme auf dem Server vorhanden sind.

- Ausschalten stoppt neue Läufe sofort. Schon erkannter Text bleibt.
- Wieder einschalten liest auch die schon vorhandenen Scans, nach und nach. Scans in archivierten Projekten und Topics folgen, sobald jemand sie wiederherstellt.
- Konnte sie von einer Datei keine Seite lesen, etwa weil auf dem Server ein Programm fehlte oder er überlastet war, startet **Erneut lesen** unter **Erstauswertung** sie dort neu.
- Ist die Texterkennung aus oder findet sie nichts, kann an Orten mit **Scans und Fotos lesen** das Bildmodell eines KI-Endpunkts einspringen (siehe [KI-Auswertung](18-ki-auswertung.md#scans-und-fotos-lesen)). Dann gehen die Seitenbilder an diesen Endpunkt.

Es läuft immer nur eine Datei zugleich, mit niedriger Priorität, auf derselben Warteschlange wie die Transkription. Je Datei liest die App höchstens 20 Seiten und arbeitet höchstens 15 Minuten. Beide Grenzen lassen sich für den Betrieb ändern: `docs/betrieb/variablen.md`.

Nach einem Update wertet die App außerdem alle vorhandenen Dateien und Links einmal aus (Kurzauszug, Eckdaten, Termine). Auch das geschieht gedrosselt im Hintergrund, eine Quelle nach der anderen. Archivierte Projekte und Topics lässt sie dabei aus und holt sie nach, sobald jemand sie wiederherstellt.

## Private Projekte

Der Eigentümer eines Projekts kann es **privat** schalten (siehe [Private Projekte](03-projekte-und-topics.md#private-projekte)). Dann hast du als Admin dort keine Rechte mehr. Du siehst es nicht in **Projekte**, nicht auf der Übersicht, nicht in der Suche und nicht über KI-Assistenten. Rufst du die Adresse direkt auf, meldet die App „Nicht gefunden“. Trägt dich jemand als Mitglied ein, hast du genau diese Rolle.

Im Reiter **Private Projekte** der Verwaltung stehen alle privaten Projekte, in die du nicht hineinsehen darfst, nur mit **Name**, **Eigentümer** und Anlagedatum. Mehr erfährst du nicht: keine Beschreibung, keine Topics, keine Mitglieder, keine Inhalte, keine Größe.

Ein solches Projekt kannst du trotzdem löschen, etwa wenn der Eigentümer nicht mehr mitmacht:

1. Tipp beim Projekt auf **Löschen …**.
2. Tipp den Namen des Projekts genau so ein, wie er dasteht.
3. Drück auf **Endgültig löschen** und bestätige die Rückfrage.

> **Vorsicht:** Das löscht alle Inhalte unwiderruflich, und du kannst sie vorher nicht ansehen. Sprich im Zweifel zuerst mit dem Eigentümer. Das Protokoll der App vermerkt, dass ein Admin ohne Einblick gelöscht hat.

Privat schalten oder wieder öffnen kann nur der Eigentümer, du nicht. Auch über die Benutzerverwaltung kannst du dich oder andere dort nicht eintragen.

> **Ehrliche Grenze:** Der Schutz gilt in der App. Wer den Server betreibt, also Zugriff auf Datenbank, Datenordner oder Sicherungen hat, kann die Daten technisch weiterhin lesen. Das Gleiche gilt für den Betreiber eines KI-Endpunkts, den der Eigentümer seinem Projekt zuweist. Sag das deinen Nutzern ehrlich.

## Checkliste für eine neue Installation

1. Unter **Einstellungen**, **Sicherheit** die eigene Zwei-Faktor-Anmeldung einrichten.
2. In der **Verwaltung**, Reiter **Administration**, **Zwei-Faktor-Anmeldung (MFA) für alle Pflicht** einschalten.
3. Im Reiter **Benutzerverwaltung** die Personen einladen, die mitarbeiten sollen.
4. Ein erstes Projekt anlegen und den Eingeladenen auf ihrer Seite unter **Projekte und Topics** eine **Rolle im Projekt** geben.
5. Wenn gewünscht: die Adresse des KI-Connectors eintragen, Google Kalender einschalten, den Abruf der Zielseiten gespeicherter Links einschalten und KI-Endpunkte einrichten.

## Typische Stolpersteine

- **„Jemand kommt trotz Einladung nicht hinein.“** Die eingeladene Adresse muss genau die sein, die das Konto bei GitHub oder Google meldet. Lade im Zweifel die andere Adresse ein.
- **„Der Schalter für die MFA-Pflicht springt zurück.“** Du musst die Zwei-Faktor-Anmeldung zuerst selbst einrichten.
- **„Ich kann einen Admin nicht zum Nutzer machen.“** Der letzte aktive Admin bleibt immer Admin, damit sich niemand aussperrt.
- **„Ein neuer Nutzer sieht keine Projekte.“** Einladen allein gibt noch keinen Zugriff. Gib der Person auf ihrer Seite eine **Rolle im Projekt**.
- **„Jemand sieht ein Topic nicht, obwohl er im Projekt Mitglied ist.“** Bei diesem Topic steht eine eigene Rolle **Kein Zugriff**. Stell es auf **Wie Projekt (geerbt)** oder drück auf **Topic-Abweichungen entfernen**.
- **„Nach dem Entfernen sieht die Person das Projekt immer noch.“** Sie hat noch eigene Topic-Rollen. Drück auf **Topic-Abweichungen entfernen**.

## Laufende Version

Ganz unten auf der Seite **Administration** steht unter **Laufende Version**, welcher Stand der App gerade läuft. So siehst du nach einem Update, ob es angekommen ist:

- **Version:** dieselbe Angabe wie im Konto-Menü und unter [Neuigkeiten](/neuigkeiten).
- **Commit:** der kurze Name des Standes im Quelltext, aus dem die App gebaut wurde.
- **Image gebaut:** wann das war.

Steht dort „lokaler Stand“, wurde die App nicht über den üblichen Weg gebaut, zum Beispiel auf einem Entwicklungsrechner. Das ist kein Fehler. Commit und Bauzeit sehen nur Admins; wer nicht angemeldet ist, sieht auch die Version nicht.

## Mehr für den Betrieb

Alles, was das Aufsetzen und den Betrieb betrifft, steht nicht hier, sondern in den Anleitungen im Ordner `docs/betrieb` des Projekts: Installation mit Portainer, Datensicherung und der Connector für claude.ai. Auf der Seite [Neuigkeiten](/neuigkeiten) siehst du als Admin bei jedem Release auch die Hinweise „Für den Betrieb“, zum Beispiel was beim Update zu beachten ist.
