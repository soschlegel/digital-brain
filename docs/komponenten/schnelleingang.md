# Schnelleingang (fester Eingang, Teilen ohne Rückfrage, Sprachnotiz)

**Zweck:** Ein Gedanke soll in höchstens zwei Fingertipps gesichert sein —
ohne Titel- und Ortsabfrage (Wunsch einer Anwenderin vom 22.12.2026: „ein
fester Eingang je Nutzer, Teilen, ein Textfeld und ein Mikrofonknopf führen
dorthin“). Einsortiert wird später. Ohne Einstellung bleibt alles wie
bisher.

Code: `lib/capture/` (`settings.ts` Eingang, `service.ts` „Wofür“,
Rückgängig, Woanders ablegen, `share.ts` Teilen direkt, `voice.ts`
Sprachnotiz, `voice-wake.ts` Wecken aus der Transkription,
`voice-limits.ts` Grenzen auch im Browser), Seite
`app/(app)/einstellungen/eingang/`, Bestätigung
`app/(app)/teilen/gesichert/`, Oberfläche `components/overview/quick-note.tsx`
und `voice-recorder.tsx`, Job `capture.voicenote` (`worker/handlers/capture.ts`).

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

## Sprachnotiz

- **Knopf** (Mikrofon neben dem Textfeld, auch zugeklappt) nur mit Eingang,
  Art „Notiz“, Ziel = Eingang und **eingerichteter Transkription am
  Eingang** (`captureVoiceAvailable`: `placeWay` + `setupProblem` — genau die
  Prüfung von „Transkribieren“; ein gerade nicht erreichbarer Endpunkt zählt
  als eingerichtet, der Auftrag wartet dann). Sonst kein Knopf, und die
  Einstellungsseite sagt, dass Sprachnotizen eine Transkription brauchen.
- **Aufnahme** im Browser (`MediaRecorder`, WebM/Opus, sonst MP4 bzw. Ogg):
  Erlaubnis des Browsers, Zustand „Aufnahme läuft · 0:12 · Stopp ·
  Abbrechen“, höchstens 5 Minuten (hält dann selbst an), unter 1 s
  verworfen. Meldungen: keine Erlaubnis, kein Mikrofon, Mikrofon belegt,
  Browser kann nicht aufnehmen. Nichts verlässt das Gerät vor „Stopp“.
- **Ablage** über den normalen Upload (`PUT /api/files`, Größe/Rechte dort)
  als „Sprachnotiz JJJJ-MM-TT HH-MM-SS.weba“ (bzw. `.m4a`/`.ogg`, alle als
  Audio bekannt) im Ordner „Sprachnotizen“ des Eingangs. Danach
  `startVoiceNoteAction` → `startVoiceNote`: nur eigene Audiodatei,
  `requestTranscription` (vorhandener Weg: Rechte, Anfragegrenze, Weg am
  Ort, eigene Worker-Bahn) und Job `capture.voicenote` (dedupe je
  Datei-Version).
- **Folge-Job** `capture.voicenote` (allgemeine Bahn): Transkript noch offen
  → `JobDeferredError` (kein Versuch verbraucht, Rückfall jede Minute);
  `runTranscriptionJob` weckt ihn bei DONE/FAILED sofort (`wakeVoiceNote`).
  Fertig → Notiz am Ort der Datei im Namen der Person
  (`backgroundActorOf` in `lib/access`, dann `createNote` mit
  Rechteprüfung): Titel aus den ersten Worten (≤ 60 Zeichen), Inhalt
  `Wofür: …`, Absätze des Transkripts (Markdown entschärft), Fußzeile mit
  Verweis auf die Aufnahme und Herkunft ohne Datum (ein Datum würde sonst
  als Termin erkannt). Gescheitert oder keine Sprache → Notiz „Sprachnotiz
  <Datum>“ mit Hinweis und Verweis. Abgebrochen, Datei gelöscht, Recht
  verloren, Person gesperrt oder nach 48 h → nichts. Die Audiodatei bleibt.
