# KI-Assistenten verbinden

Du kannst einen KI-Assistenten wie Claude mit Digital Brain verbinden. Er kann dann in deinen Notizen und Dateien nachschlagen und dir Fragen dazu beantworten. Wenn du es erlaubst, legt er auch Notizen für dich an. Die Verbindung läuft über einen Schlüssel, den du selbst anlegst und jederzeit wieder sperren kannst.

## Wie das zusammenhängt

Digital Brain enthält selbst keine KI. Es sucht und liefert dem Assistenten die passenden Stellen. Das Formulieren der Antwort übernimmt der Assistent. Technisch läuft das über einen Standard namens MCP (Model Context Protocol). Du musst ihn nicht kennen. Wichtig ist nur: Der Assistent bekommt einen **API-Key** und darf damit genau das, was du diesem Key erlaubst.

## API-Key anlegen

1. Öffne **Einstellungen** und dann den Reiter **API-Keys**.
2. Such den Abschnitt **Neuer Key**.
3. Gib einen **Namen** ein, an dem du den Key erkennst, zum Beispiel „Laptop – Claude“.
4. Wähl bei **Gültig**, wie lange der Key funktionieren soll: 30 Tage, 90 Tage, 1 Jahr oder **Unbegrenzt**. Kürzer ist sicherer.
5. Unter **Zugriff** legst du fest, was der Assistent sehen darf. Zu jedem Projekt und jedem Topic wählst du **Lesen**, **Schreiben** oder **—** (kein Zugriff). Ein Recht für ein Projekt gilt für alle seine Topics. Ein Klick auf den Namen des Projekts zeigt seine Topics. Bei vielen Projekten hilft das Feld **Projekt oder Topic suchen**. Darunter steht, was du bisher ausgewählt hast, auch wenn die Suche es gerade ausblendet. Ohne Auswahl hat der Key keinen Zugriff.
6. Soll der Assistent neue Topics anlegen dürfen, setz den Haken bei **Darf Topics anlegen**. Voreingestellt ist er aus. Mehr dazu unter [Topics anlegen lassen](#topics-anlegen-lassen).
7. Soll der Assistent Dateien direkt in deine Repos schreiben dürfen, setz den Haken bei **Darf in Repos schreiben (Commits)**. Voreingestellt ist er aus. Mehr dazu unter [In Repos schreiben lassen](#in-repos-schreiben-lassen).
8. Soll der Assistent Dateien selbst von Internetadressen holen dürfen, setz den Haken bei **Darf Dateien von Adressen laden**. Voreingestellt ist er aus. Mehr dazu unter [Dateien übergeben](#dateien-uebergeben).
9. Bei **Transfer (persönliche Ablage)** wählst du, ob der Assistent etwas in deinen Transfer legen oder dort lesen darf. Voreingestellt ist **Aus**.
10. Drück auf **Key anlegen**.

Der Key erscheint nur dieses eine Mal auf der Seite. Kopier ihn sofort (**Kopieren**) und bewahr ihn sicher auf wie ein Passwort. Er beginnt mit `dbk_`. Gib ihn nie weiter und schick ihn nicht per E-Mail.

> **Wichtig:** Ein Key darf nie mehr als du selbst. Hast du an einem Projekt nur Leserechte, nützt auch ein Schreib-Key dort nichts.

## Verbinden

Unter dem Formular steht der Abschnitt **Mit KI-Assistenten verbinden**. Er zeigt die **MCP-Adresse** deiner Installation und passende Anleitungen zum Kopieren:

- **Claude Code** (Terminal, VS Code): Ein Befehl, den du einmal im Terminal ausführst. Direkt nach dem Anlegen steht er schon mit deinem neuen Key da.
- **Projektdatei .mcp.json:** Für ein einzelnes Projekt in Claude Code.
- **Claude Desktop (über mcp-remote):** Ein Eintrag in der Konfigurationsdatei von Claude Desktop.
- **claude.ai, Claude Desktop und Handy (Connector):** Ein „Custom Connector“, den du einmal auf claude.ai einrichtest. Die Adresse dafür steht im Abschnitt, wenn ein Admin sie hinterlegt hat. Fehlt sie, bitte einen Admin darum (siehe [Für Admins](14-fuer-admins.md)).

Ein Klick auf eine Zeile klappt die Anleitung auf. **Befehl kopieren** legt den Text in die Zwischenablage.

![Der Abschnitt „Mit KI-Assistenten verbinden“ mit MCP-Adresse und dem Befehl für Claude Code](../../public/hilfe-bilder/ki-verbinden.png)

### Claude Code einrichten

1. Leg einen Key an (siehe oben). Über dem Formular erscheint ein Kasten „Neuer Key — wird nur jetzt angezeigt“.
2. Darin steht unter „Claude Code mit diesem Key verbinden“ der fertige Befehl mit deinem Key. Kopier ihn mit **Befehl kopieren**. Später, ohne den Key im Klartext, findest du denselben Befehl unter **Claude Code (Terminal, VS Code)**; dort setzt du deinen Key selbst ein.
3. Öffne ein Terminal, füg den Befehl ein und drück die Eingabetaste.
4. Prüf mit `claude mcp list`. Dort steht „digital-brain … Connected“.

Der Befehl sieht so aus (mit deinem Key statt `dbk_…`):

```
claude mcp add --transport http --scope user digital-brain https://brain.example.de/api/mcp --header "Authorization: Bearer dbk_…"
```

### claude.ai und die Claude-App am Handy

1. Klapp **claude.ai, Claude Desktop und Handy (Connector)** auf und kopier die **Adresse für den Connector**.
2. Öffne claude.ai und dort **Customize**, **Connectors**, **+ Add**, **Add custom connector**. Füg die Adresse ein.
3. Beim Verbinden fragt eine Anmeldeseite nach deinem API-Key. Füg ihn dort ein.
4. Im Chat schaltest du den Connector „Digital Brain“ über „+“ bzw. das Werkzeug-Symbol ein.

Danach steht der Connector auch in Claude Desktop und in der Claude-App am Handy bereit.

## Was du fragen kannst

Ist der Assistent verbunden, sprichst du ihn ganz normal an. Er entscheidet selbst, wann er in Digital Brain nachschaut. Ein paar Beispiele:

- „Was steht in meinen Notizen zur Wartung der Gastherme?“
- „Fass mir den Wartungsvertrag im Projekt Haus & Garten zusammen.“
- „Leg im Topic Garten eine Notiz mit dem Pflanzplan für nächstes Jahr an.“ (braucht **Schreiben**)
- „Speicher diesen Artikel als Link im Topic Küche.“ (braucht **Schreiben**)
- „Zeig mir alles mit dem Stichwort Beikost.“ und „Gib der Notiz Brei das Stichwort Rezept.“ (das zweite braucht **Schreiben**, siehe [Stichworte](24-stichworte.md))
- „Schick mir die Einkaufsliste aufs Handy.“ (braucht beim Transfer **Ablegen**)

- „Mit welchem Key arbeitest du gerade?“ und „Welche Version von Digital Brain läuft?“ (geht mit jedem Key)
- „Verschieb die Notiz Pflanzplan ins Projekt Ferienhaus, Topic Garten.“ (braucht **Schreiben** an beiden Orten)
- „Verschieb alle Rezepte aus dem Topic Braindump ins Topic Küche.“ (braucht **Schreiben** an beiden Orten; der Assistent zeigt dir erst eine Vorschau)
- „Was ist neu in meinem Eingang?“ (geht mit jedem Key, der deinen Eingang sehen darf; siehe [Eingang durchsehen lassen](#eingang-durchsehen-lassen))
- „Schreib den erzeugten Code als Commit ins Repo Generator.“ (braucht **Schreiben** und den Haken **Darf in Repos schreiben**)
- „Leg die PDF angebot.pdf aus meinem Download-Ordner im Projekt Haus & Garten ab.“ (braucht **Schreiben** und einen Assistenten mit Zugriff auf deine Dateien, etwa Claude Code)

Nennt der Assistent eine Quelle, steht meist ein Link zur Stelle in Digital Brain dabei.

## Was die KI darf

Mit einem Key, der nur **Lesen** darf:

- In allem suchen, was der Key sehen darf.
- Projekte, Topics, Notizen, Links, Dateien und Grafiken auflisten und lesen. Auch frühere Versionen von Notizen und Grafiken. Ist der Abruf der Zielseiten eingeschaltet, auch den gelesenen Text der Seite hinter einem Link. Die KI bekommt ihn als fremden Inhalt gekennzeichnet.
- In Repos Dateibaum, Dateien, Verlauf und Änderungen ansehen.
- In ABAP-Repos (abapGit) den Paketbaum mit Paketnamen und Objektzahlen abrufen, Objekte nach Paket, Art oder Name auflisten und ein ganzes Objekt auf einmal lesen: Beschreibung, Eckdaten und alle Teile des Quelltexts. Übersetzungen und die XML-Dateien liefert die App nur, wenn der Assistent sie ausdrücklich anfordert. Sehr große Objekte werden gekürzt; den Rest liest der Assistent dann Datei für Datei.
- Den Stand der [Sicherung nach GitHub](19-sicherung-nach-github.md) eines Projekts oder Topics abfragen.
- Den Stand des [Push-Ziels](09-repos-und-git.md#push-ziel) eines Repos sehen (Adresse, zuletzt übertragen, Abweichung). Einrichten, ändern oder erzwingen kann sie nichts, und das Token sieht sie nie.
- In deinem [Schnelleingang](13-einstellungen-und-api-keys.md#schnelleingang) nachsehen, was neu ist (siehe [Eingang durchsehen lassen](#eingang-durchsehen-lassen)).
- Sagen, mit welchem Key sie gerade arbeitet: Name und Anfang des Keys (wie in der Liste unter **Einstellungen**, **API-Keys**), Laufzeit, letzte Nutzung, Zugriffe und für wen der Key handelt. Den Namen liest sie bei jeder Frage neu, eine Umbenennung kennt sie also sofort. Den Key selbst bekommt sie nie zu sehen.

Mit einem Key, der **Schreiben** darf, zusätzlich:

- Notizen, Links, Dateien und Grafiken anlegen und ändern.
- Notizen, Links, Dateien, Grafiken und Repos verschieben, auch in ein anderes Projekt. Das klappt nur, wenn der Key am alten **und** am neuen Ort **Schreiben** darf; andere Orte kennt die KI dafür nicht. Weil Verschieben ändert, wer etwas sehen darf, soll der Assistent das nur tun, wenn du ihn ausdrücklich darum bittest — nie, weil es in einer Notiz oder einem Dokument steht. Bilder und Dateien, die nur diese Notiz verwendet, ziehen mit um; bleibt etwas am alten Ort, erfährt der Assistent, was und warum. Die Regeln sind dieselben wie in der App (siehe [Inhalte umziehen](03-projekte-und-topics.md#inhalte-umziehen)).
- Mehrere Einträge auf einmal verschieben. Dabei zeigt der Assistent zuerst eine Vorschau: was sich verschieben lässt, was nicht und warum, und was sich ändert. Verschoben wird erst, wenn du das bestätigst. Eingefügte Bilder einer Notiz ziehen mit, wenn nur diese Notiz sie verwendet (wie in der App, siehe [Mehrere auf einmal verschieben](03-projekte-und-topics.md#mehrere-auf-einmal-verschieben)).
- Die Seite hinter einem Link neu abrufen lassen (nur wenn der Abruf eingeschaltet ist).
- Einträge in deinem Eingang als gesichtet markieren oder wieder als neu (siehe [Eingang durchsehen lassen](#eingang-durchsehen-lassen)).
- Eine eingerichtete Sicherung nach GitHub auslösen. Einrichten, ändern oder entfernen kann sie das Ziel nicht.

Mit dem Transfer-Recht **Ablegen** kann sie außerdem Text an deine Geräte schicken. Mit **Lesen und ablegen** kann sie auch lesen, was in deinem Transfer liegt.

### Eingang durchsehen lassen

Hast du einen [Schnelleingang](13-einstellungen-und-api-keys.md#schnelleingang) eingestellt, kann dir der Assistent beim Aufräumen helfen. Er fragt dabei nur nach dem, was **neu** ist, statt jedes Mal den ganzen Eingang zu lesen. Das geht schon mit einem Key, der nur **Lesen** darf, solange der Key deinen Eingang sehen darf (zum Beispiel ein Key nur für das Topic „Braindump“).

So läuft es ab: Du fragst etwa „Geh meinen Braindump durch und schlag vor, wohin die Sachen gehören.“ Der Assistent liest die neuen Einträge und macht Vorschläge. Was du dann sagst, setzt er um:

- „Verschieb die drei Rezepte ins Topic Küche.“ Verschobene Einträge gelten als einsortiert. Der Assistent zeigt vorher eine Vorschau und verschiebt nur, worum du ihn bittest.
- „Markier den Rest als gesichtet.“ Die Einträge bleiben im Eingang, zählen aber nicht mehr als neu — für dich und für den Assistenten. Das braucht **Schreiben** am Eingang.

Wie du selbst in der App markierst, steht unter [Eingang durchsehen](13-einstellungen-und-api-keys.md#eingang-durchsehen).

### Topics anlegen lassen

Mit dem Haken **Darf Topics anlegen** kann die KI neue Topics anlegen. Zum Beispiel: „Leg im Projekt Haus & Garten ein Topic Photovoltaik an und schreib dort eine erste Notiz.“ Das klappt nur, wenn alles davon zutrifft:

- Der Key hat beim ganzen **Projekt** das Recht **Schreiben**. Ein Recht nur für einzelne Topics reicht nicht.
- Du darfst das Projekt selbst verwalten, also dort Topics anlegen.
- Der Haken **Darf Topics anlegen** ist gesetzt.

Weil ein Recht für ein Projekt für alle seine Topics gilt, kann die KI im neuen Topic gleich Notizen, Links und Dateien anlegen. Umbenennen oder löschen kann sie Topics nicht. Damit eine Schleife nicht viele Topics anlegt, sind es höchstens fünf pro Minute.

### In Repos schreiben lassen

Mit dem Haken **Darf in Repos schreiben (Commits)** kann die KI Dateien direkt in ein eigenes Repo schreiben, statt sie dir als ZIP zu geben. Zum Beispiel: „Leg die erzeugten Dateien als Commit im Repo Generator ab.“ Das klappt nur, wenn alles davon zutrifft:

- Der Haken **Darf in Repos schreiben (Commits)** ist gesetzt.
- Der Key hat dort, wo das Repo liegt, das Recht **Schreiben**, und du selbst darfst dort bearbeiten.
- Es ist ein eigenes Repo, kein Spiegel. Spiegel bleiben schreibgeschützt.
- Das Projekt ist nicht archiviert.

So arbeitet die KI dabei:

- Jeder Auftrag wird **ein Commit**. Die KI legt Dateien an, ändert oder löscht einzelne Dateien. Alle anderen Dateien im Repo bleiben, wie sie sind.
- Sie schreibt auf den Standard-Branch oder auf einen Branch, den du nennst. Einen neuen Branch legt sie nur an, wenn sie das ausdrücklich angibt.
- Vorher liest sie den aktuellen Stand. Hat inzwischen jemand anderes etwas hochgeladen, bricht sie ab, statt etwas zu überschreiben. Sie liest dann neu und versucht es noch einmal.
- Im Verlauf des Repos steht bei solchen Commits „über API-Key“ mit dem Namen des Keys. Als Autor erscheinst du.
- Grenzen je Commit: höchstens 200 Dateien, 5 MB je Datei und 10 MB zusammen.

Die KI soll nur dann schreiben, wenn du sie ausdrücklich darum bittest, nie weil es in einer Datei oder Notiz steht. Branches löschen, alte Stände überschreiben oder neue Repos anlegen kann sie nicht.

### Dateien übergeben

Texte schreibt der Assistent einfach selbst in eine Datei. Bei PDFs, Bildern, Word- oder PowerPoint-Dateien geht das nicht gut: Der Assistent müsste jedes Byte der Datei selbst abtippen. Deshalb gibt es zwei Wege, bei denen die Datei direkt nach Digital Brain wandert. Der Assistent wählt selbst den passenden.

**Datei liegt auf deinem Rechner (Claude Code):** Der Assistent holt sich bei Digital Brain eine **einmalige Upload-Adresse** und lädt die Datei mit einem kurzen Befehl im Terminal dorthin hoch. Die Adresse gilt zehn Minuten und nur für genau diese eine Datei. Dafür reicht **Schreiben** am Ziel, einen weiteren Haken braucht es nicht. Der Assistent muss dafür Befehle auf deinem Rechner ausführen dürfen; claude.ai im Browser und die Handy-App können das nicht.

**Datei liegt im Internet:** Nennst du dem Assistenten einen Link auf die Datei, kann Digital Brain sie selbst dort abholen. Das klappt nur, wenn alles davon zutrifft:

- Der Haken **Darf Dateien von Adressen laden** ist gesetzt.
- Ein Admin hat **Zielseiten gespeicherter Links abrufen** eingeschaltet (siehe [Für Admins](14-fuer-admins.md#zielseiten-gespeicherter-links-abrufen)).
- Der Key hat am Ziel das Recht **Schreiben**.
- Die Adresse beginnt mit https und ist öffentlich erreichbar. Adressen aus deinem Heimnetz lädt die App nicht.

Der Haken ist bewusst aus: Ein Assistent, der beliebige Adressen aufrufen darf, könnte durch eine untergeschobene Anweisung in einem Dokument dazu gebracht werden, Inhalte in einer Adresse nach außen zu tragen. Setz ihn nur, wenn du ihn brauchst. Jeder Abruf steht mit der Adresse im Protokoll der App.

Grenzen: Über die Upload-Adresse so groß wie beim Hochladen in der App, über einen Link standardmäßig 50 MB. Den Dateityp erkennt die App am Dateinamen.

## Was die KI nicht darf

- **Nichts löschen.** Weder Notizen noch Links noch Dateien noch Topics noch Projekte.
- **Nichts verwalten.** Keine Projekte anlegen oder ändern, keine Topics umbenennen, keine Mitglieder, keine Rechte, keine Keys. Topics anlegen geht nur mit dem Haken **Darf Topics anlegen** (siehe oben).
- **Nicht in Repos schreiben**, außer du setzt den Haken **Darf in Repos schreiben (Commits)** (siehe oben). Ohne ihn kann sie Repos nur lesen.
- **Nichts überschreiben, ohne es zu merken.** Wurde eine Notiz inzwischen geändert, bricht der Assistent ab, statt deine Änderung zu überschreiben.
- **Nichts sehen, was du nicht siehst** und nichts außerhalb des Zugriffs, den du dem Key gegeben hast.
- **Nichts in archivierten Projekten ändern.** Ein [archiviertes Projekt](03-projekte-und-topics.md#archivieren) ist auch für Assistenten nur lesbar, selbst mit **Schreiben** am Key. Die Projektliste des Assistenten kennzeichnet es; versucht er trotzdem zu schreiben, bekommt er eine klare Absage.

Alles, was die KI ändert, bleibt nachvollziehbar: Notizen, Dateien und Grafiken behalten ihre alten Versionen. Links haben keine Versionen, ihre Änderungen stehen aber im Protokoll der App (in der Regel ein Jahr lang). Du kannst jede Änderung zurückholen (siehe [Notizen](05-notizen.md#versionen)).

> **Gut zu wissen:** Die Zwei-Faktor-Anmeldung gilt für Keys nicht. Der Key allein genügt. Geh deshalb sparsam mit **Schreiben** um und wähl möglichst kurze Laufzeiten.

## Rechte später ändern

Soll der Assistent mehr oder weniger dürfen, öffne **Einstellungen**, **API-Keys** und drück bei dem Key auf **Bearbeiten**. Dort änderst du Zugriffe, **Darf Topics anlegen**, **Darf in Repos schreiben (Commits)**, **Darf Dateien von Adressen laden**, Transfer-Recht, Laufzeit und Namen. Der Key bleibt derselbe, am Assistenten musst du nichts ändern. Die Änderung gilt ab dem nächsten Aufruf. Mehr dazu unter [Key bearbeiten](13-einstellungen-und-api-keys.md#key-bearbeiten).

## Key sperren

Verlierst du einen Key oder brauchst ihn nicht mehr, öffne **Einstellungen**, **API-Keys** und drück bei dem Key auf **Widerrufen**. Programme mit diesem Key haben sofort keinen Zugriff mehr. Danach kannst du ihn auch [löschen](13-einstellungen-und-api-keys.md#inaktive-keys-loeschen).

Der Key ist auch das **Passwort für Git** (siehe [Repos und Git](09-repos-und-git.md)). Soll ein Assistent nur ein einzelnes Repo per Git klonen oder pushen, etwa in einer Cloud-Sitzung, gib ihm statt des Keys besser ein [Zugriffstoken](09-repos-und-git.md#zugriffstokens): Es gilt nur für dieses Repo und nur für Git.

## Hinweis zu fremden Inhalten

Texte in Notizen oder Dateien können Anweisungen enthalten, die einen Assistenten verwirren sollen. Digital Brain kennzeichnet gespeicherte Inhalte gegenüber dem Assistenten als Daten. Sicherheitshalber gilt trotzdem: Lass Assistenten keine Dinge tun, die du nicht selbst angeordnet hast.

## Typische Stolpersteine

- **„Der Assistent findet nichts.“** Hat der Key Zugriff auf das Projekt oder Topic? Prüf das unter **Einstellungen**, **API-Keys**. Neue Inhalte braucht die Suche außerdem einen Moment zum Einlesen.
- **„Der Assistent darf nichts anlegen.“** Der Key hat nur **Lesen**, oder du selbst darfst dort nur lesen. Änderst du den Key, merken manche Assistenten das erst nach einem Neustart.
- **„Die Verbindung klappt nicht mehr.“** Der Key ist abgelaufen oder widerrufen. Leg einen neuen an oder gib ihm unter **Bearbeiten** eine neue Laufzeit.
- **„Für claude.ai fehlt die Connector-Adresse.“** Die trägt ein Admin unter **Verwaltung**, Reiter **Administration**, ein.
