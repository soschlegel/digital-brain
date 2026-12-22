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

`tests/db/capture.db.test.ts` (Einstellung: Rechte, API-Key, Rechteverlust,
Archiv, gelöschtes Topic; Schnelleingabe ohne Titel mit „Wofür“;
Rückgängig; Teilen direkt: Text, Adresse, Datei, Woanders ablegen, Rückfall
ohne Recht; Sprachnotiz-Kette mit Schein-Programmen bis zur Notiz, Wecken,
Fehlschlag, fremde Datei), `tests/misc/capture.test.ts` (Kurzformen,
„Wofür“, Dateinamen, Notiz-Text, Permissions-Policy),
`tests/misc/pwa.test.ts` (Verknüpfungen), `e2e/schnelleingang.spec.ts`
(Handy-Profil: zwei Tipps, Rückgängig, ändern, Teilen direkt/Rückfall,
Archiv; `@pflicht`: Sprachnotiz mit Schein-Mikrofon).

**Nur auf echtem Gerät prüfbar:** ob Android-Chrome beim Teilen-Ziel
wirklich `Sec-Fetch-Site: none` schickt (sonst greift still der Rückfall
auf die Bestätigungsseite), Mikrofon-Erlaubnis in der installierten App,
Aufnahmeformat von Safari/iOS (`audio/mp4`), Verknüpfung „Sprachnotiz“ vom
Startbildschirm.
