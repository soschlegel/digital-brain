# Suchen

Die Suche in Digital Brain versteht, worum es geht, und nicht nur, welche Wörter da stehen. Du kannst eine Frage so stellen, wie du sie einem Menschen stellen würdest.

## Schnellwechsler

Weißt du, wohin du willst, ist der **Schnellwechsler** der kürzeste Weg. Du öffnest ihn

- mit Strg+K (am Mac ⌘K) von jeder Seite aus,
- mit der Taste `/`, solange du nicht gerade in ein Textfeld tippst,
- mit einem Klick auf **Suchen oder springen …** oben in der Seitenleiste,
- am Handy mit der Lupe oben rechts. Dort füllt er den ganzen Bildschirm.

Im Notiz-Editor gehört Strg+K dem Editor: Dort fügt die Tastenkombination wie gewohnt einen Link ein.

Ist das Feld leer, stehen dort die Orte, die du **zuletzt besucht** hast, und die Bereiche der App. Sobald du tippst, zeigt er passende

- **Projekte** und **Topics** (auch „Garten Beete“ findet das Topic Beete im Projekt Garten),
- **Seiten** der App, auch Einstellungen wie „Passwort“ für **Sicherheit (Zwei-Faktor)** und Bereiche, die du in deiner Seitenleiste ausgeblendet hast,
- **Inhalte**: Notizen, Dateien, Links, Grafiken und Repos, deren Titel die Buchstaben enthält, jeweils die zuletzt geänderten zuerst,
- **Stichworte**, die die Buchstaben enthalten, mit der Zahl ihrer Einträge (siehe [Stichworte](24-stichworte.md)).

Mit den Pfeiltasten wählst du eine Zeile, Enter öffnet sie, Esc schließt den Schnellwechsler. Die letzte Zeile heißt immer **In allen Inhalten suchen: „…“** und führt zur Seite **Suche** mit deinen Wörtern. Auch hier gilt: Du siehst nur, was du lesen darfst.

![Der Schnellwechsler mit der Eingabe „garten“: Projekte, Topics und Inhalte, unten die Zeile zur Suche](../../public/hilfe-bilder/schnellwechsler.png)

> **Gut zu wissen:** Der Schnellwechsler sucht nur in Namen und Titeln. Was in einer Notiz oder einem PDF steht, findet die Seite **Suche**.

## So suchst du

Tipp eine Frage oder ein paar Stichworte in das Suchfeld der Seite **Suche** und drück auf **Suchen**. Dorthin kommst du:

- über **Suche** in der Seitenleiste bzw. am Handy unter **Mehr**,
- über die letzte Zeile des Schnellwechslers (**In allen Inhalten suchen: „…“**),
- unter **Notizen** über das Feld **Alle Notizen durchsuchen** (dann nur in Notizen).

Beispiele:

- „Wie war das mit der Datensicherung?“
- „Wann kommt der Schornsteinfeger?“
- „Rezept Linsensuppe“

