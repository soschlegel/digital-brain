# Schnelleingang (fester Eingang, Teilen ohne Rückfrage, Diktieren)

**Zweck:** Ein Gedanke soll in höchstens zwei Fingertipps gesichert sein —
ohne Titel- und Ortsabfrage (Wunsch einer Anwenderin vom 22.12.2026: „ein
fester Eingang je Nutzer, Teilen, ein Textfeld und ein Mikrofonknopf führen
dorthin“). Einsortiert wird später. Ohne Einstellung bleibt alles wie
bisher.

Code: `lib/capture/` (`settings.ts` Eingang, `service.ts` „Wofür“,
Rückgängig, Woanders ablegen, `share.ts` Teilen direkt, `dictation.ts`
reine Logik des Diktats), Seite `app/(app)/einstellungen/eingang/`,
Bestätigung `app/(app)/teilen/gesichert/`, Oberfläche
`components/overview/quick-note.tsx` und `dictation.tsx` (Erkennung),
Auslauf des alten Jobs `capture.voicenote` (`worker/handlers/capture.ts`).

## Eingang (Einstellung)

- **Einstellungen → Schnelleingang** (`/einstellungen/eingang`, Gruppe
  „Persönlich“): ein Ort (Projekt oder Topic) über die Ortswahl; nur Orte
  mit Schreibrecht (`loadWritableChoices`), „Keinen festen Eingang“ leert.
- Gespeichert in `UserPreference.captureProjectId`/`captureTopicId`
  (Migration `20270102100000_schnelleingang`, rein ergänzend, **ohne
  Fremdschlüssel**: ein gelöschtes Topic darf nicht per `SET NULL` still
  zum Projekt werden).
- `getCaptureInbox(actor)` prüft **bei jedem Lesen** über
  `requireContentRole(…, "EDITOR")`: Projekt da, nicht archiviert, Topic
  gehört dazu, Schreibrecht. Sonst `unavailable` mit Grund (verrät nichts
  über unsichtbare Orte) — dann gilt überall die bisherige Ortswahl, die
  Einstellungsseite zeigt den Hinweis. Nie wird an einen anderen Ort
  geschrieben; die Dienste beim Anlegen prüfen ohnehin erneut.
- `setCaptureInbox` nur für Web-Sitzungen (kein API-Key); Ort ohne Recht →
  „Bitte einen Ort wählen, an dem du schreiben darfst.“

## Schnelleingabe mit Eingang (Übersicht, „Neu“)

`/?schnellnotiz=1` (Knopf „Neu“ der unteren Leiste, Verknüpfung „Neu“) setzt
den Fokus ins Textfeld; solange der Parameter steht, ist in der unteren
Leiste „Neu“ markiert statt „Übersicht“ ([oberflaeche.md](oberflaeche.md)): **„Neu“ → tippen → „Sichern“ = zwei Tipps.** Mit
Eingang fehlen Titel und Ortswahl; darunter steht „Landet in: Projekt ›
Topic · ändern“ (`quick-note-inbox`) — „ändern“ zeigt die Ortswahl für
dieses eine Mal, „zurück zum Eingang“ nimmt sie wieder weg. Der Umschalter
Notiz | Aufgabe bleibt (Aufgaben landen in der Sammel-Notiz „Aufgaben“ des
Eingangs).

