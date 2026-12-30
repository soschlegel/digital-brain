# Repos und Git

Ein Repo (Repository) ist ein Ordner mit Quellcode oder Dokumenten, dessen Änderungen mit dem Programm Git festgehalten werden. Digital Brain kann Repos ablegen, anzeigen und durchsuchen. Das Thema ist vor allem für Leute gedacht, die mit Git schon arbeiten.

## Zwei Arten von Repos

| Art | Was es ist |
|---|---|
| **Eigenes Repo** | Ein Repo, das hier liegt. Du holst es mit Git auf deinen Rechner (klonen) und schickst Änderungen zurück (pushen). |
| **Spiegel** | Eine Kopie eines Repos von woanders, zum Beispiel von GitHub. Du kannst sie nur ansehen und durchsuchen, nicht ändern. |

## Ein Repo anlegen

1. Öffne ein Projekt oder Topic und dann den Reiter **Repos**.
2. Drück oben rechts auf **+ Repo** (gibt es hier und in den Topics noch kein Repo, ist das Formular schon offen). Den Knopf siehst du nur, wenn du dort bearbeiten darfst.
3. Wähl die **Art**: **Eigenes Repo (clone/push)** oder **Spiegel eines externen Repos (nur lesen)**.
4. Gib den **Namen** ein. Der **Kurzname** wird Teil der Git-Adresse. Lässt du ihn leer, bildet die App ihn aus dem Namen.
5. Bei einem Spiegel brauchst du zusätzlich die **Quell-URL** (nur `https://`). Ist die Quelle privat, trägst du ein **Zugriffstoken** ein. Es wird verschlüsselt gespeichert. Mit **Abholen** wählst du, wie oft die App nachschaut: nur von Hand, alle 15 Minuten, stündlich, alle 6 Stunden oder täglich. Voreingestellt ist stündlich. Die App holt dann von selbst ab, auch wenn niemand das Repo öffnet.
6. Drück auf **Repo anlegen**.

Bei einem Spiegel kannst du jederzeit auf **Jetzt abholen** drücken, um sofort den neuesten Stand zu holen.

## Ein ZIP importieren

Ohne Git geht es auch: Du lädst ein ZIP hoch, und die App macht daraus einen Commit. Das passt zum Beispiel für einen Export aus abapGit (im SAP-System „Export ZIP“) oder für ein von GitHub heruntergeladenes ZIP.

1. Öffne den Reiter **Repos** und klapp **ZIP importieren** auf. Den Punkt siehst du nur, wenn du dort bearbeiten darfst.
2. Wähl das **Ziel**:
   - **Neues Repo:** Die App legt ein eigenes Repo an. Den **Namen des Repos** schlägt sie aus dem Dateinamen vor.
   - **Neuer Stand in vorhandenem Repo:** Wähl eines deiner eigenen Repos. Spiegel gehen nicht.
3. Wähl die **ZIP-Datei**. Die **Commit-Nachricht** lautet „ZIP-Import“ und der Dateiname. Du kannst sie ändern.
4. Drück auf **ZIP importieren**. Danach öffnet sich das Repo.

Oben im Repo steht dann eine kurze Zusammenfassung, zum Beispiel „ZIP importiert: 240 Dateien in 18 Ordnern übernommen (bis 5 Ebenen tief) · abapGit: 18 Pakete, 96 Objekte“. So siehst du sofort, was im ZIP war. Fehlt dir ein Paket, war es nicht im ZIP: Prüf den Export im SAP-System, zum Beispiel ob dort alle Unterpakete enthalten sind.

Gut zu wissen:

- Der Import landet im **Standard-Branch**. Der neue Stand besteht **genau** aus dem Inhalt des ZIPs. Was im ZIP fehlt, fällt im neuen Stand weg und bleibt im **Verlauf** erhalten. Importierst du nach einer Änderung im SAP-System einen neuen Export, zeigt der Commit also genau, was sich geändert hat.
- Liegt alles im ZIP in einem gemeinsamen Ordner (wie bei ZIPs von GitHub), lässt die App diesen Ordner weg.
- Ist der Inhalt gleich wie im Repo, entsteht kein neuer Commit.
- Grenzen: höchstens 50 MB groß, 5 000 Dateien und entpackt 200 MB, je Datei 50 MB.
- Die App lehnt ZIPs mit verschlüsselten Dateien, Verknüpfungen (Symlinks), einem Ordner `.git` oder Pfaden ab, die aus dem ZIP herausführen. Die Meldung nennt die betroffene Datei.
- Als Autor steht dein Name im Commit, mit einer neutralen Adresse statt deiner E-Mail.