Jede Quelle steht als eine Karte in der Liste: oben der Titel, dazu Art, Projekt und Topic, wo der Treffer steht (zum Beispiel Überschrift oder Seitenzahl) und ein Ausschnitt aus dem Text. Deine Suchwörter sind darin farbig hervorgehoben. Der Ausschnitt ist lesbar aufbereitet: Zeichen wie `**` oder `- [ ]` aus Notizen fallen weg, ein Diagramm steht dort als „[Diagramm]“ und ein Codeblock als „[Code]“. Ein Klick auf den Titel bringt dich zur Quelle, bei Notizen direkt zum passenden Abschnitt. Steht der Treffer in der [Anmerkung zu einer Aufgabe](15-aufgaben.md#anmerkungen-zu-einer-aufgabe), öffnet sich diese Aufgabe.

Passen mehrere Stellen derselben Quelle, stehen die weiteren darunter als kurze Zeilen auf derselben Karte. Jede Zeile führt direkt zu ihrer Stelle.

### Weniger passend

Unter der Überschrift **Weniger passend** stehen Treffer, die nur entfernt ähnlich sind: Keines deiner Wörter kommt darin vor, und auch dem Sinn nach liegen sie nicht nah an deiner Frage. Oft ist trotzdem das Gesuchte dabei, besonders wenn du ganz andere Wörter benutzt hast als im Text. Steht über der Überschrift nichts, beginnt der Abschnitt mit „Nichts passt genau.“

![Die Seite „Suche“ mit Filtern und einem Treffer aus einer Notiz, darunter „Weniger passend“ mit einem PDF und einer weiteren Notiz](../../public/hilfe-bilder/suche.png)

Unter **Details** auf jeder Karte steht eine kleine Zeile wie „Relevanz 32.8 · Bedeutung #1 · Wortlaut #1“. Sie zeigt, warum der Treffer oben steht: **Bedeutung** ist sein Platz in der Suche nach dem Sinn, **Wortlaut** sein Platz in der Suche nach den Wörtern. Fehlt eine Angabe, hat ihn nur die andere Suche gefunden. Für die Bedienung brauchst du diese Zeile nicht.

## Warum sinngemäße Fragen funktionieren

Digital Brain zerlegt deine Texte in kleine Abschnitte und merkt sich zu jedem, wovon er handelt. Bei einer Suche vergleicht die App deine Frage mit diesen Abschnitten nach Bedeutung. Deshalb findest du „Heizung warten“ auch dann, wenn in der Notiz „Brenner prüfen lassen“ steht.

Zusätzlich sucht die App klassisch nach den eingegebenen Wörtern, auch im Titel. Beides zusammen ergibt die Trefferliste. Aus einer einzelnen Quelle zeigt die App höchstens drei Fundstellen, zusammen auf einer Karte.

Das alles läuft auf dem Server der Installation. Deine Inhalte gehen dafür nirgends hin. Die Suche formuliert auch keine Antworten, sie zeigt dir nur, wo etwas steht. Antworten formuliert bei Bedarf ein KI-Assistent (siehe [KI-Assistenten verbinden](12-ki-assistenten-verbinden.md)).

Passt gar nichts, sagt die App **Keine Treffer**. Das gilt auch für Unsinn wie „qwertzuiop“ oder Fragen zu einem Thema, über das nichts gespeichert ist. Dann hilft es oft, andere Wörter zu nehmen oder die Frage kürzer zu fassen. Hast du Filter gesetzt, erinnert dich die Meldung daran, dass weniger Filter auch helfen können.

### Nur Wortsuche

Steht unter dem Suchfeld **Nur Wortsuche**, ist die Suche nach Bedeutung gerade nicht verfügbar. Du bekommst dann nur Treffer, in denen deine Wörter wirklich vorkommen. Das passiert vor allem kurz nach einem Neustart der App, weil sie den Teil für die Bedeutung erst laden muss. Such einen Moment später noch einmal. Bis dahin helfen Wörter, die so im Text stehen.

Bleibt der Hinweis auch nach einigen Minuten, sag dem Betreiber Bescheid.

## Filter

Auf der Seite **Suche** kannst du die Treffer eingrenzen:

- **Ort:** **Alle Orte**, ein ganzes Projekt (samt Topics) oder ein einzelnes Topic. Gewählt wird mit der Ortswahl: tippen, und Projekte und Topics werden gefiltert (siehe [Ort wählen](03-projekte-und-topics.md#ort-waehlen)).
- **Archiv einschließen:** Standard ist an. Treffer aus [archivierten Projekten](03-projekte-und-topics.md#archivieren) und [Topics](03-projekte-und-topics.md#topics-archivieren) sowie [archivierte Notizen und Links](03-projekte-und-topics.md#notizen-und-links-archivieren) stehen dann hinter den übrigen und tragen den Hinweis **archiviert**. Nimm den Haken weg, wenn du nur in Laufendem suchen willst.
- **Art:** Haken bei **Notizen**, **Dateien**, **Grafiken**, **Repos** oder **Links**. Ohne Haken wird alles durchsucht.
- **Stichwort:** Kommst du von der Seite eines [Stichworts](24-stichworte.md) über **Darin suchen**, durchsucht die Suche nur Einträge mit diesem Stichwort. **Filter entfernen** hebt das auf. Ohne Suchtext führt **Stichworte ansehen** zur Übersicht aller Stichworte.

Die Filter wirken zusammen. Beispiel: Projekt „Garten“ und nur **Notizen**.

Am Handy stecken die Filter hinter dem Knopf **Filter** unter dem Suchfeld, damit die Treffer gleich darunter beginnen. Ein Tipp klappt sie auf. Hast du etwas eingegrenzt, zeigt der Knopf die Zahl der Filter, und daneben steht kurz, welche es sind (zum Beispiel „ohne Archiv · Notizen“).

Treffer aus Projekten, die du für dich [ausgeblendet](03-projekte-und-topics.md#ausblenden) hast, findet die Suche weiterhin. Sie tragen den Hinweis **ausgeblendet** und stehen hinten.

## Was die Suche findet und was nicht

- Du bekommst nur Treffer aus Orten, die du lesen darfst. Alles andere gibt es für dich nicht.
- Neue und geänderte Inhalte tauchen nach einem kurzen Moment auf. Die App muss sie erst einlesen. Neue Notizen brauchen dafür oft eine halbe Minute. In den Listen steht so lange **wird für die Suche vorbereitet** daneben; ist sie fertig, verschwindet der Hinweis. Genauer steht es bei **Suchindex**: bei Notizen, Links und Dateien im Menü **Mehr** oben rechts, bei Repos in den **Einstellungen**.
- Durchsuchbar sind Notizen, Textdateien, Quellcode, PDFs, Word-Dateien (DOCX), Grafiken (Mermaid-Text und Texte in Excalidraw-Zeichnungen), Links (Titel, Beschreibung und Adresse; den Text der Webseite nur, wenn ein Admin den Abruf eingeschaltet hat) und der Code in Repos. Fotos und gescannte PDFs nur, soweit die [Texterkennung](23-erstauswertung.md#texterkennung) oder ein KI-Modell Text darin gelesen hat.
- Steht in einer Datei etwas, das eher zur Frage passt, aber das Wort kommt nicht vor, findet die Bedeutungssuche es meist trotzdem. Ganz abwegige Fragen ergeben keine Treffer, knappe stehen unter **Weniger passend**. Das ist Absicht, damit du nicht mit unpassenden Treffern überschüttet wirst.
- Gibt es eine automatisch erzeugte **Kurzfassung**, findet die Suche die Quelle auch über deren Stichworte. Solche Treffer heißen „Aus der automatisch erzeugten Kurzfassung“.

## Ähnliches

Öffnest du eine Notiz, eine Datei, einen Link oder eine Grafik, sucht die App von selbst nach Einträgen, die **fast dasselbe** sagen. Gibt es welche, steht unten der Abschnitt **Ähnliches** mit höchstens drei Einträgen: Titel, Art und Ort. Am Handy steht er unter dem Text bei **Verwendet in**. So merkst du, wenn du etwas schon einmal aufgeschrieben hast, und findest Zusammengehöriges, ohne es verlinken zu müssen.

Auch nach dem **Sichern** in der Schnelleingabe der Übersicht schaut die App nach: Ein paar Sekunden später steht unter dem Feld vielleicht „Ähnlich: …“ mit einem Link. Dann gibt es den Gedanken wohl schon. Öffne ihn und vergleiche. Das eben Gesicherte entfernst du über **Rückgängig** in der Meldung, solange sie noch zu sehen ist, oder später auf seiner Seite über **Mehr**. **(+2)** dahinter heißt: Es gibt noch zwei weitere, du siehst sie beim neuen Eintrag unter **Ähnliches**.

- Die App ist dabei bewusst streng. Sie zeigt nur, was sehr nah beieinanderliegt, meistens doppelte oder fast doppelte Einträge. Gibt es nichts, fehlt der Abschnitt ganz. Das ist der Normalfall.
- Du siehst nur Einträge aus Orten, die du lesen darfst.
- Was schon mit dem Eintrag verbunden ist, steht nicht noch einmal da: Notizen, die auf ihn verweisen (die stehen unter **Verwendet in**), und Einträge, auf die er selbst verweist.
- Treffer aus [archivierten](03-projekte-und-topics.md#archivieren) oder [ausgeblendeten](03-projekte-und-topics.md#ausblenden) Projekten, aus archivierten Topics und archivierte Notizen oder Links stehen hinten und tragen den Hinweis **archiviert** bzw. **ausgeblendet**.
- Ein ganz neuer Eintrag muss erst eingelesen werden (**wird für die Suche vorbereitet**). Bis dahin zeigt er nichts Ähnliches.
- Brauchst du das nicht, schaltest du es unter **Einstellungen → Darstellung** mit **Ähnliches anzeigen** für dich aus (siehe [Darstellung](13-einstellungen-und-api-keys.md#darstellung)).

## Antwort erzeugen

Ist in einem Projekt oder Topic die KI-Auswertung eingeschaltet, steht über den Treffern der Abschnitt **Antwort**. Mit **Antwort erzeugen** schreibt ein Sprachmodell aus den besten Treffern eine Antwort mit Quellen wie [1]. Das passiert nur auf deinen Wunsch und wird nicht gespeichert. Welche Treffer nicht berücksichtigt wurden und warum, steht darunter. Mehr dazu unter [KI-Auswertung](18-ki-auswertung.md#antworten-in-der-suche).

## Tipps für gute Suchen

- **Frag in ganzen Sätzen,** wenn du nur ungefähr weißt, worum es ging: „Was hat der Elektriker zur Steckdose in der Küche gesagt?“
- **Nimm Stichworte,** wenn du ein bestimmtes Wort suchst, etwa eine Vertragsnummer oder einen Namen: „2026-0815“.
- **Grenz ein,** wenn zu viel kommt: zuerst das Projekt, dann die Art.
- **Die Suche versteht auch Englisch.** Eine deutsche Frage findet oft auch englische Texte und umgekehrt.
- **Treffer aus derselben Quelle** stehen gebündelt auf einer Karte, höchstens drei Stellen. Öffne die Quelle, wenn du mehr davon brauchst.

## Typische Stolpersteine

- **„Über den Treffern steht Nur Wortsuche.“** Die Suche nach Bedeutung macht gerade Pause, siehe [Nur Wortsuche](#nur-wortsuche).
- **„Eine neue Notiz wird nicht gefunden.“** Schau auf der Notiz im Menü **Mehr** bei **Suchindex** (solange sie wartet, steht der Hinweis am Computer auch neben den Knöpfen). Steht dort **wird für die Suche vorbereitet**, ist die App noch beim Einlesen. Bleibt es lange so, sag dem Betreiber Bescheid.
- **„Ein PDF wird nicht gefunden.“** Schau auf der Datei im Menü **Mehr** bei **Suchindex**. Steht dort **nicht durchsuchbar**, steht der Grund daneben. Was bei eingescannten PDFs hilft, steht unter [Dateien](06-dateien.md#typische-stolpersteine).
- **„Jemand anderes findet etwas, ich nicht.“** Die Suche zeigt nur, was du lesen darfst.
- **„Das Gesuchte steht erst unter Weniger passend.“** Nimm ein Wort, das wirklich im Text steht, oder einen Namen. Treffer mit deinen Wörtern stehen immer oben.
- **„Die Webseite hinter einem Link wird nicht gefunden.“** Ohne eingeschalteten Abruf kennt die App nur Titel, Beschreibung und Adresse eines Links. Mit Abruf schau auf der Seite des Links unter **Zielseite**, ob er geklappt hat (siehe [Die Seite hinter dem Link](05-notizen.md#die-seite-hinter-dem-link)). Wichtige Stichworte in der Beschreibung helfen immer.