- **Dauer unbekannt** (Browser-WebM hat keine Längenangabe): Der Server-Weg
  der Transkription rechnet dann mit 30 Minuten statt die Umwandlung nach
  60 s abzuschneiden; der Endpunkt-Weg nimmt einen Abschnitt bis zur
  Abschnittslänge (≥ 5 min bei Standardgrenzen).
- **Permissions-Policy:** `microphone=(self)` statt `microphone=()` — nur
  die eigene Herkunft, keine eingebetteten Fremdseiten; Kamera bleibt
  gesperrt. CSP unverändert (`media-src 'self' blob:` gab es schon; eine
  Vorschau gibt es nicht).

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
  `moveFile` (nur bei Ortswechsel, nicht beim Ordnerwechsel) und damit auch
  „Woanders ablegen“, `move_item` und `move_items` leeren den Vermerk.
  Kommt er zurück, ist er wieder neu (er soll dann ja wieder durchgesehen
  werden).
- **Bestand:** Was vor der Einführung schon im Eingang lag, gilt als neu
  (kein Backfill in der Migration) — einmal durchgehen oder „Alles
  bisherige als gesichtet markieren“.

**Datenmodell:** je zwei Spalten `inboxReviewedAt`, `inboxReviewedById` an
`Note`, `Bookmark`, `FileEntry` (Migration
`20270105100000_eingang_gesichtet`, rein ergänzend). Abweichend von der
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
  „E-Mail-Anhänge“ (samt Unterordnern) und Aufnahmen unter
  „Sprachnotizen“, auf die schon eine Notiz verweist (`NoteReference`) —
  die Notiz aus der Sprachnotiz ist der eigentliche Eintrag. Eine
  Aufnahme, deren Notiz noch fehlt (Transkription läuft), ist kurz neu.
- **Archiv:** Status sichtbar, Markieren gesperrt (`ArchivedProjectError`).
- Grafiken haben keinen Status (der Schnelleingang legt keine an).

**Regeln und Rechte** (alles über `lib/access`): Status lesen mit Leserecht
am Ort; markieren (`markInbox`, höchstens 100 je Vorgang, je Eintrag für
sich) und „wieder neu“ mit EDITOR, im Archiv gesperrt; „Alles bisherige“
(`markAllInboxReviewed`) nur im **eigenen** Eingang mit EDITOR, nur
Einträge, die vor dem Zeitpunkt angelegt wurden. Keine Inhaltsversion,
`updatedAt` bleibt (Raw-SQL; Prisma setzte `@updatedAt` sonst neu). Audit
`inbox.reviewed`, `inbox.unreviewed` (je Eintrag, `bulk: true` bei
mehreren), `inbox.reviewAll` (ein Eintrag mit Zahlen). Einzel- und
Sammel-Markieren schicken `note.updated`/`bookmark.updated`/`file.updated`
mit unveränderter Version, damit offene Listen neu laden; „Alles
bisherige“ schickt keine (bei Tausenden zu viele), die auslösende Seite
lädt neu. Abgelehnte Einträge nennen nur Id und Grund, nie einen Titel.

**Oberfläche** (nur an Orten, die Eingang sind — sonst unverändert):

- Listen Notizen, Links, Dateien: dezentes Etikett „neu“ (Text, keine
  Farbe allein) und darüber „Neu (n) | Alle“ als Links (`?eingang=neu`,
  ohne JavaScript nutzbar, Tippflächen 44 px am Handy; Standard „Alle“).
  Dateien: „Neu“ zeigt die neuen Dateien aller Ordner flach mit Ordner.
