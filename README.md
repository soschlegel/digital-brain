# Digital Brain

Digital Brain ist eine selbst gehostete Wissensablage mit semantischer Suche.
Menschen arbeiten damit über eine Weboberfläche, KI-Assistenten wie Claude
über das Model Context Protocol (MCP). Gedacht ist sie für Einzelpersonen und
kleine Gruppen, die Notizen, Dateien, Grafiken und Quellcode an einem Ort
behalten und von beiden Seiten durchsuchen wollen. Der Betrieb erfolgt als
Docker-Stack, zum Beispiel über Portainer.

![Die Übersicht: Seitenleiste mit Projektbaum, Kacheln, zuletzt Geändertes, Schnellnotiz](public/hilfe-bilder/uebersicht.png)

| Notiz-Editor mit Vorschau, Diagramm und Verweisen | Aufgaben aus Notizen, nach Fälligkeit |
|---|---|
| ![Notiz-Editor](public/hilfe-bilder/notiz-editor.png) | ![Reiter Aufgaben](public/hilfe-bilder/aufgaben.png) |
| **Suche nach Bedeutung und Wortlaut** | **PDF-Betrachter, auch am Handy** |
| ![Suche](public/hilfe-bilder/suche.png) | ![PDF am Handy](public/hilfe-bilder/mobil-pdf.png) |

Alle Bilder zeigen erfundene Beispieldaten. Weitere stehen in der
[Anwender-Hilfe](docs/anwender/01-erste-schritte.md).

## Inhalt

