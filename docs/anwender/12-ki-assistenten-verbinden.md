# KI-Assistenten verbinden

Du kannst einen KI-Assistenten wie Claude mit Digital Brain verbinden. Er kann dann in deinen Notizen und Dateien nachschlagen und dir Fragen dazu beantworten. Wenn du es erlaubst, legt er auch Notizen für dich an. Die Verbindung läuft über einen Schlüssel, den du selbst anlegst und jederzeit wieder sperren kannst.

## Wie das zusammenhängt

Digital Brain enthält selbst keine KI. Es sucht und liefert dem Assistenten die passenden Stellen. Das Formulieren der Antwort übernimmt der Assistent. Technisch läuft das über einen Standard namens MCP (Model Context Protocol). Du musst ihn nicht kennen. Wichtig ist nur: Der Assistent bekommt einen **API-Key** und darf damit genau das, was du diesem Key erlaubst.

## API-Key anlegen

1. Öffne **Einstellungen** und dann den Reiter **API-Keys**.
2. Such den Abschnitt **Neuer Key**.
3. Gib einen **Namen** ein, an dem du den Key erkennst, zum Beispiel „Laptop – Claude“.
4. Wähl bei **Gültig**, wie lange der Key funktionieren soll: 30 Tage, 90 Tage, 1 Jahr oder **Unbegrenzt**. Kürzer ist sicherer.
5. Unter **Zugriff** legst du fest, was der Assistent sehen darf. Zu jedem Projekt und jedem Topic wählst du **Lesen**, **Schreiben** oder **—** (kein Zugriff). Ein Recht für ein Projekt gilt für alle seine Topics. Ohne Auswahl hat der Key keinen Zugriff.
6. Bei **Transfer (persönliche Ablage)** wählst du, ob der Assistent etwas in deinen Transfer legen oder dort lesen darf. Voreingestellt ist **Aus**.
7. Drück auf **Key anlegen**.

Der Key erscheint nur dieses eine Mal auf der Seite. Kopier ihn sofort (**Kopieren**) und bewahr ihn sicher auf wie ein Passwort. Er beginnt mit `dbk_`. Gib ihn nie weiter und schick ihn nicht per E-Mail.

> **Wichtig:** Ein Key darf nie mehr als du selbst. Hast du an einem Projekt nur Leserechte, nützt auch ein Schreib-Key dort nichts.

## Verbinden

Unter dem Formular steht der Abschnitt **Mit KI-Assistenten verbinden**. Er zeigt die **MCP-Adresse** deiner Installation und passende Anleitungen zum Kopieren:

- **Claude Code** (Terminal, VS Code): Ein Befehl, den du einmal im Terminal ausführst. Direkt nach dem Anlegen steht er schon mit deinem neuen Key da.
- **Projektdatei .mcp.json:** Für ein einzelnes Projekt in Claude Code.
- **Claude Desktop (über mcp-remote):** Ein Eintrag in der Konfigurationsdatei von Claude Desktop.
- **claude.ai, Claude Desktop und Handy (Connector):** Ein „Custom Connector“, den du einmal auf claude.ai einrichtest. Die Adresse dafür steht im Abschnitt, wenn ein Admin sie hinterlegt hat. Fehlt sie, bitte einen Admin darum (siehe [Für Admins](14-fuer-admins.md)).

## Was die KI darf

Mit einem Key, der nur **Lesen** darf:

- In allem suchen, was der Key sehen darf.
- Projekte, Topics, Notizen, Links, Dateien und Grafiken auflisten und lesen. Auch frühere Versionen von Notizen und Grafiken.
- In Repos Dateibaum, Dateien, Verlauf und Änderungen ansehen.

Mit einem Key, der **Schreiben** darf, zusätzlich:

- Notizen, Links, Dateien und Grafiken anlegen und ändern.

Mit dem Transfer-Recht **Ablegen** kann sie außerdem Text an deine Geräte schicken. Mit **Lesen und ablegen** kann sie auch lesen, was in deinem Transfer liegt.

## Was die KI nicht darf

- **Nichts löschen.** Weder Notizen noch Links noch Dateien noch Projekte.
- **Nichts verwalten.** Keine Projekte oder Topics anlegen oder ändern, keine Mitglieder, keine Rechte, keine Keys.
- **Nicht in Repos schreiben.** Repos kann sie nur lesen.
- **Nichts überschreiben, ohne es zu merken.** Wurde eine Notiz inzwischen geändert, bricht der Assistent ab, statt deine Änderung zu überschreiben.
- **Nichts sehen, was du nicht siehst** und nichts außerhalb des Zugriffs, den du dem Key gegeben hast.

Alles, was die KI ändert, bleibt nachvollziehbar: Notizen, Dateien und Grafiken behalten ihre alten Versionen. Links haben keine Versionen, ihre Änderungen stehen aber im Protokoll der App. Du kannst jede Änderung zurückholen (siehe [Notizen](05-notizen.md#versionen)).

> **Gut zu wissen:** Die Zwei-Faktor-Anmeldung gilt für Keys nicht. Der Key allein genügt. Geh deshalb sparsam mit **Schreiben** um und wähl möglichst kurze Laufzeiten.

## Rechte später ändern

Soll der Assistent mehr oder weniger dürfen, öffne **Einstellungen**, **API-Keys** und drück bei dem Key auf **Bearbeiten**. Dort änderst du Zugriffe, Transfer-Recht, Laufzeit und Namen. Der Key bleibt derselbe, am Assistenten musst du nichts ändern. Die Änderung gilt ab dem nächsten Aufruf. Mehr dazu unter [Key bearbeiten](13-einstellungen-und-api-keys.md#key-bearbeiten).

## Key sperren

Verlierst du einen Key oder brauchst ihn nicht mehr, öffne **Einstellungen**, **API-Keys** und drück bei dem Key auf **Widerrufen**. Programme mit diesem Key haben sofort keinen Zugriff mehr.

Der Key ist auch das **Passwort für Git** (siehe [Repos und Git](09-repos-und-git.md)).

## Hinweis zu fremden Inhalten

Texte in Notizen oder Dateien können Anweisungen enthalten, die einen Assistenten verwirren sollen. Digital Brain kennzeichnet gespeicherte Inhalte gegenüber dem Assistenten als Daten. Sicherheitshalber gilt trotzdem: Lass Assistenten keine Dinge tun, die du nicht selbst angeordnet hast.