- Titel automatisch: erste Zeile (`titleFromText`); ist der Text genau eine
  Adresse, greift die Link-Logik samt [Titelwahl](links.md#titelwahl).
- **„Wofür?“** (optional, eine Zeile, höchstens 200 Zeichen; die
  Beschriftung steht als Vorsatz im Feld und bleibt beim Tippen sichtbar —
  ein bloßer Platzhalter verschwand, eine Zeile darüber kostete am Handy
  Höhe; der Platzhalter ist ein Beispiel, der zugängliche Name „Wofür?
  (optional)“): bei einer
  Notiz als erste Zeile `Wofür: …` (der Titel kommt weiter aus dem Text,
  `captureNote`), bei einem Link als Beschreibung. Bewusst kein eigenes Feld
  (Stichworte als Feld kommen aus einem anderen Paket).
- Rückmeldung über den Toast (`components/ui/toast.tsx`, jetzt mit
  optionalem Verweis neben der Aktion): „Gesichert in „…“ · Öffnen ·
  Rückgängig“, das Feld ist leer. Am Rechner springt der Fokus zurück ins
  Feld; mit dem Finger nicht (sonst spränge die Tastatur über die Meldung).
- **„Ähnlich: …“**: Sobald die neue Notiz bzw. der Link indexiert ist,
  erscheint unter dem Feld ggf. „Ähnlich: <Titel> (+2)“ — gegen Doppeltes,
  ohne das Sichern aufzuhalten ([aehnliches.md](aehnliches.md)). Gilt auch
  ohne Eingang.
- **Rückgängig** (`undoCapture`): löscht genau das eben Angelegte über
  `deleteNote`/`deleteBookmark`/`deleteFile` — nur eigenes (`createdById`),
  höchstens 30 Minuten alt, Notiz/Datei nur unbearbeitet (Version 1).
  Aufgaben haben kein Rückgängig (die Zeile steht in einer Sammel-Notiz).

## Teilen mit Eingang

`POST /api/teilen` legt wie bisher zuerst in die Zwischenablage
(`stageShare`). Mit Eingang und **`Sec-Fetch-Site: none`** (vom Browser
selbst ausgelöst — so startet das Teilen-Ziel; `same-origin` ebenfalls)
übernimmt `shareToInbox` sofort über `shareToPlace` (Adresse → Link mit
Titelwahl, Text → Notiz, Dateien → Dateien in der Wurzel des Orts) und
leitet auf **`/teilen/gesichert?e=n:<id>…`**: „Gesichert in „…““, Einträge,
**Öffnen**, **Fertig**, **Woanders ablegen** (Ortswahl → `moveCaptures`
über `moveNote`/`moveBookmark`/`moveFile`, EDITOR an beiden Orten). War die
Adresse dort schon gespeichert: „schon gespeichert“, nichts doppelt, kein
Verschieben. Die Seite lädt die Einträge mit Leserecht; fremde Ids fallen
still weg.

**Rückfall:** Scheitert das direkte Sichern (Recht, Kontingent, Fehler),
bleibt die Zwischenablage stehen (schon Übernommenes ist vermerkt),
`directError` steht in `meta.json`, und es geht wie bisher auf
`/teilen/<id>` mit Hinweis oben. Ohne Eingang, mit ungültigem Eingang oder
ohne passende Kopfzeile: unverändert die Bestätigungsseite. Ohne Sitzung:
unverändert Anmeldung, nichts gespeichert.

**Sicherheit (CSRF):** Bisher speicherte der POST nichts Dauerhaftes, weil
ihn auch ein fremdes Formular senden könnte. Für das direkte Sichern gilt
jetzt zusätzlich die Fetch-Metadaten-Kopfzeile: Ein fremdes Formular trägt
`cross-site` bzw. `same-site` und landet auf der Bestätigungsseite; ohne
Kopfzeile ebenso. Dazu bleiben SameSite=Lax (der Browser schickt das
Sitzungs-Cookie bei fremden POSTs gar nicht), Bindung an Sitzung, Grenzen
und Anfragegrenze `upload`. Schlimmstenfalls (Lax umgangen **und**
Kopfzeile gefälscht — nicht möglich, Browser setzen sie selbst) landete
untergeschobener Text im eigenen Eingang, nie anderswo.

## Diktieren

Ersetzt seit dem 23.12.2026 die frühere **Sprachnotiz** (Aufnahme als
Audiodatei → Transkription auf dem Server → Notiz im Hintergrund).
Rückmeldung des Eigentümers: dauerte zu lange, kein Text beim Sprechen,
nichts vor dem Sichern korrigierbar, Erkennung schlecht, Audiodatei
unnötig. Entscheidung: **Live-Diktat im Browser statt, nicht zusätzlich** —
der Text läuft beim Sprechen ins Feld, danach korrigieren und „Sichern“.
Dem Eigentümer ist bekannt und recht, dass die Sprache dabei an den
Erkennungsdienst des Browsers geht (bei Chrome: Google), nicht an den
eigenen Server.

- **Knopf „Diktieren“** (Mikrofon + Wort, ≥ 44 px, neben dem Textfeld, auch
  zugeklappt) in **beiden Arten** (Notiz und Aufgabe), **mit und ohne
  Eingang**, unabhängig von einer eingerichteten Transkription. Er
  erscheint nur, wo der Browser `SpeechRecognition` bzw.
  `webkitSpeechRecognition` kennt — geprüft per `useSyncExternalStore`
  erst im Browser, das Server-HTML hat nie einen Knopf (keine
  Hydration-Abweichung). Firefox u. a.: kein Knopf; die Hilfe verweist aufs
  Mikrofon der Bildschirmtastatur.
- **Keine Tastatur:** Der Knopf nimmt dem Feld den Fokus und fokussiert es
  nie selbst; die Bildschirmtastatur springt nicht auf (bzw. geht zu).
  Beim `pointerdown` merkt er sich, ob die Person im Feld war: dann wird an
  ihrem Cursor eingefügt, sonst am Ende.
- **Erkennung** (`components/overview/dictation.tsx`): `lang` aus `<html
  lang>` („de“ → „de-DE“), `interimResults` an, `continuous` am Rechner an,
  **auf Android aus** (dort fehlerhaft: kumulative bzw. doppelte
  Ergebnisse). Android beendet jede Sitzung nach einer Sprechpause; solange
  niemand „Stopp“ getippt hat, startet `onend` eine neue. Nach drei
  Sitzungen hintereinander ohne ein Wort ist Schluss („Nichts verstanden“),
  sonst piepte Android endlos. App im Hintergrund → Stopp.
- **Zusammenführen** (`lib/capture/dictation.ts`, rein, getestet): Der Text
  der laufenden Sitzung ist ein Abschnitt an der Einfügestelle und wird bei
  jedem Ergebnis ganz neu eingesetzt — Zwischenstände werden ersetzt, nicht
  angehängt. Ergebnisse je Index, verarbeitet ab `resultIndex`; ein
  zweimal gemeldetes Endergebnis überschreibt sich selbst.
  Android-Eigenheiten: `isFinal` mit `confidence` 0 gilt als Zwischenstand;
  benachbarte Ergebnisse, deren eines das andere wortweise fortsetzt (oder
  gleich ist), werden zusammengefasst (Preis: dasselbe Wort zweimal direkt
  hintereinander steht nur einmal da). Sitzungsende macht den Abschnitt
  endgültig, auch einen letzten Zwischenstand (lieber korrigierbar als
  verloren). Satzanfang (leer, nach `.!?…` oder Zeilenumbruch) groß,
  davor ein Leerzeichen wenn nötig, danach eines, wenn direkt ein Wort
  folgt. Aufgabe: auf 500 Zeichen gekürzt.
- **Von Hand bearbeiten während des Diktats** ist erlaubt: Der Text der
  Person gilt, alles bis dahin Gemeldete der Sitzung wird nicht mehr
  angefasst (`floor`), Neues kommt an ihren Cursor. Ein eben noch
  vorläufiges Wort bleibt dann so stehen, wie es war — entschieden statt
  „nur anhängen“, weil Korrigieren beim Sprechen der Wunsch war und so
  nichts überschrieben wird.
- **Zustände:** „Diktat läuft · startet … / hört zu / erkennt …“ (erkennt =
  im Feld steht noch Vorläufiges) mit „Stopp“. Meldungen: keine Erlaubnis
  (`not-allowed`, `service-not-allowed`), kein Mikrofon (`audio-capture`),
  Dienst nicht erreichbar (`network`), Sprache nicht unterstützt, nichts
  verstanden, sonst „ließ sich nicht fortsetzen“ — jeweils mit Hilfe-Link
  (`diktieren`). `aborted` ist kein Fehler.
- **Gesichert wird nur mit „Sichern“/„Notiz anlegen“/„Aufgabe anlegen“**
  über den normalen Weg (`quickNoteAction`); Nach „Stopp“ bleibt der Text im
  Feld. Absenden und der Umschalter Notiz | Aufgabe beenden ein laufendes
  Diktat.
- **Datenschutz:** Die Sprache verarbeitet der Erkennungsdienst des
  Browsers (bei Chrome: Google); die App selbst bekommt nur Text und
  speichert keine Aufnahme. Genannt in der Hilfe, in
  [sicherheit.md](sicherheit.md) und auf der Datenschutzseite (Empfänger,
  `lib/legal/text.ts`, immer — es gibt keinen Schalter des Betreibers).
- **Permissions-Policy** bleibt `microphone=(self)` (die Erkennung braucht
  das Mikrofon); **CSP unverändert** — der Browser spricht selbst mit
  seinem Dienst, `connect-src` braucht keine Freigabe.

**Was von der Sprachnotiz bleibt** (bewusst):

- Bestandsdateien im Ordner „Sprachnotizen“ und die Notizen daraus bleiben
  unangetastet; der Eingangs-Status behandelt eine Aufnahme dort mit
  verweisender Notiz weiter als Hilfsdatei (unten, „Grenzfälle“).
- Der Dauer-Fix der Transkription für Aufnahmen ohne Längenangabe
  ([transkription.md](transkription.md)).
- **Auslauf des Jobs `capture.voicenote`:** Ohne Handler holte der Worker
  einen Rest-Job dieses Typs nie ab (`claimJobs` fragt nur bekannte Typen) —
  er bliebe für immer „wartend“. Deshalb gibt es bis auf Weiteres einen
  Handler, der solche Jobs **ohne Wiederholung verwirft** (Log-Zeile
  „Auslauf“). Verwerfen statt Ausführen, damit der ganze alte Weg
  (`backgroundActorOf`, Wecken aus dem Transkriptionslauf, Notiz-Aufbau)
  jetzt wegfallen konnte: Die Aufnahme bleibt als Datei, ihr Transkript an
  der Datei, „Als Notiz übernehmen“ geht weiter, und der Eingang zeigt sie
  bis dahin als neu — nichts geht verloren. Der Handler kann weg, sobald
  in keiner Instanz mehr ein solcher Job wartet, frühestens mit dem ersten
  Release ab Februar 2027 (die alten Jobs gaben nach 48 h ohnehin auf).

## Eingang durchsehen

Wunsch einer Anwenderin vom 22.12.2026: „‚Im Eingang‘ und ‚einsortiert‘
unterscheiden … dann kann ein Assistent nur Neues durchsehen, statt jedes
Mal alles zu lesen.“ Code: `lib/inbox/service.ts`, Oberfläche
`components/inbox/inbox-parts.tsx`, Actions
`app/(app)/projekte/inbox-actions.ts`, MCP `mcp/tools/inbox.ts`.

**Begriffe**

- **Eingang** = ein Ort (Projekt direkt oder Topic), den mindestens eine
  nicht gesperrte Person als Schnelleingang eingestellt hat
  (`inboxPlaces`). Ob diese Person dort noch schreiben darf, entscheidet
  nur ihr eigener Schnelleingang; für den Status zählt, dass jemand den Ort
  als Eingang führt.
- **Neu** = liegt im Eingang, `inboxReviewedAt` leer. **Gesichtet** =
  Vermerk gesetzt. Der Status gehört zum **Eintrag**, nicht zur Person: Sie
  selbst, ein Mitglied und ihr KI-Assistent sehen denselben Stand.
- **Einsortiert** = an einen anderen Ort verschoben. Er liegt dann nicht
  mehr im Eingang und hat keinen Status; `moveNote`, `moveBookmark`,
  `moveDiagram`, `moveFile` (nur bei Ortswechsel, nicht beim Ordnerwechsel) und damit auch
  „Woanders ablegen“, `move_item` und `move_items` leeren den Vermerk.
  Kommt er zurück, ist er wieder neu (er soll dann ja wieder durchgesehen
  werden).
- **Bestand:** Was vor der Einführung schon im Eingang lag, gilt als neu
  (kein Backfill in den Migrationen, auch nicht für Grafiken) — einmal durchgehen oder „Alles
  bisherige als gesichtet markieren“.

**Datenmodell:** je zwei Spalten `inboxReviewedAt`, `inboxReviewedById` an
`Note`, `Bookmark`, `FileEntry` (Migration
`20270105100000_eingang_gesichtet`) und `Diagram`
(`20270110100000_eingang_grafiken`), rein ergänzend. Abweichend von der
Alternative „eigene Tabelle wie SourceTag“: Die Zeile trägt ihren Ort
schon selbst (Rechtefilter ohne zweite Ortsspalte), Löschen nimmt den
Vermerk ohne Aufräumen mit, und Verschieben ist eine Zeile im
vorhandenen Update — eine eigene Tabelle hätte Haken in
`moveIndex`/`removeIndex` (lib/rag) und ein Aufräumen gebraucht.
`inboxReviewedById` ohne Fremdschlüssel, nur zur Anzeige (Wahrheit:
AuditLog). Der Export liest mit festen Feldlisten und enthält den Status
**nicht** (Arbeitszustand); die GitHub-Sicherung nutzt den Export.

**Grenzfälle**

- **Ort wird Eingang:** Ab dann ist alles dort ohne Vermerk neu.
  **Ist es nicht mehr** (Eingang geleert, Person gesperrt): Status
  unsichtbar und nicht abfragbar, die Vermerke bleiben liegen und gelten
  wieder, wenn der Ort erneut Eingang wird.
- **Bearbeiten** lässt den Vermerk stehen (gesichtet bleibt gesichtet).
- **Hilfsdateien** haben keinen Status, zählen nicht und lassen sich nicht
  markieren (`NOT_IN_INBOX`): Dateien in „Notizen-Anhänge“ und
  „E-Mail-Anhänge“ (samt Unterordnern) und Aufnahmen der früheren
  Sprachnotiz unter „Sprachnotizen“, auf die schon eine Notiz verweist
  (`NoteReference`) — die Notiz ist der eigentliche Eintrag. Neue
  Aufnahmen entstehen dort nicht mehr; die Regel gilt dem Bestand. Eine
  Aufnahme ohne Notiz ist neu.
- **Archiv:** Status sichtbar, Markieren gesperrt (`ArchivedProjectError`).
- **Grafiken** haben denselben Status, obwohl der Schnelleingang keine
  anlegt: Wer im Eingang zeichnet oder eine Grafik dorthin verschiebt, sieht
  sie als neu. Einzeln archivieren lassen sie sich nicht.

**Regeln und Rechte** (alles über `lib/access`): Status lesen mit Leserecht
am Ort; markieren (`markInbox`, höchstens 100 je Vorgang, je Eintrag für
sich) und „wieder neu“ mit EDITOR, im Archiv gesperrt; „Alles bisherige“
(`markAllInboxReviewed`) nur im **eigenen** Eingang mit EDITOR, nur
Einträge, die vor dem Zeitpunkt angelegt wurden. Keine Inhaltsversion,
`updatedAt` bleibt (Raw-SQL; Prisma setzte `@updatedAt` sonst neu). Audit
`inbox.reviewed`, `inbox.unreviewed` (je Eintrag, `bulk: true` bei
mehreren), `inbox.reviewAll` (ein Eintrag mit Zahlen). Einzel- und
Sammel-Markieren schicken `note.updated`/`bookmark.updated`/`file.updated`/`diagram.updated`
mit unveränderter Version, damit offene Listen neu laden; „Alles
bisherige“ schickt keine (bei Tausenden zu viele), die auslösende Seite
lädt neu. Abgelehnte Einträge nennen nur Id und Grund, nie einen Titel.

**Oberfläche** (nur an Orten, die Eingang sind — sonst unverändert):

- Listen Notizen, Links, Dateien: dezentes Etikett „neu“ (Text, keine
  Farbe allein) und darüber „Neu (n) | Alle“ als Links (`?eingang=neu`,
  ohne JavaScript nutzbar, Tippflächen 44 px am Handy; Standard „Alle“).
  Dateien: „Neu“ zeigt die neuen Dateien aller Ordner flach mit Ordner.
  Grafiken: ebenso, das Etikett steht auf der Karte neben der Art.
- Auswahlmodus: zweite Aktion „Als gesichtet markieren“
  ([oberflaeche.md](oberflaeche.md#auswahlmodus)).
- Detailseiten: unter „Mehr“ Abschnitt „Eingang“ mit „Als gesichtet
  markieren“ bzw. „Wieder als neu“ (nur mit Bearbeitungsrecht). Die Seite
  einer Grafik hat „Mehr“ nur dafür, also nur am Eingang; derselbe Abschnitt
  steht auf der Karte unter „Bearbeiten“.
- **Kein Zähler auf der Übersicht** (die Anwenderin will keine roten
  Zahlen). In Einstellungen → Schnelleingang: „n neue Einträge im
  Eingang: x Notizen · y Links“ mit Links auf die gefilterten Listen und
  „Alles bisherige als gesichtet markieren“ (mit Rückfrage).
- **Notizen-Ansicht `/notizen`** (drei Spalten): dasselbe Etikett hinter dem
  Titel, auch in der Liste aller Orte (der Status gehört zum Eintrag); an
  einem Eingang „Neu (n) | Alle“ über der Liste (`?eingang=neu`, ohne Wirkung
  an anderen Orten). Status je Seite in einer Sammelabfrage
  (`inboxStatesOf`, auch über mehrere Projekte).

**MCP:** `list_inbox` und `mark_inbox_reviewed`, `inbox` in `list_notes`,
`list_links`, `list_files`, `list_diagrams` ([mcp.md](mcp.md)). Ein Assistent geht so vor:
`list_inbox` (nur Neues) → lesen → auf Wunsch der Person einsortieren
(`move_items` mit Vorschau) oder `mark_inbox_reviewed`.

## Installierte App

Verknüpfungen (`app/manifest.ts`): **Neu** (`/?schnellnotiz=1`) und
**Diktieren** (früher „Sprachnotiz“, Adresse unverändert
`/?schnellnotiz=1&sprache=1`, damit angeheftete Verknüpfungen weiter
gehen): Schnelleingabe offen, Textfeld **ohne** Fokus (sonst spränge die
Tastatur über den Knopf), Knopf „Diktieren“ hervorgehoben mit Hinweis
„Tippe auf Diktieren und sprich“. **Kein automatischer Start:** Das Öffnen
über eine Verknüpfung ist keine Nutzergeste in der neuen Seite (die
Aktivierung wird über Navigationen nicht mitgenommen), und ob Chrome
`start()` ohne Geste zulässt, ist je Version und Gerät verschieden — ein
Start, der mal geht und mal still scheitert, wäre schlechter als ein
deutlicher Knopf.

## Rechte

Ausschließlich `lib/access` über die vorhandenen Dienste: Eingang lesen und
setzen (`requireContentRole` EDITOR), Anlegen (`createNote`,
`createBookmark`, `createFile`, `createTask`), Rückgängig (`delete*`),
Woanders ablegen (`move*`). Diktieren braucht keine Rechte-Regel: Es
schreibt nur ins Feld, gesichert wird über dieselben Dienste wie getippter
Text. Keine neue Regel.

## Tests

`tests/db/inbox.db.test.ts` (Eingang durchsehen: neu/gesichtet ohne
Version, Audit, Bearbeiten, wieder neu; Rechte EDITOR/VIEWER/Fremde/Archiv,
außerhalb eines Eingangs; Verschieben heraus und zurück, Ordnerwechsel,
`moveMany`, Löschen; Ort wird/ist nicht mehr Eingang, zweite Person,
gesperrte Person; Hilfsdateien; „Alles bisherige“; Listenfilter; Status über mehrere Projekte; Grafiken samt MCP; Export;
MCP mit Lese- und Schreib-Key im Topic-Scope ohne fremde Titel),
`tests/misc/inbox-text.test.ts` (Rückmeldung des Auswahlmodus),
`tests/db/capture.db.test.ts` (Einstellung: Rechte, API-Key, Rechteverlust,
Archiv, gelöschtes Topic; Schnelleingabe ohne Titel mit „Wofür“;
Rückgängig; Teilen direkt: Text, Adresse, Datei, Woanders ablegen, Rückfall
ohne Recht; Auslauf: alter Job `capture.voicenote` wird verworfen, Datei
bleibt, keine Notiz), `tests/misc/dictation.test.ts` (Diktat aus
aufgezeichneten Ereignisfolgen: Zwischenstände ersetzt, mehrere
Endergebnisse am Rechner, doppeltes Endergebnis, `confidence` 0,
kumulative Ergebnisse, Neustart nach Pause, Sitzung nur mit
Zwischenstand, Cursor mitten im Text, Großschreibung, Leerzeichen,
Höchstlänge, Handbearbeitung währenddessen, Fehlercodes),
`tests/misc/capture.test.ts` (Kurzformen, „Wofür“, Permissions-Policy),
`tests/misc/pwa.test.ts` (Verknüpfungen samt Namen),
`tests/misc/legal.test.ts` (Empfänger Spracherkennung),
`e2e/schnelleingang.spec.ts` (Handy-Profil: zwei Tipps, Rückgängig,
ändern, Teilen direkt/Rückfall, Archiv), `e2e/diktieren.spec.ts`
(Handy-Profil mit Attrappe der Web Speech API: live ins Feld, Fokus weg,
doppelte Endergebnisse, Neustart nach Pause, Stopp ohne Sichern, dann
Sichern; Fehler keine Erlaubnis/kein Netz/nichts verstanden; Verknüpfung
ohne Autostart; Aufgabe; ohne API kein Knopf; `@pflicht`),
`e2e/eingang-durchsehen.spec.ts` (Handy: „neu“, „Neu | Alle“, Markieren
einzeln und per Auswahl, Einstellungen „Alles bisherige“; Desktop; Notizen-Ansicht mit Auswahlmodus; Grafiken).

**Nur auf echtem Gerät prüfbar:** ob Android-Chrome beim Teilen-Ziel
wirklich `Sec-Fetch-Site: none` schickt (sonst greift still der Rückfall
auf die Bestätigungsseite); beim Diktieren das tatsächliche Verhalten der
Erkennung auf Android (Ereignisfolgen, Neustart nach Pausen, Signalton,
Erlaubnis in der installierten App, ob die Tastatur wirklich zu bleibt),
die Erkennungsqualität und die Verknüpfung „Diktieren“ vom
Startbildschirm.