## Ein KI-Assistent schreibt ins Repo

Ein KI-Assistent kann Dateien auch direkt in ein eigenes Repo committen, statt sie dir als ZIP zu geben. Dafür braucht sein API-Key den Haken **Darf in Repos schreiben (Commits)** und das Recht **Schreiben** am Ort des Repos (siehe [In Repos schreiben lassen](12-ki-assistenten-verbinden.md#in-repos-schreiben-lassen)).

- Anders als beim ZIP-Import ändert so ein Commit nur die Dateien, die der Assistent nennt. Alles andere im Repo bleibt.
- Der Commit erscheint im **Verlauf** wie jeder andere. Als Autor steht dein Name, dahinter „über API-Key“ und der Name des Keys. Auf der Seite des Commits steht derselbe Hinweis.
- Hat jemand das Repo inzwischen geändert, schreibt der Assistent nichts und liest erst den neuen Stand.
- In Spiegel und archivierte Projekte schreibt er nie.

## Klonen: Die Clone-Adresse

In der Repo-Ansicht und in der Liste steht die **Clone-URL**. Das ist die Adresse für Git, zum Beispiel:

```
git clone https://brain.example.de/git/garten/pflanzplan.git
```

Beim Klonen fragt Git nach Zugangsdaten:

- **Benutzername:** Beliebig. Er wird nicht geprüft.
- **Passwort:** Dein **API-Key**. Das ist ein Schlüssel, den du dir selbst anlegst (siehe [Einstellungen und API-Keys](13-einstellungen-und-api-keys.md)).

Der Key braucht zum Klonen das Recht **Lesen**. Zum Pushen braucht er **Schreiben**, und du selbst brauchst im Projekt die Rolle **Bearbeiten**. Bei Spiegeln geht Pushen nie.

Statt des API-Keys geht auch ein **Zugriffstoken** nur für dieses eine Repo (nächster Abschnitt).

> **Tipp:** Dein normales Passwort bei GitHub oder Google funktioniert hier nicht. Nur der API-Key oder ein Zugriffstoken.

## Zugriffstokens

Ein Zugriffstoken ist ein Passwort für Git, das **nur für ein Repo** gilt und **nur für Git**. Das passt, wenn du ein Repo woanders nutzen lassen willst, zum Beispiel in der Cloud-Sitzung eines KI-Assistenten, ohne einen API-Key herzugeben. Ein API-Key öffnet je nach Freigabe mehrere Projekte und den Zugang für KI-Assistenten. Ein Zugriffstoken öffnet nur dieses Repo zum Klonen und, wenn du willst, zum Pushen.

**Anlegen:**

1. Öffne das Repo. Klick bei der **Clone-URL** auf **Zugriffstoken nur für dieses Repo**. Du landest in den **Einstellungen** im Abschnitt **Zugriffstokens**. Darfst du im Projekt nur lesen, heißt der Reiter **Zugriffstokens** und zeigt nur diesen Abschnitt.
2. Gib einen **Namen** ein, zum Beispiel „Cloud-Sitzung“.
3. Wähl das **Recht**: **Lesen** (klonen und holen) oder **Schreiben** (auch pushen). **Schreiben** gibt es nur, wenn du das Repo bearbeiten darfst, und nie bei einem Spiegel.
4. Wähl, wie lange es **gültig** ist: 1 Tag, 7 Tage, 30 Tage, 90 Tage oder 1 Jahr. Voreingestellt sind 30 Tage. Ein Token ohne Ablauf gibt es nicht.
5. Drück auf **Token anlegen**.

Das Token erscheint **nur dieses eine Mal**. Kopier es gleich. Darunter steht ein fertiger **Clone-Befehl**, in dem das Token schon steckt. Den nimmst du dort, wo Git nicht nach einem Passwort fragen kann, etwa in einer Cloud-Sitzung. Im Befehl steht das Token als `token:dbr_…@` direkt vor der Adresse des Brains.

So steht das Token allerdings in der Konfiguration des Klons. Auf deinem eigenen Rechner klonst du besser mit der normalen Adresse und gibst das Token bei der Abfrage als **Passwort** ein. Der Benutzername ist beliebig.

**Was ein Token darf:**

- Es darf nie mehr als du selbst. Verlierst du deine Rolle im Projekt, wirst du gesperrt oder wird das Projekt archiviert, wirkt das sofort auch für das Token. Im Archiv geht nur noch Klonen.
- Es gilt nur für dieses Repo. Bei jedem anderen Repo antwortet das Brain, als gäbe es das Repo nicht. Wird das Repo verschoben, gilt das Token am neuen Ort weiter, wenn du dort die nötige Rolle hast. Wird das Repo gelöscht, ist das Token weg.
- Für KI-Assistenten (MCP), die Suche, Dateien oder andere Teile der App taugt es nicht.
- Pushes mit dem Token hält das Brain in seinem internen Protokoll mit dem Namen des Tokens fest.

**Liste und Widerrufen:** Im Abschnitt **Zugriffstokens** siehst du deine Tokens mit Name, Recht, Ablauf, letzter Nutzung und Zustand (**aktiv**, **abgelaufen** oder **widerrufen**). Wer das Projekt bzw. Topic verwaltet, sieht alle Tokens des Repos samt Ersteller, aber nie das Token selbst. Mit **Widerrufen** und einer Rückfrage ist ein Token sofort ungültig. Der Eintrag bleibt dann in der Liste stehen. Abgelaufene und widerrufene Tokens verschwinden nach 30 Tagen von selbst aus der Liste. Je Person und Repo sind höchstens 20 Tokens gleichzeitig aktiv.

**Löschen:** Mit **Löschen** an einem Eintrag entfernst du ein Token sofort und endgültig aus der Liste, egal ob es aktiv, abgelaufen oder widerrufen ist. Ist es noch aktiv, sagt die Rückfrage dir, dass es damit sofort ungültig wird. Wer es benutzt, kommt nicht mehr an das Repo. Ein gelöschtes aktives Token zählt nicht mehr zu den 20. Mit **Alle beendeten löschen** räumst du auf einen Schlag alle abgelaufenen und widerrufenen Tokens dieses Repos weg, die du verwalten darfst. Der Knopf erscheint nur, wenn es solche gibt, und die Rückfrage nennt die Anzahl. Aktive Tokens bleiben dabei immer stehen.

Ein leeres Repo zeigt dir die Befehle, mit denen du ein vorhandenes Projekt hochlädst oder neu beginnst.

## Das Repo im Browser ansehen

Ein Repo hat die Ansichten **Dateien**, **Verlauf** und, wenn du bearbeiten darfst, **Einstellungen** (sonst **Zugriffstokens**, siehe oben). Bei ABAP-Code im abapGit-Format kommt **ABAP-Objekte** dazu.

- **Dateien:** Der Dateibaum. Dateien siehst du mit Hervorhebung des Codes. Eine README erscheint unter dem Baum. Bilder und Diagramme in der README werden angezeigt.
- **Verlauf:** Alle Commits, also gespeicherte Änderungen, mit Autor und Zeit. Ein Klick auf einen Commit zeigt, was sich geändert hat.
- **Stand:** Über das Auswahlfeld wechselst du zwischen Branches und Tags, also Zweigen und markierten Ständen.
- **Einstellungen:** Name, Beschreibung, Standard-Branch, bei Spiegeln Quelle, Token und Intervall, dazu die **Zugriffstokens**. Dort kannst du das Repo auch verschieben. Innerhalb des Projekts (anderes Topic oder direkt ans Projekt) bleibt die Clone-Adresse gleich. In ein anderes Projekt ändert sie sich, weil der Kurzname des Projekts darin steht: Die Rückfrage nennt die neue Adresse, und wer geklont hat, passt sie in seiner Kopie an. Der Kurzname des Repos muss im Zielprojekt frei sein. Auch Spiegel lassen sich verschieben; Quelle, Token und Intervall ziehen mit. Außerdem stehen dort der Stand des **Suchindex** mit **Neu indexieren** und **Index neu aufbauen** (siehe [Suche im Code](#suche-im-code)) sowie **Repo löschen**. Wartet der Suchindex noch oder ist er fehlgeschlagen, zeigt die Ansicht **Dateien** zusätzlich einen kleinen Hinweis.

> **Vorsicht:** **Repo löschen** entfernt das Repo mit allen Commits und lässt sich nicht rückgängig machen.

## ABAP-Objekte

abapGit legt ABAP-Code aus einem SAP-System in viele einzelne Dateien ab: Je Objekt gibt es mehrere Dateien mit langen Namen und dazu technische XML-Dateien. Erkennt die App so ein Repo (Datei `.abapgit.xml` oder Dateien nach dem Muster von abapGit), erscheint die Ansicht **ABAP-Objekte**.

- **Eckdaten des Repos:** Oben stehen **Startordner**, **Ordnerlogik** und **Hauptsprache** aus der Datei `.abapgit.xml`.
- **Paketbaum:** Die Pakete stehen als Baum wie im SAP-System. Ein Klick auf ein Paket klappt es auf oder zu. Je Paket siehst du die Beschreibung und die Zahl der Objekte, **direkt** im Paket und **gesamt** mit allen Unterpaketen. Pakete ohne eigene Objekte, aber mit Unterpaketen, erscheinen auch. Im Paket sind die Objekte nach Art geordnet, zum Beispiel Klasse, Interface, Programm, Funktionsgruppe, Tabelle, Datenelement, Domäne, CDS-View oder Nachrichtenklasse. Der Name steht in Großbuchstaben wie im SAP-System, daneben die Kurzbeschreibung.
- **Filtern:** Das Feld **Filtern** sucht in allen Ebenen nach Objekten und Paketen und klappt die Pakete mit Treffern auf. Leerst du das Feld, ist der Baum wieder wie vorher.
- **Objektseite:** Ein Klick auf ein Objekt zeigt alle seine Teile auf einer Seite, mit Hervorhebung des Codes. Bei einer Klasse zum Beispiel **Hauptteil**, **Lokale Definitionen**, **Lokale Implementierungen**, **Makros** und **Testklassen**, bei einer Funktionsgruppe die Funktionsbausteine und Includes. Oben steht der Weg durch die Pakete. **im Paket …** führt zurück in den Baum, genau zu diesem Paket.
- **Eckdaten:** Oben stehen Beschreibung und, soweit vorhanden, wichtige Angaben. Bei Tabellen und Strukturen sind das die Felder mit Typ, bei Datenelementen und Domänen Typ und Länge, bei Nachrichtenklassen die Nachrichten.
- **Basisinfo:** Bei CDS-Views zeigt die App, welche Datenquellen und Assoziationen die View nutzt.
- **Übersetzungen:** Hat ein Objekt übersetzte Texte (Dateien mit der Endung `.po`), stehen sie je Sprache eingeklappt in einer Tabelle mit Original und Übersetzung. Kann die App eine Datei nicht lesen, zeigt sie den Inhalt unverändert.
- Die XML-Dateien stehen eingeklappt am Ende. Jeder Abschnitt hat einen Link auf die Datei in der normalen Ansicht **Dateien**.
- Über **Stand** siehst du die Objekte auch für andere Branches, Tags oder Commits.

![Paketbaum eines abapGit-Repos](../../public/hilfe-bilder/abap-paketbaum.png)

### Wie die App die Paketnamen bildet

abapGit speichert Pakete als Ordner. Wie aus dem Ordner der Paketname wird, legt die **Ordnerlogik** fest:

| Ordnerlogik | So heißt ein Unterpaket |
|---|---|
| **FULL** | Der Ordnername ist der ganze Paketname. Die App zeigt ihn genau. |
| **PREFIX** | Name des übergeordneten Pakets, ein Unterstrich und der Ordnername. |
| **MIXED** | Name des obersten Pakets, ein Unterstrich und der Ordnername. |

Der Name des obersten Pakets steht nicht im Repo. Er entsteht erst, wenn jemand das Repo im SAP-System mit einem Paket verknüpft. Die App zeigt es deshalb als **(Wurzelpaket)**. Bei PREFIX und MIXED steht **…** für seinen Namen, zum Beispiel **…_KERN_MODELL**. Fehlt die Datei `.abapgit.xml`, zeigt die App die Ordnernamen.

Seltene Objektarten zeigt die App mit ihrem Kürzel (zum Beispiel `SICF`) und ihren Dateien, ohne besondere Aufbereitung.

KI-Assistenten können die ABAP-Objekte ebenfalls lesen: den Paketbaum, Objektlisten und ganze Objekte auf einmal. Siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md).

## Push-Ziel

Ein eigenes Repo kann seinen Stand an **ein** anderes Git-Repo weitergeben, zum Beispiel auf GitHub, GitLab, Codeberg oder einem eigenen Git-Server. Das Brain bleibt dabei führend: Nach jedem Schreiben ins Repo (Push, Commit eines KI-Assistenten, ZIP-Import) überträgt es nach etwa 20 Sekunden den **Standard-Branch** dorthin. Andere Branches und Tags bleiben im Brain, und was am Ziel sonst noch liegt, bleibt unberührt.

**Einrichten** (nur Verwalter des Projekts bzw. Topics, in privaten Projekten nur der Eigentümer):

1. Leg am Ziel ein Repo an, am besten leer.
2. Erzeug dort ein Zugriffstoken mit Schreibrecht. Bei GitHub ein fein abgestuftes Token nur für dieses Repo mit **Contents: Read and write**. Gibst du ihm zusätzlich **Pull requests: Read and write**, legt das Brain bei einer Abweichung den Pull Request selbst an.
3. Öffne das Repo, dann **Einstellungen**, Abschnitt **Push-Ziel**. Trag die **Adresse des Ziel-Repos** (nur `https://`) und das **Zugriffstoken** ein. Den **Benutzernamen** brauchst du nur bei Servern, die ihn verlangen (GitLab: beliebig, zum Beispiel `oauth2`; Gitea und Codeberg: dein Benutzername).
4. Drück auf **Push-Ziel einrichten**. Die erste Übertragung startet sofort.

Das Token wird verschlüsselt gespeichert und nie wieder angezeigt. Lässt du das Feld beim Ändern leer, bleibt das bisherige. Adressen im eigenen Netz nimmt die App nicht an.

Auf der Seite des Repos siehst du dann dezent, wann zuletzt übertragen wurde und welcher Commit. Mit **Jetzt übertragen** stößt du die Übertragung sofort an (dafür reicht Schreibrecht).

### Wenn das Ziel abweicht

Hat jemand direkt am Ziel etwas geändert, überschreibt das Brain nichts. Es zeigt **Ziel weicht ab** und legt seinen Stand am Ziel in den Branch `brain/main` (bei einem anderen Standard-Branch entsprechend). Bei GitHub legt es dazu einen Pull Request an, der `brain/main` in `main` zusammenführt. Fehlt dem Token das Recht dafür, erscheint der Link **Pull Request anlegen**. Bei GitLab führt der Link zu einem vorbereiteten Merge Request, bei anderen Servern zum Ziel-Repo.

Gibt es am Ziel schon einen Branch `brain/main` mit fremden Änderungen, lässt das Brain ihn stehen und sagt es dir. Benenn ihn dort um oder lösch ihn.

Drei Wege führen zurück:

- **Am Ziel zusammenführen:** Pull Request bzw. Merge Request annehmen. Danach holst du den Stand ins Brain (nächster Punkt).
- **Stand vom Ziel holen:** Ist das Ziel nur weiter als das Brain, zieht die App den Standard-Branch einfach nach. Sind beide auseinandergelaufen, legt sie den Stand des Ziels als eigenen Branch `ziel/main` ins Brain. Den führst du mit Git zusammen und pushst zurück:

  ```
  git fetch origin
  git merge origin/ziel/main
  git push origin main
  ```

  Danach überträgt das Brain wieder direkt. Zusammengeführt wird nie automatisch.
- **Brain-Stand erzwingen** (nur Verwalter, mit Rückfrage): überschreibt den Branch am Ziel mit dem Stand des Brains. Änderungen, die nur am Ziel lagen, verschwinden dort aus dem Branch. Hat sich das Ziel seit der letzten Prüfung noch einmal geändert, bricht die App ab und prüft neu.

> **Gut zu wissen:** Archivierte Projekte übertragen nichts. Fehlt das Netz, versucht die App es nach 1, 5 und 30 Minuten noch einmal. Lehnt das Ziel ab (zum Beispiel Datei über 100 MB bei GitHub, geschützter Branch oder fehlendes Recht), steht der Grund beim Repo.

## Suche im Code

Der Code im Standard-Branch eines Repos ist durchsuchbar. Du findest Treffer über die Seite **Suche** mit der Art **Repos**. Ein Treffer führt dich zur Datei und zur Zeile. Siehe [Suchen](07-suchen.md).

Andere Branches als den Standard-Branch durchsucht die App nicht. Ansehen kannst du sie trotzdem über das Auswahlfeld.

Nach jeder Änderung am Repo bringt die App die Suche von selbst auf den neuen Stand. Sie liest dabei nur die geänderten Dateien ein. Von Hand geht es in den **Einstellungen** des Repos bei **Suchindex**, wenn du bearbeiten darfst:

- **Neu indexieren** macht dasselbe noch einmal: Es liest nur ein, was sich geändert hat.
- **Index neu aufbauen** liest alle Dateien des Standard-Branches ganz neu ein, auch unveränderte. Nimm das, wenn die Suche Dateien nicht findet oder falschen Text zeigt. Bei einem großen Repo dauert es so lange wie beim ersten Mal. Bis eine Datei neu eingelesen ist, findet die Suche sie mit dem alten Stand. Drückst du währenddessen noch einmal, fängt die App von vorn an.

## Ein vorhandenes Projekt hochladen

Hast du ein Git-Projekt schon auf deinem Rechner, schickst du es so in ein neues, leeres Repo:

```
git remote add brain https://brain.example.de/git/garten/pflanzplan.git
git push brain main
```

`brain` ist nur ein Name für die Gegenstelle, du kannst ihn frei wählen. Statt `main` nimmst du den Namen deines Branches. Die genaue Adresse steht auf der Seite des Repos bei **Clone-URL**.

## Typische Stolpersteine

- **„Git fragt immer wieder nach dem Passwort.“** Die Anmeldehilfe deines Systems kann den Key speichern (unter Windows der Git Credential Manager, auf dem Mac der Schlüsselbund). Gib beim ersten Mal den API-Key als Passwort ein.
- **„Authentication failed“ beim Klonen.** Der Key ist abgelaufen, widerrufen oder hat keinen Zugriff auf dieses Projekt oder Topic. Prüf ihn unter **Einstellungen**, **API-Keys**. Bei einem Zugriffstoken: Es ist abgelaufen oder widerrufen; leg im Abschnitt **Zugriffstokens** ein neues an.
- **„Repository not found“ mit einem Zugriffstoken.** Das Token gehört zu einem anderen Repo, oder du hast am Ort des Repos keine Rolle mehr.
- **„Push abgelehnt“, obwohl Klonen geht.** Der Key hat nur **Lesen**, oder du hast im Projekt nur die Rolle **Lesen**. Bei einem Spiegel geht Pushen nie.
- **„Der Spiegel ist veraltet.“** Drück auf **Jetzt abholen**. Zeigt das Repo einen Fehler beim Abholen, ist oft das Zugriffstoken abgelaufen. Trag unter **Einstellungen** ein neues ein.
- **„Nach dem Umbenennen des Projekts klappt Git nicht mehr.“** Die Clone-Adresse enthält den Kurznamen des Projekts. Hat er sich geändert, passe die Adresse in deinem Klon an, zum Beispiel mit `git remote set-url origin https://brain.example.de/git/haus-garten/pflanzplan.git`.