- Auswahlmodus: zweite Aktion „Als gesichtet markieren“
  ([oberflaeche.md](oberflaeche.md#auswahlmodus)).
- Detailseiten: unter „Mehr“ Abschnitt „Eingang“ mit „Als gesichtet
  markieren“ bzw. „Wieder als neu“ (nur mit Bearbeitungsrecht).
- **Kein Zähler auf der Übersicht** (die Anwenderin will keine roten
  Zahlen). In Einstellungen → Schnelleingang: „n neue Einträge im
  Eingang: x Notizen · y Links“ mit Links auf die gefilterten Listen und
  „Alles bisherige als gesichtet markieren“ (mit Rückfrage).
- Nicht in der Notizen-Ansicht `/notizen` (drei Spalten) — dort fehlt
  der Status bewusst; durchgesehen wird in den Listen des Orts.

**MCP:** `list_inbox` und `mark_inbox_reviewed`, `inbox` in `list_notes`,
`list_links`, `list_files` ([mcp.md](mcp.md)). Ein Assistent geht so vor:
`list_inbox` (nur Neues) → lesen → auf Wunsch der Person einsortieren
(`move_items` mit Vorschau) oder `mark_inbox_reviewed`.

## Installierte App

Verknüpfungen (`app/manifest.ts`): **Neu** (`/?schnellnotiz=1`) und
**Sprachnotiz** (`/?schnellnotiz=1&sprache=1` — nimmt gleich auf, wenn am
Eingang Sprachnotizen gehen; sonst wie „Neu“).

## Rechte

Ausschließlich `lib/access` über die vorhandenen Dienste: Eingang lesen und
setzen (`requireContentRole` EDITOR), Anlegen (`createNote`,
`createBookmark`, `createFile`, `createTask`), Rückgängig (`delete*`),
Woanders ablegen (`move*`), Transkription (`requestTranscription`), Notiz
aus der Sprachnotiz (`backgroundActorOf` + `createNote`). Keine neue Regel.

## Tests

`tests/db/inbox.db.test.ts` (Eingang durchsehen: neu/gesichtet ohne
Version, Audit, Bearbeiten, wieder neu; Rechte EDITOR/VIEWER/Fremde/Archiv,
außerhalb eines Eingangs; Verschieben heraus und zurück, Ordnerwechsel,
`moveMany`, Löschen; Ort wird/ist nicht mehr Eingang, zweite Person,
gesperrte Person; Hilfsdateien; „Alles bisherige“; Listenfilter; Export;
MCP mit Lese- und Schreib-Key im Topic-Scope ohne fremde Titel),
`tests/misc/inbox-text.test.ts` (Rückmeldung des Auswahlmodus),
`tests/db/capture.db.test.ts` (Einstellung: Rechte, API-Key, Rechteverlust,
Archiv, gelöschtes Topic; Schnelleingabe ohne Titel mit „Wofür“;
Rückgängig; Teilen direkt: Text, Adresse, Datei, Woanders ablegen, Rückfall
ohne Recht; Sprachnotiz-Kette mit Schein-Programmen bis zur Notiz, Wecken,
Fehlschlag, fremde Datei), `tests/misc/capture.test.ts` (Kurzformen,
„Wofür“, Dateinamen, Notiz-Text, Permissions-Policy),
`tests/misc/pwa.test.ts` (Verknüpfungen), `e2e/schnelleingang.spec.ts`
(Handy-Profil: zwei Tipps, Rückgängig, ändern, Teilen direkt/Rückfall,
Archiv; `@pflicht`: Sprachnotiz mit Schein-Mikrofon),
`e2e/eingang-durchsehen.spec.ts` (Handy: „neu“, „Neu | Alle“, Markieren
einzeln und per Auswahl, Einstellungen „Alles bisherige“; Desktop).

**Nur auf echtem Gerät prüfbar:** ob Android-Chrome beim Teilen-Ziel
wirklich `Sec-Fetch-Site: none` schickt (sonst greift still der Rückfall
auf die Bestätigungsseite), Mikrofon-Erlaubnis in der installierten App,
Aufnahmeformat von Safari/iOS (`audio/mp4`), Verknüpfung „Sprachnotiz“ vom
Startbildschirm.