- [Was es kann](#was-es-kann)
- [Architektur in Kürze](#architektur-in-kürze)
- [Schnellstart mit Portainer](#schnellstart-mit-portainer)
- [MCP einrichten](#mcp-einrichten-ki-assistenten)
- [Git benutzen](#git-benutzen)
- [Lokal entwickeln](#lokal-entwickeln)
- [Dokumentation](#dokumentation)
- [Sicherheit](#sicherheit) · [Lizenz](#lizenz)

## Was es kann

**Seitenleiste mit Projektbaum.** Links stehen „Suchen oder springen …“,
die Hauptpunkte mit dem Zähler fälliger Aufgaben, alle sichtbaren
Projekte mit ihren Topics und unten das Konto-Menü. Welche Hauptpunkte
erscheinen und ob Projekte alphabetisch oder zuletzt benutzt zuerst stehen,
bestimmt jede Person selbst. Jedes Projekt hat eine Farbe aus einer festen
Palette und auf Wunsch ein Symbol; ein Punkt zeigt, wo seit dem letzten
Besuch jemand anderes etwas geändert hat. Projekte lassen sich anheften, die
Leiste lässt sich zu einer Symbolleiste einklappen. Hell, dunkel oder wie
das System — je Person, ohne Flackern beim Laden. Am Handy öffnet ein Knopf
den Projektbaum als Schublade, unten bleibt die Leiste mit bis zu drei
Hauptpunkten (anfangs Übersicht, Aufgaben, Notizen), „Neu“ für die
Schnelleingabe und „Mehr“.

**Schnellwechsler.** Strg+K (⌘K) bzw. die Lupe am Handy springt per
Tastatur zu Projekten, Topics, Seiten der App (auch Einstellungen) und zu
Notizen, Dateien, Links, Grafiken und Repos nach Titel sowie zu Stichworten —
nur, was man lesen darf; die letzte Zeile („In allen Inhalten suchen“) führt
zur Suche.

**Ähnliches.** Notizen, Dateien, Links und Grafiken zeigen unten bis zu
drei sehr ähnliche Einträge, und nach dem Sichern in der Schnelleingabe
meldet sich „Ähnlich: …“ — gegen Doppeltes, ohne Verlinken. Grundlage sind
die schon gespeicherten Vektoren der Suche (kein Modellaufruf), nur
Lesbares; auch per MCP (`similar_items`). Wer es nicht braucht, schaltet es
unter Darstellung für sich ab.

**Einstellungen an einem Ort.** Eine gruppierte Leiste mit Suchfeld
(Persönlich, Verbindungen, für Admins die Instanz) führt zu Profil,
Darstellung, Navigation, Erinnerungen, Sicherheit, API-Keys, Posteingang,
Kalender, App und der Verwaltung; am Handy erst die Liste, dann die Seite.

**Notizen in drei Spalten.** Eine eigene Ansicht zeigt alle lesbaren
Notizen: links Projekte und Topics mit der Zahl der Notizen, in der Mitte
die Notizen eines Orts mit Auszug, offenen Aufgaben und Anhängen (nach
Änderung oder Titel sortiert), rechts die Notiz. Der Zustand steht in der
Adresse (Zurück, Neuladen, Link weitergeben), die Seite geht auch ohne
JavaScript; am Handy kommt eine Ebene nach der anderen.

![Notizen in drei Spalten: Projekte und Topics, Notizen im Topic, die Notiz](public/hilfe-bilder/notizen-spalten.png)

**Übersicht und Schnellnotiz.** Die Startseite zeigt Kacheln für fällige
Aufgaben und den Transfer, was heute ansteht, zuletzt geänderte Notizen, Links,
Dateien, Grafiken und Pushes aus allem, was man lesen darf (mit
Projektfarbe und relativer Zeit), eine Schnelleingabe mit Zielauswahl, die
wahlweise eine Notiz oder eine Aufgabe anlegt, und die offenen Aufgaben.
Wem das zu viel ist, stellt für sich die **ruhige Startansicht** ein: nur
das Eingabefeld, höchstens drei Dinge für heute und ein zufälliges
Fundstück aus den eigenen älteren Notizen und Links — ohne Zahlen, auch
nicht in der Navigation; die ganze Übersicht bleibt einen Klick entfernt.

**Schnelleingang.** Wer einen festen Eingang je Person einstellt (etwa ein
Topic „Braindump“), sichert einen Gedanken in zwei Tipps: „Neu“, tippen,
„Sichern“ — ohne Titel und Ortsabfrage, mit optionalem „Wofür?“ und
„Rückgängig“. Vom Handy Geteiltes landet ohne Zwischenseite dort (mit
„Woanders ablegen“). **Diktieren** schreibt beim Sprechen live ins
Textfeld (Spracherkennung des Browsers, etwa Chrome); danach korrigieren
und sichern — auch ohne festen Eingang, eine Aufnahme speichert die App
nicht.
Was im Eingang liegt, ist **neu**, bis es jemand als gesichtet markiert oder
an einen anderen Ort einsortiert: Die Listen zeigen dort ein dezentes „neu“
und „Neu (n) | Alle“ (auch in der dreispaltigen Notizen-Ansicht), im Auswahlmodus geht „Als gesichtet markieren“ für
mehrere auf einmal. Ein KI-Assistent sieht per MCP nur das Neue
(`list_inbox`, `mark_inbox_reviewed`, Merkmal `inbox` in `list_notes` & Co.)
statt jedes Mal alles zu lesen.

**Projekte und Topics.** Inhalte liegen in Projekten, die in Topics
untergliedert werden können (eine Ebene). Links neben dem Inhalt eines
Projekts oder Topics steht eine Abschnittsleiste: Inhalt (Übersicht,
Notizen, Aufgaben, Links, Dateien, Grafiken, Repos) und Einstellungen
(Profil mit Farbe, Symbol und Privat, Mitglieder, KI-Auswertung, Export und
Sicherung) — jeweils nur, was die Person sehen oder ändern darf. Am Projekt
sagt jeder Reiter dazu, was in den Topics liegt. Notizen, Links, Dateien, Grafiken
und Repos lassen sich verschieben — auch in ein anderes Projekt, wenn man an
beiden Orten bearbeiten darf. Versionen, Aufgaben und Suchindex ziehen mit,
Verweise bleiben gültig; vorher sagt eine Rückfrage, wer den Inhalt danach
sieht. In den Listen von Notizen, Links, Dateien und Grafiken lassen sich
mit **Auswählen** mehrere Einträge auf einmal verschieben (auch am Handy):
erst eine Vorschau, was geht, was nicht und warum, dann ein Druck; in
Notizen eingefügte Bilder, die nur diese Notiz nutzt, ziehen mit. Lange
Listen erscheinen seitenweise, immer mit der Gesamtzahl.

**Stichworte.** Notizen, Links und Dateien tragen Stichworte als
anklickbare Etiketten („+ Stichwort“ mit Vorschlägen; am Handy ohne
ungefragte Tastatur). `#wort` in einer Notiz oder Link-Beschreibung und
eine Zeile „Stichworte: a, b“ werden beim Speichern erkannt, der Text
bleibt; Verwalter holen das für den Bestand je Projekt nach. Ein Klick auf
ein Stichwort zeigt alles damit über alle Projekte und Topics — gezählt und
gezeigt wird nur, was man lesen darf, auch Namen aus fremden Projekten
tauchen nirgends auf. Filter in Suche und MCP (`list_tags`, `list_tagged`,
`tags` in Listen, Suche und beim Anlegen/Ändern); Stichworte ändern ist
keine neue Version.

**Später wieder zeigen.** Eine Notiz, einen Link oder eine Datei für sich
selbst weglegen: „in 3 Monaten“, „ab Februar“, „nächsten Sommer“ oder eine
Schnellwahl. An dem Tag steht der Eintrag auf der Übersicht unter „Wieder
da“, bis man „Gesehen“ oder „Später“ wählt — auf Wunsch einmal als
Mitteilung. Persönlich (andere sehen es nicht), Leserecht genügt, keine
Aufgabe und nie überfällig; in den Listen zeigt ein kleines Etikett den Tag.
Per MCP: `list_resurfacing`, `set_resurface`.

**Rechte und Mitglieder.** Rechte lassen sich pro Projekt und pro Topic
vergeben (lesen, bearbeiten, verwalten). Mitglieder werden per E-Mail-Adresse
hinzugefügt. Eine Projekt-Rolle gilt für alle Topics, auch für später
angelegte; abweichende Topic-Rollen gehen nach oben und nach unten. Wer nur
Rechte an einem Topic hat, sieht vom Projekt nur dieses Topic.

**Private Projekte.** Der Eigentümer kann ein Projekt privat schalten. Dann
sehen selbst Admins nur, dass es das Projekt gibt (Name, Eigentümer,
Anlagedatum) — keine Inhalte, Topics oder Mitglieder, auch nicht in Suche,
Export oder über MCP. Löschen können sie es nach Eintippen des Namens. Der
Schutz gilt in der Anwendung; es ist keine Verschlüsselung gegenüber dem
Betreiber des Servers.

**Ausblenden und Archivieren.** Jede Person kann Projekte für sich
ausblenden (weg aus Seitenleiste, Listen, „Heute“ und Erinnerungen, weiter
über Suche und Adresse erreichbar; danach kurz „Rückgängig“). Verwalter archivieren abgeschlossene
Projekte: Dann sind sie für alle — Web, API-Keys, MCP, Git — nur noch
lesbar, und Hintergrundarbeit (Erinnerungen, Spiegel, Sicherung,
KI-Kurzfassungen) ruht; Wiederherstellen geht jederzeit. Ebenso lassen sich
einzelne Topics (durch ihre Verwalter) sowie einzelne Notizen und Links
(durch alle mit Schreibrecht, auch mehrere auf einmal) archivieren:
Archiviertes verschwindet aus Listen, Aufgaben und Erinnerungen, bleibt
lesbar und steht in der Suche weiter unten.

**Ortswahl.** Projekt und Topic wählt man überall (Verschieben,
Schnellnotiz, Teilen-Ziel, Übernahme, Suchfilter) mit derselben Auswahl:
Suchfeld über Projekte und Topics, „Zuletzt benutzt“, aufklappbarer Baum,
Tastaturbedienung, am Handy als Vollbild mit Ebenen; ohne JavaScript bleibt
das native Auswahlfeld.

**Verwaltung für Admins.** *Administration* (Zwei-Faktor-Pflicht,
Betreiberangaben, Adresse des KI-Connectors, Google Kalender und weitere
Funktionen der Instanz; in Gruppen mit Sprungleiste, Ein/Aus überall als
Schalter, der sofort speichert),
*Benutzerverwaltung* (einladen, sperren, MFA zurücksetzen, Einladungen ohne
Spuren löschen; Liste mit Suche und Statusfilter, Gesperrte eingeklappt), *KI-Endpunkte* und *Private Projekte* (nur Name und
Eigentümer, löschen). Je Person zeigt
eine Detailseite alle Projekte und Topics mit der wirksamen Rolle
(„geerbt“ oder eigene) und vergibt dort Rechte; Topic-Abweichungen lassen
sich mit einem Klick entfernen.

**Notizen mit Editor.** Markdown mit Syntaxhervorhebung, Werkzeugleiste,
Tastenkürzeln und den Ansichten Text, Geteilt und Vorschau, auf Wunsch im
Vollbild über das ganze Fenster. Der Editor speichert automatisch und zeigt den Status an;
am Handy stehen Ansicht, Status und „Fertig“ in einer Zeile, die beim Scrollen oben bleibt. Frühere Versionen lassen sich
ansehen und wiederherstellen. Bei Konflikten wird nichts überschrieben.
Bilder und Dateien lassen sich einfügen (Anhänge); über „Verweis einfügen“
lassen sich vorhandene Notizen, Dateien, Links und Grafiken verlinken — die
Verweise überleben Umbenennen und Verschieben, und jedes Ziel zeigt unter
„Verwendet in“, welche Notizen und Aufgaben darauf verweisen.
Mermaid-Blöcke werden als Diagramm dargestellt, Codeblöcke hervorgehoben.
Bilder öffnen per Klick bildschirmfüllend.

**Aufgaben aus Notizen.** Jede Zeile `- [ ] …` in einer Notiz ist eine
Aufgabe — die Notiz bleibt das Original. Der Reiter „Aufgaben“ je Projekt und
Topic sammelt sie nach Fälligkeit (überfällig, heute, nächste 7 Tage, später),
mit Filtern nach Status und „Meine“ (`@Name` in der Zeile — der Editor schlägt beim Tippen von
`@` die Personen des Ortes vor) und Schnelleingabe; die Übersicht
zeigt die nächsten offenen. Die Seite „Aufgaben“ sammelt alle lesbaren
Aufgaben über Projekte und Topics hinweg — mit Filtern nach Projekt, Topic,
Status, „Meine“ und Fälligkeit (in der Adresse, also teilbar), gruppiert
nach Fälligkeit oder Projekt, seitenweise, und „+ Aufgabe“ mit freier
Ortswahl. Abhaken in der Liste oder in der gelesenen Notiz ändert genau
diese Zeile, in Listen mit „Rückgängig“ direkt danach; am Handy sind die
Kästchen groß, ein Tipp auf den Text hakt ebenfalls ab. Listen zeigen das
Datum statt des Zeitworts („@morgen“ veraltet nicht). In der Notiz stehen Erledigte eingeklappt
unter „Erledigt (n)“ unter ihrer Liste; darüber hängt „+ Eintrag“ neue Punkte
direkt an genau diese Liste an — mehrere hintereinander wie auf einem Einkaufszettel. In archivierten Projekten und mit
reinem Leserecht ist es sichtbar gesperrt. Fällig wird eine Aufgabe durch ein
markiertes Datum (`@Freitag`, `@12.3. um 15 Uhr`). Ein Datum ohne `@` bleibt Text; die App
bietet es als Vorschlag an — am Eingabefeld, an der Aufgabe und gesammelt unter
„Vorschläge“ —, zum Übernehmen oder Ablehnen. Packlisten und Sammlungen lassen sich
**als Checkliste führen**: Ihre Kästchen bleiben in der Notiz abhakbar, stehen aber
nicht unter den Aufgaben, in „Heute“ und in Erinnerungen — die Seite „Aufgaben“
weist auf Notizen mit vielen Kästchen ohne Datum hin. Jede Aufgabe hat eine
**eigene Ansicht mit Anmerkung**: erst eine kurze Idee, später ausführlicher
Text mit Verweisen auf Notizen, Dateien, Links und Projekte. Die Anmerkung liegt
neben der Notiz, ist durchsuchbar und bleibt erhalten, auch wenn die Zeile in der
Notiz verschwindet. Wird aus einer Idee mehr, lässt sich die Aufgabe dort mit
**Projekten und Topics verknüpfen**; diese zeigen sie unter „Verknüpfte
Aufgaben“. Ziele, die jemand nicht lesen darf, erscheinen nur als „nicht
freigegeben“.

**Erinnerungen.** Fällige Aufgaben melden sich als Push-Mitteilung auf dem
Handy (installierte App) oder am PC — je Gerät selbst eingeschaltet, mit
Vorlauf bei Uhrzeiten, morgens einer Zusammenfassung statt vieler
Einzelmitteilungen, Ruhezeiten und stummen Orten. Den Inhalt der Mitteilung
kann jede Person ausblenden; der Push-Dienst des Browsers sieht ihn nie
(Ende-zu-Ende verschlüsselt). Auf der Übersicht steht „Heute“ (fällig,
überfällig, als Nächstes), die Navigation zeigt Überfälliges als Zahl.
Keine E-Mail, keine zusätzliche Einrichtung.

**Termine in den Kalender.** Zeitangaben wie „Morgen Besuch Eltern“ oder
„Freitag 18 Uhr Kino“ erkennt die App nach festen Regeln (ohne Sprachmodell,
relativ zum Zeitpunkt, an dem die Zeile geschrieben wurde) und schlägt einen
Termin vor. Nach Bestätigung im Dialog geht er per vorausgefülltem
Google-Kalender-Link oder als .ics-Datei in jeden Kalender — oder, wenn ein
Admin es einschaltet, direkt in einen Google-Zielkalender, den jede Person je
Topic wählt.

**Links sammeln.** Adressen von Webseiten je Projekt oder Topic, neben den
Notizen: einfügen genügt, Titel und Beschreibung sind optional, Filter,
Bearbeiten, Verschieben, Löschen; doppelte Adressen am selben Ort werden
erkannt. Die Schnellnotiz und das Teilen-Ziel am Handy speichern eine
geteilte bzw. eingefügte Adresse gleich als Link (der Begleittext der
teilenden App wird die Beschreibung), mit **sprechendem Titel**: Seitentitel,
sonst der mitgeteilte Titel oder Text, sonst die Adresse mit Thema
(„reddit.com · r/Kochen · Sauerteig anfängerfragen“) — nichtssagende Titel
wie „Reddit“ oder „TikTok - Make Your Day“ werden übersprungen, eigene
Titel nie überschrieben. Durchsuchbar sind Titel, Beschreibung und
Adresse — und, wenn ein Admin es einschaltet, auch der **Text der
Zielseite**: Der Server ruft jede gespeicherte Seite einmal ab (nur
öffentliche Adressen, mit Schutz gegen Zugriffe ins interne Netz, ohne
Cookies und ohne JavaScript), verbessert einen automatisch vergebenen Titel und zeigt
Stand und Text auf der Link-Seite. Standardmäßig ist das aus; der Browser
lädt nie etwas von den Zielseiten (kein Vorschaubild). Bei **YouTube-Videos**
holt „Transkript von YouTube holen“ die vorhandenen Untertitel (auch
automatisch erzeugte, Sprache wählbar) als durchsuchbaren Text mit
Zeitmarken, die das Video bei YouTube an der Stelle öffnen — ohne das Video
zu laden und ohne API-Schlüssel.

**Dateien.** Hochladen per Auswahl oder Drag & Drop, Ordner, Umbenennen,
Verschieben, Ersetzen (mit Versionen), Herunterladen und Vorschau. PDFs zeigt ein
eingebauter Betrachter (pdf.js, ohne CDN) — auch am Handy und in der installierten
App, mit Blättern, Zoom, Vollbild und auswählbarem Text. HTML-Dateien (bis 5 MB)
lassen sich auf Knopfdruck ausführen und bedienen, abgeschottet: ohne Zugriff auf
die App und ohne Internet.

**Audio und Video mit Transkript.** Ein Player spielt Aufnahmen auf der
Seite der Datei ab (mit Spulen). Auf Knopfdruck oder automatisch je
Projekt/Topic entsteht ein Transkript mit anklickbaren Zeitmarken — über
einen Whisper-kompatiblen KI-Endpunkt oder direkt auf dem Server mit
whisper.cpp (Modell lädt der Admin bei Bedarf, aus dem Image ist es
herausgehalten). Die Suche findet Aufnahmen über das Gesagte und springt
zur Stelle; ein Transkript lässt sich als Notiz übernehmen. Lange
Transkriptionen laufen im Worker auf einer eigenen Bahn und halten andere
Hintergrundarbeit nicht auf. Anleitung:
[docs/betrieb/transkription.md](docs/betrieb/transkription.md).

**Erstauswertung ohne KI.** Jede Datei mit Text und jeder abgerufene Link
bekommt — ohne Sprachmodell, also immer — einen Kurzauszug aus den ersten
aussagekräftigen Sätzen mit kennzeichnenden Stichworten (als „regelbasiert“
gekennzeichnet; eine KI-Kurzfassung geht vor), Eckdaten (PDF: Titel, Autor,
Seiten, Erstelldatum, Sprache; Link: Website, Veröffentlichung, Lesedauer),
hervorgehobene Geldbeträge und per Prüfziffer bestätigte IBANs sowie
erkannte Termine, die sich wie bei Notizen nach Bestätigung in den Kalender
übernehmen lassen. Gescannte PDFs und Fotos (auch TIFF) liest eine **Texterkennung**
lokal auf dem Server (Tesseract, Deutsch und Englisch, in der Administration
abschaltbar, mit Grenzen für Seiten und Laufzeit, mit „Erneut lesen“
neu zu starten, wenn sich keine Seite lesen ließ); ihr Text wird
durchsuchbar. Der Bestand wird nach einem Update gedrosselt nachgezogen.
Textauszug und Einbetten laufen im Worker in eigenen Threads, sodass große
PDFs andere Hintergrundarbeit nicht aufhalten.

**Semantische Suche.** Text aus Notizen, Textdateien, Code, PDF, DOCX,
Transkripten, Grafiken und Git-Repos wird lokal zerlegt und eingebettet. Die Suche
kombiniert Bedeutung (Vektoren) und Volltext und liefert nur, was der
Suchende lesen darf. Fällt das Einbettungsmodell aus, liefert der Volltext
allein weiter Treffer, mit Hinweis. Die Embeddings entstehen im eigenen Container, es gehen
keine Daten nach außen. Die Trefferliste bündelt Fundstellen je Quelle,
zeigt lesbare Auszüge mit hervorgehobenen Suchwörtern und springt bei
Notizen direkt zum Abschnitt. Treffer, die nur entfernt ähnlich sind,
stehen unter „Weniger passend“; für Unsinn wie „qwertzuiop“ meldet sie
„Keine Treffer“ statt beliebiger Nachbarn.

**KI-Auswertung mit eigenen Sprachmodellen (optional).** Ein Admin kann
LLM-Endpunkte einrichten — ein lokales Modell im Heimnetz (Ollama, LM Studio,
OpenAI-kompatibel) oder Claude über die Anthropic-API. Verwalter weisen sie
einzelnen Projekten oder Topics zu; ohne Zuweisung nutzt kein Ort ein
Sprachmodell, und Inhalte gehen nur an den Endpunkt ihres Ortes. Dann gibt
es auf Wunsch eine ausformulierte, gestreamte **Antwort in der Suche** mit
Quellenangaben sowie im Hintergrund eine **Kurzfassung mit Stichworten** je
Notiz, Datei und Link (als automatisch erzeugt gekennzeichnet, auch in der
Suche). Wo eingeschaltet, **schlägt es Termine und Aufgaben vor**, die die
festen Regeln nicht finden („übernächsten Dienstag“ vom Dokumentdatum aus,
Fristen, „bis … einreichen“) — als KI-Vorschlag mit wörtlichem Beleg im
selben Dialog wie die Regel-Termine; Aufgaben mit einem Klick als
Checkbox-Zeile übernehmen. Ein Modell mit Bildverständnis **liest Scans und
Fotos**, wenn die Texterkennung nichts findet oder aus ist (oder auf Wunsch
„Mit KI lesen“). Der **Verbrauch je Endpunkt** (heute, 7, 30 Tage, je
Funktion) steht in der Verwaltung, mit Kosten- und Datenhinweis bei fremden
Diensten. Ist der Rechner mit dem Modell aus, läuft alles andere weiter und
Auswertungen werden nachgeholt. Das Modell bekommt keine Werkzeuge; seine
Ausgaben werden streng geprüft und sind immer nur Vorschläge.
Anleitung: [docs/betrieb/lokales-llm.md](docs/betrieb/lokales-llm.md).

**Grafiken.** Mermaid mit Live-Vorschau, Vorlagen und Export als SVG oder
PNG sowie Excalidraw zum freien Zeichnen mit automatischem Speichern und
Export als PNG oder SVG. Beide sind versioniert und lassen sich im Vollbild
bearbeiten.

**Git.** Eigene Repositories je Projekt oder Topic, die man per HTTPS klonen
und pushen kann, und Spiegel externer Repositories (nur lesend, regelmäßig
und auf Knopfdruck abgeholt). Dazu gibt es Dateibaum, Syntaxhervorhebung,
README-Anzeige, Verlauf, Diffs, Branches und Tags sowie die Suche im Code.
Ein ZIP (z. B. ein abapGit-Export) lässt sich als neues Repo oder als neuer
Stand importieren (mit Zusammenfassung, was im ZIP war); ABAP-Code im
abapGit-Format erscheint zusätzlich lesbar als **ABAP-Objekte**: ein
aufklappbarer Paketbaum mit Paketnamen nach der Ordnerlogik von abapGit und
Objektzahlen, je Objekt alle Teile auf einer Seite mit Eckdaten,
CDS-Basisinfo und Übersetzungen. KI-Assistenten lesen Paketbaum, Objektlisten
und ganze Objekte über eigene MCP-Werkzeuge.

**Zugriffstokens je Repo.** Statt eines API-Keys lässt sich für ein einzelnes
Repo ein Token anlegen, das nur Git über HTTPS an genau diesem Repo darf
(Lesen oder Schreiben, Ablauf 1 Tag bis 1 Jahr) — etwa für die Cloud-Sitzung
eines KI-Assistenten. Es darf nie mehr als die Person, die es angelegt hat;
nach dem Anlegen erscheint es einmal mit fertigem Clone-Befehl, danach nur
noch Name und Zustand. Tokens lassen sich widerrufen oder ganz löschen (auch
alle beendeten auf einmal); Verwalter sehen und verwalten alle Tokens eines
Repos.

**Push-Ziel.** Ein eigenes Repo kann seinen Standard-Branch nach jedem
Schreiben an ein anderes Git-Repo per https übertragen (GitHub, GitLab,
Gitea, Codeberg, eigener Server). Das Brain ist führend, überschreibt aber
nie fremde Commits: Weicht das Ziel ab, landet der Brain-Stand im Branch
`brain/<branch>` am Ziel, bei GitHub mit Pull Request. „Stand vom Ziel holen“
zieht das Brain nach oder legt den fremden Stand als Branch `ziel/<branch>`
ab; Verwalter können den Brain-Stand nach Rückfrage erzwingen (mit Lease auf
den zuletzt gesehenen Ziel-Stand). Einrichten nur für Verwalter; Token
verschlüsselt, Adressen im eigenen Netz abgelehnt.

**Transfer zwischen Geräten.** Dateien und Texte werden abgelegt und
erscheinen sofort auf allen eigenen angemeldeten Geräten. Dort kann man sie
kopieren, herunterladen oder in ein Projekt übernehmen. Einträge verfallen
nach 24 Stunden (einstellbar).

**Posteingang: E-Mails übernehmen (optional).** Hat ein Admin es
eingeschaltet, verbindet jede Person bis zu fünf eigene Postfächer per IMAP mit
(App-)Passwort, nur lesend, und wählt je Postfach bis zu zehn Ordner bzw. Gmail-Labels
(auch mit Unterordnern). Die App zeigt deren Mails — dieselbe Mail in mehreren
Labels nur einmal —, HTML-Mails nur als Text und ohne Bilder. Auf Wunsch wird
eine Mail zur Notiz am gewählten Ort, jeder gewählte Anhang zu einer Datei
daneben; doppelte Übernahmen erkennt sie. Antworten fasst sie zu einem
Verlauf zusammen, der als EINE Notiz übernommen wird (zitierte Wiederholungen
weggelassen, mehrfach mitgeschickte Anhänge nur einmal); neue Mails lassen sich
später an diese Notiz anhängen. Die App verschickt, löscht,
verschiebt und markiert im Postfach nichts; das Passwort liegt verschlüsselt,
Mails selbst werden nicht gespeichert. Admins und KI-Assistenten sehen fremde
Postfächer nicht.

**Inhalte öffentlich teilen (optional).** Hat ein Admin es eingeschaltet,
erzeugt, wer eine Notiz, einen gespeicherten Link, eine Datei oder eine
Grafik bearbeiten darf (in privaten Projekten nur der Eigentümer), eine
Adresse für Menschen ohne Konto. Auch ein ganzes Topic lässt sich so
teilen: Der Link zeigt dann, was gerade darin liegt, auch später
Hinzugefügtes — ohne Archiviertes und Repos. Immer gilt: nur lesend, immer der aktuelle Stand, optional mit Passwort und
Ablauf (1, 7, 30 Tage, Datum oder unbegrenzt). Die Seite zeigt Titel und
Inhalt samt Bildern und Anhängen vom selben Ort, interne Verweise nur
innerhalb des geteilten Topics als Link, sonst als Text, und sonst nichts über die Installation. Ein Etikett „Öffentlich
geteilt“ zeigt allen Lesern, was draußen lesbar ist. Der eigene Menüpunkt
**Freigaben** zeigt jedem seine aktiven Links samt Adresse, „Kopieren“,
„Teilen …“ und QR-Code (als PNG oder SVG herunterladbar) — die Adresse nur
der Person, die den Link angelegt hat, gespeichert verschlüsselt. Dort und
für Verwalter auf der Mitglieder-Seite lassen sich Links jederzeit
widerrufen. Verschieben, Löschen und Sperren beenden Links; beim Verschieben
in ein geteiltes Topic, beim Anlegen, Bearbeiten und Wiederherstellen dort weist die
App darauf hin, KI-Assistenten ebenso. Per
API-Key bzw. MCP lässt sich nichts teilen.

**MCP für KI-Assistenten.** Suchen sowie Lesen und (mit Schreibrecht)
Anlegen und Ändern von Notizen, Links, Dateien und Grafiken, Aufgaben auflisten,
anlegen, abhaken, mit Anmerkungen versehen und mit Projekten verknüpfen, erkannte Termine und vorausgefüllte Kalender-Links (eintragen
muss immer der Mensch), Lesen von Repos, Verschieben von Inhalten (nur auf
ausdrücklichen Wunsch, Schreibrecht an beiden Orten; mehrere auf einmal mit
Vorschau als Standard) und Auskunft, mit
welchem API-Key die Verbindung arbeitet. Der
Zugriff entspricht genau den Rechten des verwendeten API-Keys. Löschen und
Verwaltung sind über MCP nicht möglich — mit einer engen Ausnahme: Ein Key
mit dem Schalter „Darf Topics anlegen“ und Schreibrecht am ganzen Projekt
legt dort neue Topics an, wenn sein Nutzer das Projekt verwaltet. Ebenso
eng: Ein Key mit dem Schalter „Darf in Repos schreiben (Commits)“ committet
Dateien direkt in eigene Repos (nur die genannten Pfade, mit Schutz gegen
Überschreiben paralleler Änderungen; nie in Spiegel oder Archiv). Gelesene
Inhalte stehen im Text und in den strukturierten Daten der Antwort, beide
als Daten gekennzeichnet.

**Binärdateien per MCP.** PDFs, Bilder oder Office-Dateien gelangen ohne
Umweg über das Sprachmodell in die Ablage: Ein Assistent mit Shell (etwa
Claude Code) holt sich eine einmalige Upload-Adresse (zehn Minuten gültig,
nur für das vorab geprüfte Ziel) und lädt die Datei per `curl -T` hoch.
Alternativ lädt der Server eine Datei selbst von einer öffentlichen
https-Adresse — nur wenn der Admin den Abruf von Zielseiten eingeschaltet
hat und der Key den Schalter „Darf Dateien von Adressen laden“ trägt
(Standard aus), mit demselben Schutz gegen Zugriffe ins interne Netz wie
beim Link-Abruf.

**Anmeldung.** Über GitHub oder Google, nur für eingeladene Nutzer. Der erste
Administrator kommt aus `INITIAL_ADMIN_EMAIL`. Optional (oder auf Wunsch des
Admins für alle verpflichtend) gibt es eine Zwei-Faktor-Anmeldung per
Authenticator-App (TOTP) mit Wiederherstellungscodes. Nach der Anmeldung
kehrt man zur ursprünglich aufgerufenen Seite zurück.

**API-Keys mit Scopes.** Jede Person legt eigene Keys an, begrenzt auf
einzelne Projekte oder Topics mit Lesen oder Schreiben, mit Laufzeit und
jederzeit widerrufbar. Zugriffe, Laufzeit, Name und Transfer-Recht lassen
sich nachträglich ändern, ohne dass sich der Key selbst ändert; das wirkt
beim nächsten Aufruf. Widerrufene und abgelaufene Keys lassen
sich löschen. Ein eigenes Recht regelt, ob ein Key den Transfer
nutzen darf (aus, ablegen, lesen und ablegen), Schalter, ob er Topics
anlegen, in Repos schreiben oder Dateien von Adressen laden darf (alle
Standard aus). Keys dienen für MCP und als
Passwort für Git (für ein einzelnes Repo geht auch ein Zugriffstoken, siehe
oben).

**Live-Aktualisierung.** Listen, Detailseiten und die Übersicht laden sich
bei Änderungen von anderen Geräten selbst neu. Die Editoren für Notizen und
Grafiken überschreiben dabei nichts, sondern zeigen einen Hinweis.

**Hilfe und Neuigkeiten.** Unter *Hilfe* erklärt die App in einfachen Worten, wie alles funktioniert (die Texte liegen in [docs/anwender/](docs/anwender/README.md)), und ein kleines „?“ führt von den wichtigsten Seiten dorthin. *Neuigkeiten* zeigt das [CHANGELOG](CHANGELOG.md); nach einem Update erscheint einmal der Hinweis „Was ist neu?“. Welche Version läuft, steht für Angemeldete im Konto-Menü, für Admins samt Commit und Bauzeit in der Administration.

**Am Handy und als App.** Schmal eine untere Leiste mit den wichtigsten
Zielen, große Treffflächen, Editor mit Umschalten zwischen Text und
Vorschau. Gelesene Notizen beginnen direkt unter dem Titel (Stand, Rolle
und Versionen stecken unter „Mehr“), die Filter der Suche hinter einem
Knopf. Über https lässt sich die App auf den Startbildschirm legen
(PWA, auch von Hand unter *Einstellungen → App*); Links aus anderen Apps
öffnen im vorhandenen App-Fenster. Unter Android erscheint sie im Teilen-Menü anderer Apps
(Links, Texte, Fotos und Dateien landen nach Bestätigung im Transfer, in
einer Notiz oder als Link). Inhalte speichert die App nicht auf dem Gerät.

**Export als ZIP.** Ein Projekt (mit allen Topics, die man lesen darf) oder
ein Topic lässt sich als ZIP herunterladen — ohne die App nutzbar: Notizen
als Markdown mit Kopfdaten, Dateien im Original in ihrer Ordnerstruktur,
Links als Liste und JSON, Grafiken als Mermaid- bzw. Excalidraw-Quelltext,
Aufgaben mit Anmerkungen als Übersicht, Repos mit Clone-Adresse. Verweise zwischen Inhalten
zeigen im ZIP auf die passende Datei. Das Archiv entsteht beim Herunterladen
(auch sehr große Exports brauchen kaum Speicher).

**Sicherung nach GitHub.** Denselben Inhalt kann ein Projekt oder Topic
zusätzlich in ein **privates** GitHub-Repo schieben — als Commit-Verlauf,
nur bei Änderungen, auf Knopfdruck oder per KI-Assistent, ohne Rückweg.
Einrichten dürfen nur Verwalter (fein abgestuftes Token nur für dieses
Repo, verschlüsselt gespeichert); vor jedem Push prüft die App über die
GitHub-API, dass das Repo privat ist. Auf GitHub Geändertes wird nie
überschrieben.

**Datensicherung.** Ein Dienst im Stack legt Datenbank-Dumps beim Start,
regelmäßig und vor jeder Migration an und räumt alte Dumps auf. Der Export
als ZIP ist dafür kein Ersatz.

## Architektur in Kürze

```mermaid
flowchart LR
  subgraph Clients
    B[Browser / installierte App]
    K[KI-Assistent<br/>Claude Code, claude.ai]
    G[git]
  end
  P[Reverse-Proxy<br/>TLS]
  subgraph Stack[Docker-Stack]
    A["app: server.ts<br/>Next.js, /api/mcp, /api/ws, /git/"]
    W["worker<br/>Extrahieren, Einbetten, Spiegel, Aufräumen"]
    D[("db<br/>Postgres 17 + pgvector")]
    S[backup]
  end
  B -- https --> P
  K -- "MCP + API-Key" --> P
  G -- "HTTPS + API-Key" --> P
  P --> A
  A <--> D
  W <--> D
  S --> D
  D -. "LISTEN/NOTIFY" .-> A
```

Jede Rechteentscheidung — Seiten, API, MCP, Git und WebSocket — läuft über
eine einzige Stelle (`lib/access`). Änderungen an Inhalten stellen einen Job
in die Warteschlange in Postgres; der Worker zerlegt und bettet ein, die
Suche kombiniert danach Vektor- und Volltextsuche. Ereignisse kommen per
`LISTEN/NOTIFY` zum Server und von dort per WebSocket in die Browser.

## Technik in Kürze

- Next.js 16 (App Router, Turbopack, React 19, TypeScript), Tailwind, Auth.js v5.
- PostgreSQL 17 mit pgvector, Zugriff über Prisma.
- Eigener Node-Server für Web, WebSocket (`/api/ws`) und Git über HTTPS
  (`/git/...`); MCP unter `/api/mcp`.
- Ein Worker (gleiches Image) indexiert Inhalte, holt Spiegel ab und räumt
  Verfallenes auf. Die Warteschlange liegt in Postgres.
- Embeddings lokal mit `multilingual-e5-small` (384 Dimensionen); das Modell
  steckt im Image.
- Dienste des Docker-Stacks: `db`, `backup`, `app`, `worker`.
- Alle Daten liegen unter einem Host-Ordner `DATA_ROOT`: `postgres/`
  (Datenbank), `app/` (Dateien, Repos, Transfer) und `backups/` (Dumps).

Details stehen in [docs/architektur.md](docs/architektur.md).

## Schnellstart mit Portainer

Der Stack (`docker-compose.yml`) nutzt das fertige Image von ghcr.io und
braucht auf dem Host nur den Ordner `DATA_ROOT`. Kurzablauf:

1. OAuth-App bei GitHub und/oder Google anlegen, Callback-URL
   `<PUBLIC_URL>/api/auth/callback/github` bzw. `/google`
   ([Zugangsdaten](docs/betrieb/zugangsdaten.md)).
2. In Portainer **Stacks → Add stack → Repository**: dieses Repository,
   Reference `refs/heads/deploy` (wird erst nach fertigem Image-Bau
   nachgezogen), Compose path `docker-compose.yml`, die Variablen setzen.
   Vorlage mit Erklärungen: [stack.env.example](stack.env.example), alle
   Variablen: [docs/betrieb/variablen.md](docs/betrieb/variablen.md).
3. **Deploy the stack.** Danach `PUBLIC_URL` öffnen und mit der Adresse aus
   `INITIAL_ADMIN_EMAIL` anmelden; weitere Nutzer lädt der Admin unter
   *Verwaltung → Benutzerverwaltung* ein.

Die vollständige Anleitung Schritt für Schritt steht in
[docs/betrieb/portainer.md](docs/betrieb/portainer.md), der Wegweiser für
alle Betriebsfragen in [docs/betrieb/README.md](docs/betrieb/README.md).

Pflichtvariablen:

| Variable | Bedeutung |
|---|---|
| `DATA_ROOT` | absoluter Host-Pfad für alle Daten |
| `POSTGRES_PASSWORD` | Datenbank-Passwort (`openssl rand -hex 32`) |
| `AUTH_SECRET` | `openssl rand -base64 32`; nie ändern, sicher aufbewahren |
| `PUBLIC_URL` | Adresse im Browser, **mit `https://`**, z. B. `https://brain.example.de` |
| `INITIAL_ADMIN_EMAIL` | wird beim ersten Start Admin |
| `AUTH_GITHUB_ID`/`_SECRET` oder `AUTH_GOOGLE_ID`/`_SECRET` | mindestens ein Anmeldeanbieter |

Vor die App gehört ein Reverse-Proxy, der TLS übernimmt, WebSocket auf
`/api/ws` und große Anfragen (Uploads, Git-Push) durchlässt und
`X-Forwarded-For` setzt; dann `TRUST_PROXY=1` eintragen. Beispiele für
Caddy, nginx, Synology und Traefik:
[docs/betrieb/reverse-proxy.md](docs/betrieb/reverse-proxy.md). Klappt
etwas nicht: [docs/betrieb/fehlersuche.md](docs/betrieb/fehlersuche.md).

## MCP einrichten (KI-Assistenten)

KI-Assistenten wie Claude greifen über das Model Context Protocol auf Suche,
Notizen, Dateien, Grafiken und Repos zu, mit genau den Rechten eines
API-Keys. Adresse: `<PUBLIC_URL>/api/mcp` (Streamable HTTP), Anmeldung im
Header `Authorization: Bearer dbk_…`.

1. **Key anlegen:** *Einstellungen → API-Keys*, Name (z. B. „Laptop – Claude
   Code“), Laufzeit, Projekte/Topics mit *Lesen* oder *Schreiben* und das
   Transfer-Recht des Keys (*Aus*, *Ablegen*, *Lesen und ablegen*; Standard
   *Aus*). Der Key erscheint genau einmal; die Seite zeigt darunter den
   fertigen Befehl.
2. **Claude Code** (einmal je Rechner):

   ```powershell
   claude mcp add --transport http --scope user digital-brain https://brain.example.de/api/mcp --header "Authorization: Bearer dbk_…"
   claude mcp list    # digital-brain: … Connected
   ```

   Für ein einzelnes Projekt stattdessen eine `.mcp.json` mit dem Key aus
   einer Umgebungsvariable:

   ```json
   { "mcpServers": { "digital-brain": { "type": "http", "url": "https://brain.example.de/api/mcp",
       "headers": { "Authorization": "Bearer ${DIGITAL_BRAIN_KEY}" } } } }
   ```

3. **Claude Desktop** über [`mcp-remote`](https://www.npmjs.com/package/mcp-remote)
   (Beispiel auf der API-Key-Seite; Key in `env`, nicht in `args`).
4. **claude.ai, Claude Desktop und Handy-App** über einen *Custom Connector*
   (claude.ai → Customize → Connectors → „Add custom connector“). claude.ai
   ruft ihn aus der Cloud auf und meldet sich per OAuth an. Dafür braucht es
   ein öffentlich erreichbares Gateway vor der App, das den Key auf seiner
   Anmeldeseite entgegennimmt und als Bearer-Header weiterreicht. Seine
   Adresse trägt der Admin unter *Verwaltung → Administration → Adresse des KI-Connectors*
   ein (Rückfall: Variable `MCP_CONNECTOR_URL`); sie erscheint dann auf der
   API-Key-Seite. Anleitung:
   [docs/betrieb/claude-connector.md](docs/betrieb/claude-connector.md).

Gut zu wissen: Ein Key mit nur *Lesen* bietet keine Schreibwerkzeuge an.
Die Transfer-Werkzeuge (`send_to_devices`, `list_transfer`,
`get_transfer_item`) hängen allein am Transfer-Recht des Keys. Eine
eingerichtete Sicherung nach GitHub lässt sich mit `backup_to_github`
auslösen (Schreib-Key), ihr Stand mit `get_github_backup_status` lesen;
einrichten lässt sie sich nur in der Oberfläche. Löschen und
Verwaltung (Projekte, Mitglieder, Keys) gehen nur in der Oberfläche. Jede
Änderung steht im Audit-Log (Kanal API-Key; Frist `AUDIT_RETENTION_DAYS`, Standard 365 Tage); Notizen, Dateien und Grafiken
behalten ältere Versionen, und Änderungen verlangen eine `base_version`,
damit nichts überschrieben wird. Widerrufen oder Einschränken auf der
API-Key-Seite wirkt beim nächsten Aufruf. Reverse-Proxy: den `Authorization`-Header durchreichen,
`X-Forwarded-For` anhängen (`TRUST_PROXY` setzen, mit Gateway davor `2`) und
Anfragen an `/api/mcp` bis etwa 15 MB zulassen (Uploads). Werkzeuge und
Sicherheitsregeln: [docs/komponenten/mcp.md](docs/komponenten/mcp.md).

## Git benutzen

In einem Projekt oder Topic ein Repository anlegen und die angezeigte
Adresse klonen:

```sh
git clone https://brain.example.de/git/<projekt>/<repo>.git
```

Benutzername ist beliebig, das Passwort ist ein API-Key (`dbk_…`). Klonen
braucht einen Key mit Lesen, Pushen einen Key mit Schreiben und die Rolle
Bearbeiter. Spiegel externer Repositories sind nur lesbar. Details:
[docs/komponenten/git.md](docs/komponenten/git.md).

## Lokal entwickeln

Voraussetzungen: Node 22 oder neuer und Docker (für die Datenbank). Unter
Windows/PowerShell:

```powershell
copy .env.example .env          # AUTH_SECRET setzen (npx auth secret)
npm install
docker compose -f docker-compose.dev.yml up -d   # Postgres + pgvector auf Port 5433
npm run db:migrate              # Migrationen anwenden
npm run db:seed                 # Admin aus INITIAL_ADMIN_EMAIL anlegen
npm run dev                     # http://localhost:3000, Dev-Login mit der Admin-E-Mail
npm run worker                  # optional: Worker in einem zweiten Fenster
```

Prüfen:

```powershell
npm run typecheck; npm run lint; npm test   # DB-Tests nutzen TEST_DATABASE_URL
npm run build; npm start                    # Produktionsstart über server.ts
npm run test:e2e                            # Playwright, eigene DB und Port 3200
```

Der Dev-Login (`ENABLE_DEV_LOGIN`) ist nur für die lokale Entwicklung
gedacht und greift in Produktion nicht. Hinweise zu den Tests:
[docs/komponenten/tests.md](docs/komponenten/tests.md).

## Dokumentation

- [docs/architektur.md](docs/architektur.md): Bauplan, Entscheidungen, Datenmodell, Rechte
- [docs/komponenten/](docs/komponenten/README.md): je Bereich eine kurze Beschreibung
- [docs/komponenten/entwickeln.md](docs/komponenten/entwickeln.md): Einstieg
  für Entwickler (neue Inhaltsart, neues MCP-Werkzeug, neue Quellart der Suche)
- [docs/anwender/](docs/anwender/README.md): die Anwender-Hilfe, die die App unter `/hilfe` zeigt
  (Einstieg: [Erste Schritte](docs/anwender/01-erste-schritte.md))
- Betrieb, Wegweiser: [docs/betrieb/README.md](docs/betrieb/README.md) —
  [Portainer](docs/betrieb/portainer.md),
  [Variablen](docs/betrieb/variablen.md),
  [Reverse-Proxy](docs/betrieb/reverse-proxy.md),
  [Zugangsdaten und Tokens](docs/betrieb/zugangsdaten.md) (GitHub, Google,
  Google Kalender, API-Keys, Spiegel-Tokens),
  [Sicherung](docs/betrieb/sicherung.md),
  [Fehlersuche](docs/betrieb/fehlersuche.md),
  [claude.ai-Connector](docs/betrieb/claude-connector.md)
- [CHANGELOG.md](CHANGELOG.md): was sich mit jedem Release geändert hat
- [AGENTS.md](AGENTS.md): Arbeitsanweisungen für KI-Agenten und Entwickler

## Sicherheit

Die App prüft Rechte an einer zentralen Stelle für Weboberfläche, API, MCP,
Git und WebSocket; Unsichtbares antwortet wie nicht vorhanden. API-Keys
werden nur als Hash gespeichert, MFA-Secrets, Git-Token und Adressen
öffentlicher Teilen-Links verschlüsselt.
Es gelten eine Content-Security-Policy, Begrenzungen für Anmeldung, Suche,
Uploads, Fehlversuche und öffentliche Teilen-Links (Abrufe, Passwörter) sowie ein Schutz vor Zugriffen auf interne
Adressen bei Spiegeln. Gespeicherte Inhalte werden in MCP-Antworten als
Daten markiert (Schutz gegen Prompt-Injection). Details:
[docs/komponenten/sicherheit.md](docs/komponenten/sicherheit.md).

Der Betreiber sollte

- `AUTH_SECRET` sicher aufbewahren und nie ändern, sonst werden MFA-Secrets
  und Git-Token unlesbar,
- MFA einschalten und für alle zur Pflicht machen,
- `TRUST_PROXY` passend zur Zahl der vorgeschalteten Proxys setzen,
- bei eingeschalteten öffentlichen Teilen-Links die Zugriffslogs des
  Reverse-Proxys schützen — sie enthalten die Adressen samt Geheimnis
  ([docs/betrieb/reverse-proxy.md](docs/betrieb/reverse-proxy.md)),
- regelmäßig sichern: die Dumps unter `DATA_ROOT/backups`, den Ordner
  `DATA_ROOT/app` und `AUTH_SECRET`
  ([docs/betrieb/sicherung.md](docs/betrieb/sicherung.md)).

## Lizenz

Digital Brain steht unter der
[PolyForm Noncommercial License 1.0.0](LICENSE.md). Nutzen, Ändern und
Weitergeben sind für nicht kommerzielle Zwecke erlaubt — privat, zum Lernen
und Ausprobieren, in gemeinnützigen Organisationen, Bildungs- und öffentlichen
Einrichtungen. Eine kommerzielle Nutzung ist ohne gesonderte Erlaubnis des
Urhebers nicht gestattet. Bei der Weitergabe müssen der Lizenztext (oder seine
Adresse) und der Urheberhinweis aus `LICENSE.md` mitgegeben werden. Maßgeblich
ist der englische Lizenztext.
