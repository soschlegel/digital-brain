# Anwender-Hilfe und „Was ist neu?“

**Zweck:** Eingeladene Nutzer ohne Technikwissen finden in der App
verständliche Erklärungen (`/hilfe`), kommen von den wichtigsten Seiten aus
mit einem „?“ direkt zur passenden Stelle und erfahren nach einem Update,
was sich geändert hat (`/neuigkeiten`, einmaliger Hinweis).

## Anwender-Hilfe

- **Quelle:** `docs/anwender/NN-thema.md`, je Thema eine Datei; die Nummer
  ordnet, der Rest ist die Adresse (`/hilfe/thema`). Schreibregeln und das
  erlaubte Markdown stehen in `docs/anwender/README.md` (diese Datei gehört
  nicht zur Hilfe). Ein neues Thema ist eine neue Datei, kein Code.
- **Lesen:** `lib/help/content.ts` liest den Ordner zur Laufzeit vom
  Arbeitsverzeichnis (Produktion: einmal, Entwicklung: bei jedem Aufruf).
  Das Image bekommt ihn per `COPY docs/anwender` im Dockerfile (siehe
  [betrieb.md](betrieb.md)).
- **Aufbereiten:** `lib/help/markdown.ts` (rein) zerlegt einen Text an den
  Überschriften (Titel = erste `#`-Zeile, Kurzbeschreibung = erster Absatz,
  Anker = `slugify` der Überschrift, doppelte bekommen `-2`) und schreibt
  Querverweise `NN-thema.md#anker` in `/hilfe/thema#anker` um. Codezäune
  bleiben unberührt, unzulässige Anker werden zu `#`.
- **Darstellen:** `components/help/help-body.tsx` setzt Überschriften mit
  `id` und rendert alles dazwischen mit der vorhandenen, abgesicherten
  Markdown-Komponente (`components/content/markdown.tsx`: kein rohes HTML,
  rehype-sanitize). Es gibt keine eigene Markdown-Auslegung und keine
  Änderung an der CSP.
- **Bilder:** Die Hilfedateien binden Screenshots als
  `![Beschreibung](../../public/hilfe-bilder/name.png)` ein (so zeigt sie
  auch GitHub). `helpImageSrc` (`lib/help/markdown.ts`, rein) wandelt genau
  dieses Muster in `/hilfe-bilder/name.png`; `HelpBody` gibt es der
  Markdown-Komponente als `resolveUrl` mit, Links bleiben unverändert.
  Jede andere Bildquelle (fremde Adresse, anderer Ordner, `..` im Namen,
  kein PNG) ergibt `null`, die Markdown-Komponente zeigt dann nur den
  Alternativtext. Ausgeliefert werden die Bilder als statische Dateien von
  Next.js aus `public/` (im Image vorhanden, `COPY … public` im
  Dockerfile); hinter dem Proxy wie jede Seite nur mit Sitzungs-Cookie.
  `img-src 'self'` deckt sie ab, die CSP bleibt unverändert.
- **Seiten** (`app/(app)/hilfe/`): `/hilfe` zeigt das Inhaltsverzeichnis
  (Themenkarten mit Kurzbeschreibung), `/hilfe/<thema>` das Thema mit
  „Auf dieser Seite“ (Abschnittsliste, bei mehr als einem Abschnitt),
  Überschriften mit Ankerlink und Weiter/Zurück. Unbekannte Themen: 404.
  Eine Suche innerhalb der Hilfe gibt es bewusst nicht; die App-Suche
  ([rag-suche.md](rag-suche.md)) deckt Inhalte ab, die Hilfe ist kurz genug
  zum Blättern.
- **Admin-Thema:** `ADMIN_ONLY_TOPICS` in `lib/help/content.ts`
  (`fuer-admins`). Für andere fehlt es in der Liste, und `/hilfe/fuer-admins`
  antwortet 404. Rechte über `canAdministrate(actor)` wie die Verwaltung.
- **Navigation:** Punkt „Hilfe“ im Konto-Menü unten in der Seitenleiste
  nach „Einstellungen“; am Handy steht er unter „Mehr“
  ([oberflaeche.md](oberflaeche.md)). Wer will, schaltet „Hilfe“ unter
  Einstellungen → Navigation als Hauptpunkt dazu; im Schnellwechsler ist
  sie immer erreichbar.

## Kontexthilfe

`components/HelpLink.tsx` (`<HelpLink to="notizen" />`): dezenter Link
„Wie funktioniert das?“ (höchstens einmal je Seite, im Seitenkopf) oder mit
`compact` ein „?“ im Kreis (an Reitern und Abschnitten). Die Ziele
stehen in `lib/help/links.ts` (`HELP_LINKS`). Der zugängliche Name enthält
bewusst keine Wörter wie „Notizen“ oder „Suche“, damit er sich nicht mit
Navigationspunkten überschneidet (E2E-Abfragen per Rolle und Name).

Eingebaut an: Übersicht, Projekte, Notizen-Ansicht (`/notizen` → Abschnitt
„Alle Notizen auf einen Blick“), Profil von Projekt und Topic (→
„Einstellungen eines Projekts“), KI-Auswertung und Export und Sicherung
eines Orts, Notizen (Liste, „+ Notiz“, Bearbeiten →
Abschnitt „Der Editor“, Versionen), Dateien, Grafiken (Übersicht), Repos,
Mitglieder (Projekt und Topic), Suche, Transfer, Teilen-Seite (→ „Am
Handy“), Einstellungen → Profil, Darstellung und Navigation (→ gleichnamige
Abschnitte unter „Einstellungen und API-Keys“), Einstellungen → App (→ „Als App installieren“), API-Keys, Sicherheit (Zwei-Faktor), Verwaltung (Administration, Benutzerverwaltung,
Rechte je Nutzer, Private Projekte), Zeile „Privat“ im Profil des Projekts, Zeile „Als ZIP exportieren“, öffentliches Teilen (Teilen-Seite → „Inhalte öffentlich teilen“, Freigaben (`/freigaben`) und Liste auf der Mitglieder-Seite → „Freigaben verwalten“, Abschnitt der Administration → „Für Admins“, „Öffentliche Links“), „Später wieder zeigen“ im Menü „Mehr“ von Notiz, Link und Datei (→ „Später wieder zeigen“) und Abschnitt „Wieder da“ der Übersicht (→ „Wieder da auf der Übersicht“). Immer
in der Kopfzeile des Bereichs bzw. am Titel der Zeile, ohne den Rest zu
verschieben.

## Neuigkeiten

- **Quelle:** `CHANGELOG.md` im Wurzelverzeichnis. Je Release `##
  JJJJ-MM-TT.N — Kurztitel` (optional mit verlinktem Pull Request am Ende),
  darunter Stichpunkte in Anwendersprache, neueste zuerst. Abschnitte
  „Für den Betrieb …:“ und Stichpunkte, die mit „Für den Betrieb:“
  beginnen, sind für den Betreiber. Neue Hinweise immer als Stichpunkt
  „- Für den Betrieb: …“, ohne Fettdruck direkt dahinter. In jeder anderen
  Form sähen ihn alle Nutzer; `tests/release-notes.test.ts` meldet solche
  Stellen mit Zeilennummer, auch „für den Betrieb“ mitten in einem Satz.
- **Lesen:** `lib/release-notes.ts` (rein: `parseReleaseNotes`,
  `releasesSince`, `compareReleaseIds`) und `lib/release-notes-data.ts`
  (liest die Datei vom Arbeitsverzeichnis, Produktion: einmal). Das
  Dockerfile kopiert `CHANGELOG.md` ins Image; `.dockerignore` lässt sie als
  einzige Markdown-Datei der obersten Ebene neben der README durch.
- **Seite** `/neuigkeiten`: oben „Du nutzt Version …“ (`appVersion`,
  [betrieb.md](betrieb.md#image-dockerfile)), darunter alle Releases. Die Betreiberhinweise („Für den
  Betrieb (nur für Admins sichtbar)“) erscheinen nur für Admins; für alle
  anderen werden sie serverseitig gar nicht ausgeliefert.
- **Hinweis „Was ist neu?“** (`components/release-notes/whats-new-notice.tsx`,
  im App-Layout): Wer noch nichts gesehen hat, bekommt das neueste Release,
  sonst alle neueren (höchstens drei, der Rest als Zahl). Er zeigt je
  Release die ersten drei Stichpunkte, **nie** Betreiberhinweise. „Gelesen“,
  der Link „Alle Neuigkeiten“ und ein Besuch von `/neuigkeiten` merken das
  neueste Release als gesehen.
- **Zuletzt gesehen** steht **im Browser** (Cookie
  `db_neu_<userId>` mit der Release-Kennung, ein Jahr, `SameSite=Lax`, nicht
  `HttpOnly`, weil die Seite es setzt) — also je Nutzer und Browser, ohne
  Datenbankfeld und Migration. Der Server liest es beim Rendern des Layouts
  und entscheidet, ob der Hinweis erscheint (kein Aufblitzen). Nachteil:
  Ein neues Gerät oder gelöschte Cookies zeigen den Hinweis erneut.
- **Dev-Login** (`app/api/dev-login/route.ts`, nur lokal und in E2E) setzt
  dieses Cookie auf das neueste Release, damit der Hinweis weder die
  Entwicklung noch fremde E2E-Specs stört. Echte Anmeldungen bekommen den
  Hinweis.

## Rechte

Alle angemeldeten Nutzer (Sitzung über `requirePageActor`) sehen Hilfe und
Neuigkeiten. Admin-Inhalte (Thema „Für Admins“, Betreiberhinweise) nur mit
`canAdministrate`.

## Screenshots neu erzeugen

Die Bilder unter `public/hilfe-bilder/` (Hilfe, README, Doku) entstehen
aus der laufenden App mit erfundenen Beispieldaten: Projekt „Haus &
Garten“ mit Topics, Notizen mit Mermaid, Code, Aufgaben und Terminen, ein
PDF, Links, eine Grafik, Transfer-Einträge, Mitglieder Anna und Ben,
Projektfarben, ein angeheftetes Projekt und eine Schnellnotiz von Ben (Punkt
„Neues“ in Annas Seitenleiste). Das
Skript `e2e-doku/screenshots.spec.ts` legt das Gerüst über die Oberfläche
an (Projekt, Topics, Mitglieder, API-Key) und die Inhalte über MCP mit
diesem Key, wartet auf den Suchindex und fotografiert Desktop (1280 × 860)
und Handy (390 × 844, doppelte Auflösung, auch die Projekt-Schublade),
helles Thema; dazu die eingeklappte Leiste (`leiste-schmal`), Einstellungen →
Profil ganz (`projekt-einstellungen`) und Export und Sicherung
(`projekt-sicherung`), die Notizen-Ansicht in drei Spalten
(`notizen-spalten`, dazu `notizen-spalten-dunkel` im dunklen Design für die
Komponenten-Doku) und am Handy deren drei Ebenen (`mobil-notizen-baum`,
`-liste`, `-notiz`), das Feld „+ Eintrag“ unter der Aufgabenliste
(`mobil-eintrag`, getippt, nicht hinzugefügt) und „Neu“ mit dem Umschalter
auf „Aufgabe“ (`mobil-neu-aufgabe`). Dazu (Paket C) Projektsymbole für sechs Projekte,
die Symbolwahl (`projekt-symbol`), die Seitenleiste mit Symbolen
(`seitenleiste-symbole`), der Schnellwechsler mit „garten“
(`schnellwechsler`), Einstellungen → Navigation hell und dunkel
(`einstellungen-navigation`, `-dunkel`), Darstellung
(`einstellungen-darstellung`) und am Handy die Liste der Einstellungen
(`mobil-einstellungen`), außerdem den ABAP-Paketbaum (`abap-paketbaum`, ein
erfundenes abapGit-Projekt mit tiefer Struktur per ZIP-Import). Dazu Stichworte
an Notizen, Links und der PDF (`notiz-stichworte` mit geöffnetem „+ Stichwort“,
am Handy die Seite des Stichworts „Wartung“ als `mobil-stichwort`), die Notiz
„Gartenhaus winterfest“ als Checkliste (`notiz-checkliste`; deshalb zeigt
`aufgaben` die Zeile „… aus Checklisten ausgeblendet“) und ganz am Ende der
Schnelleingang: Topic „Braindump“ als fester Eingang
(`einstellungen-schnelleingang`) und die Schnelleingabe am Handy
(`mobil-schnelleingang`). Für `api-keys` widerruft das Skript vorher einen zweiten
Key, damit auch „Inaktive Keys“ zu sehen ist. Der Schnelleingang steht am Ende,
weil ein fester Eingang die übrigen Bilder
der Schnelleingabe verändern würde. Vor jedem Bild
ersetzt es die lokale Adresse in der Seite durch
`https://brain.example.de`. Für die Bilder der KI-Auswertung (`ki-*`) legt
es einen Endpunkt auf dem Schein-Server `scripts/llm-fake.mjs` an (Modus
`doku`: vollständige, zu den Beispielnotizen passende Sätze; Adresse
im Bild als `rechner.lan:11434` gezeigt); ohne `LLM_FAKE_URL` entfallen
sie. Es läuft mit eigener Konfiguration
(`playwright.doku.config.ts`, Ordner `e2e-doku/`) und nie im normalen
E2E-Lauf. Aufruf (PowerShell):

```powershell
$env:E2E_ADMIN_EMAIL = "anna@example.org"   # erscheint oben rechts im Bild
npm run test:e2e -- --config=playwright.doku.config.ts
```

Nur einzelne Bilder neu schreiben: `$env:DOKU_BILDER = "verwaltung,benutzer-rechte"`
(Namen ohne `.png`, durch Komma getrennt). Der Ablauf läuft trotzdem ganz,
weil die Bilder aufeinander aufbauen; die übrigen Dateien bleiben unberührt.

**Einbettungsmodell:** Der Lauf wartet, bis der Worker die Beispielinhalte
eingelesen hat, und braucht dafür das Modell unter `TRANSFORMERS_CACHE_DIR`.
Der Wert `./data/models` gilt ab dem Arbeitsordner; in einem frischen Worktree
fehlt das Modell dort. In dessen `.env` den absoluten Pfad zum Modellordner des
Hauptrepos eintragen ([tests.md](tests.md#zwei-vitest-projekte), „Modell-Tests
im Worktree“).

`scripts/e2e.mjs` stellt wie gewohnt frische Datenbank, Server und Worker
bereit (eigene `E2E_DATABASE_NAME`/`E2E_PORT` beachten). Danach jedes Bild
ansehen (keine Fehlermeldung, keine echten Daten) und committen. Neue
Bilder: einen `shot(...)`-Aufruf ergänzen und das Bild in der Hilfedatei
einbinden; `tests/help.test.ts` prüft, dass jedes eingebundene Bild
existiert.

## Tests

- `tests/help.test.ts`: Aufbereitung (Titel, Kurzbeschreibung, Anker,
  Codezäune, Querverweise, entschärfte Ziele), Darstellung (Anker,
  rohes HTML und `javascript:` wirkungslos, Bilder nur aus
  `public/hilfe-bilder/`), Inhalte (feste Themenliste, Admin-Thema
  versteckt, jeder Querverweis und jede Kontexthilfe zeigt auf Thema und
  Anker, jedes Bild existiert, keine echten Adressen oder HTML).
- `tests/release-notes.test.ts`: Parser (Format, Betreiberhinweise,
  Einleitung, Fehler), `releasesSince`, und das echte `CHANGELOG.md`
  (Überschriften im Format, eindeutig, absteigend, „Für den Betrieb“ nur in
  erkannten Betreiberhinweisen).
- `e2e/hilfe.spec.ts`: Hilfe erreichbar (Desktop über das Konto-Menü der Seitenleiste, Mobil über „Mehr“),
  Kontextlink führt zum Abschnitt, Admin-Thema nur für Admins,
  Neuigkeiten, Hinweis erscheint einmal, Betreiberhinweise nur für Admins,
  laufende Version (ohne Anmeldung nirgends).

## Bilder zu Wiedervorlage, Archiv, Auswahl, Eingang, Diktat und ruhiger Startansicht

Ganz am Ende des Doku-Laufs, weil sie Inhalte und Einstellungen verändern:
`spaeter-wieder-zeigen` (Abschnitt im Menü „Mehr“ der Notiz „Bewässerung“;
danach stehen sie und der Link „Bedienungsanleitung Gastherme“ auf „heute“),
`notiz-archiviert` (archivierte Notiz in „Küche“), `verschieben-vorschau`
(Vorschau für zwei Notizen nach „Küche“, nicht ausgeführt), dann mit
eingeschalteter ruhiger Startansicht am Handy `mobil-ruhig`, `mobil-wieder-da`
(Abschnitt der ganzen Übersicht), `mobil-auswahl` (Auswahlmodus in „Garten“),
`mobil-eingang-neu` (drei gesicherte Gedanken im Eingang, einer gesichtet) und
`mobil-diktat` (Attrappe der Web Speech API per `addInitScript` wie in
`e2e/diktieren.spec.ts`, ein fertiges und ein vorläufiges Stück).

## Bilder zu Anmerkung, verknüpften Projekten, Blättern und Editor am Handy

`mobil-editor` (Editor mit „Fertig“, nichts geändert) entsteht bei den
Handy-Bildern. Ganz am Ende des Doku-Laufs, weil ein Projekt und viele Links
dazukommen: `aufgabe-anmerkung` (Aufgabe „Gartenhaus zum Büro ausbauen“ mit
Anmerkung und dem verknüpften Projekt „Gartenhaus“), `verknuepfte-aufgaben`
(Abschnitt auf dessen Übersicht) und `blaettern` (Ende der zweiten von drei
Seiten; die 240 Links legt der Lauf direkt in der E2E-Datenbank an).

Eine heute fällige und eine überfällige Aufgabe stehen in der Notiz „Ideen für
die neue Küche“, damit `uebersicht` und `aufgaben` beides zeigen. Sie wird vor
den Bildern der ruhigen Startansicht archiviert, dort stehen dann nur die
Wiedervorlagen. Was sich über die Oberfläche nicht herstellen lässt
(überfällige Aufgabe, ältere Notiz fürs „Fundstück“), setzt der Lauf direkt in
der E2E-Datenbank.

## Bilder zum öffentlichen Teilen

`teilen-dialog.png` (Seite „Öffentlich teilen“ mit angelegtem Link),
`teilen-oeffentlich.png` (öffentliche Seite einer Notiz, ohne Anmeldung),
`datei-teilen.png` und `grafik-teilen.png` (Menü „Mehr“ mit „Öffentlich
teilen“), `topic-teilen.png` (Teilen-Seite des Topics „Heizung“ mit
Warnhinweis), `topic-oeffentlich.png` (seine Liste für Besucher) und
`topic-hinweis.png` (Hinweis am Formular für einen neuen Link) entstehen im
Doku-Lauf; der schaltet die Funktion dafür kurz ein und danach wieder aus,
ebenso für `notiz-mehr`.

## Bilder zu Vorschlägen für die Fälligkeit

`aufgabe-vorschlag` (eine Aufgabe mit „Datum erkannt“) und
`aufgaben-vorschlaege` (Ansicht „Vorschläge“ der Seite „Aufgaben“) entstehen
fast am Ende aus der Notiz „Frühjahr im Garten“, deren Daten ohne `@`
geschrieben sind. Früher angelegt stünden die Vorschläge auch in den übrigen
Bildern.

## Bilder zu Archiv und Ortswahl

`ortswahl.png`, `mobil-ortswahl.png`, `projekte-archiv.png`,
`projekt-archiviert.png` entstehen im Doku-Lauf (`e2e-doku/screenshots.spec.ts`);
Archivieren und Ausblenden laufen dort am Ende, damit die übrigen Bilder
alle Projekte zeigen. Kontextlinks `ausblenden`, `archivieren`, `ortswahl`.

## Bild zur Transkription

`transkript.png` (Hilfethema „Audio und Video“) entsteht mit einer eigenen
kleinen Spec, ohne den ganzen Doku-Lauf:
`npm run test:e2e -- --config=playwright.doku.config.ts e2e-doku/transkript.spec.ts`
(Schein-whisper aus `scripts/media-fake/`, erfundenes Projekt
„Gartenverein“). Mit der Doku-Konfiguration setzt `scripts/e2e.mjs`
`TRANSCRIBE_TEST_WHISPER_TEXT=doku`, dann liefert das Schein-Programm eine
glaubwürdige Vereinssitzung statt des Testtexts. Auch diese Spec beachtet
`DOKU_BILDER`. Kontextlinks `transkript`, `transkriptOrt`,
`transkriptAdmin`.
