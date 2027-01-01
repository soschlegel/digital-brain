# Transkription von Audio und Video

**Zweck:** Audio- und Videodateien abspielen und in Text umwandeln. Das
Transkript hängt an der Datei-Version, ist durchsuchbar (Treffer springen
zur Stelle im Player), lässt sich als Notiz übernehmen und speist die
KI-Kurzfassung (Issue #95). Entscheidung des Eigentümers: **beides** —
über einen KI-Endpunkt, wenn einer zugewiesen und erreichbar ist, sonst
direkt auf dem Server.

Code: `lib/transcription/` (rein: `format.ts`, `parse.ts`, `rules.ts`;
Prozesse: `tools.ts`, Programme vorhanden? `availability.ts`; Endpunkt: `endpoint.ts`; Modelle: `models.ts`,
`model-job.ts`; Einstellungen: `settings.ts`, `config.ts`; Dienst:
`service.ts`; Lauf: `run.ts`), Worker `worker/handlers/transcription.ts`,
Oberfläche `components/transcription/`.

## Datenmodell (Migration `20261223100000_transkription`, rein ergänzend)

- **Transcript** je `FileVersion` (eindeutig, Kaskade mit Datei und
  Version): Zustand `QUEUED | RUNNING | WAITING | DONE | FAILED | CANCELED`,
  Text, Abschnitte `[{ start, end, text }]` (Sekunden, JSON), Sprache,
  Herkunft `ENDPOINT | LOCAL` mit Endpunkt-Id/-Name (Stand bei Erzeugung)
  und Modell, Dauer, Fortschritt, Fehlertext, Zeitpunkte, wer angestoßen hat.
- **LlmEndpoint**: `supportsTranscription`, `transcriptionModel` (leer =
  `model`), `transcriptionMaxMb` (Standard 24).
- **LlmAssignment**: `transcribe` (Funktion am Ort), `transcriptionMode`
  (`ENDPOINT_THEN_LOCAL` Vorgabe, `ENDPOINT_ONLY`, `LOCAL_ONLY`),
  `autoTranscribe`. Vererbung wie die übrigen Felder: Eine Topic-Zeile
  ersetzt die des Projekts ganz ([llm.md](llm.md)).
- **InstanceSetting** `transcription.local` (`enabled`, `model`,
  `language`; Standard aus, `base`, `de`) und `transcription.model.<name>`
  (Zustand des Modellabrufs).

## Welcher Weg (`rules.ts`, rein)

1. Wirkt am Ort ein Endpunkt mit Fähigkeit und ist `transcribe` an (nur
   `OPENAI_COMPATIBLE`), geht die Tonspur dorthin — außer bei „nur Server“.
2. Sonst der Server, wenn eingeschaltet, Programme vorhanden und das Modell
   geladen — außer bei „nur Endpunkt“.
3. Endpunkt nicht erreichbar: bei „Endpunkt, sonst Server“ übernimmt der
   Server, sonst wartet der Auftrag (`JobDeferredError`, Zustand `WAITING`,
   kein Versuch verbraucht; `markEndpointOk` stellt wartende
   `transcription.run` wieder fällig).
4. Sonst „nicht eingerichtet“ mit Erklärung (`setupProblem`).

Datenschutz-Zusage wie bei den Kurzfassungen: Unmittelbar vor dem Senden
jedes Abschnitts prüft der Lauf, dass genau dieser Endpunkt noch am Ort
wirkt; sonst bricht er mit Meldung ab.

## Ablauf (`run.ts`, Job `transcription.run`)

ffprobe (Dauer, Tonspur vorhanden?, Obergrenze `TRANSCRIPTION_MAX_HOURS`)
→ Weg A oder B → speichern (nur, wenn nicht inzwischen abgebrochen) →
`requestIndex("FILE")` und ggf. `requestSummary` (nur für die aktuelle
Version) → Ereignis `transcript.updated`.

- **Weg A, Endpunkt** (`endpoint.ts`): Abschnitte zu höchstens 10 min bzw.
  passend zu `transcriptionMaxMb` (WAV 16 kHz mono, 32 000 B/s,
  `chunkSecondsFor`), je Abschnitt ffmpeg → `POST …/v1/audio/transcriptions`
  (multipart `file`, `model`, `language`, `response_format=verbose_json`,
  `timestamp_granularities[]=segment`). Lehnt der Dienst `verbose_json` mit
  400/415/422 ab, ein zweiter Versuch mit `json` (ein Abschnitt je Teil).
  Zeitmarken werden um den Beginn des Teils verschoben
  (`mergeChunkResults`). Fehlerarten, Backoff, Gleichzeitigkeit und
  Verbrauch (`feature: transcribe`) wie in [llm.md](llm.md). Passt zu
  OpenAI, speaches (früher faster-whisper-server), LocalAI und dem
  `whisper-server` von whisper.cpp (`--inference-path
  /v1/audio/transcriptions`); geprüft nur gegen den Schein-Server.
- **Weg B, Server**: ffmpeg wandelt die ganze Tonspur in WAV, dann
  `whisper-cli -m <modell> -f <wav> -l <sprache> -t <threads> -oj -of <ziel>
  -pp -np`; Fortschritt aus stderr (`progress = n%`, in 5-%-Schritten
  gespeichert), Ergebnis aus `<ziel>.json` (`offsets` in ms).

**Kindprozesse** (`tools.ts`): nur `spawn` mit fester Argumentliste, nie
Shell. Pfade in Argumenten nur absolut unter `DATA_DIR` (`assertDataPath`),
Eingaben an ffmpeg/ffprobe als `file:<pfad>` mit `-nostdin`,
`-protocol_whitelist file` und `-format_whitelist` (nur
Audio-/Video-Container — HLS-/concat-Listen, die weitere Dateien nachladen
könnten, scheitern; geprüft mit einer als `.mp4` getarnten Liste), Ausgabe
begrenzt (`-fs`), Sprache nur aus fester Liste. Minimale Umgebung (keine
`DATABASE_URL`/`AUTH_SECRET`), Priorität nice 19 (`os.setPriority`),
Zeitlimit (lokal: Dauer × `TRANSCRIPTION_TIMEOUT_FACTOR`, mindestens
`TRANSCRIPTION_MIN_TIMEOUT_SECONDS`), Abbruch per SIGKILL. Arbeitsordner
`DATA_DIR/transkription/<id>-<zufall>`, im `finally` gelöscht; Reste
nach hartem Ende entfernt der [Worker](server-worker-ereignisse.md#worker-worker)
beim Start und im Aufräumlauf. Programmpfade: `FFMPEG_BIN`,
`FFPROBE_BIN`, `WHISPER_CPP_BIN`; fehlt ein Programm, ist der Server-Weg
„nicht verfügbar“ (Meldung in Administration und auf der Datei-Seite).
Ob ffmpeg und whisper-cli da sind, zeigt die Suche nach der Programmdatei
(`availability.ts`: Pfad aus der Variablen oder Ordner aus `PATH`, ausführbar;
gemeinsam mit der [Texterkennung](erstauswertung.md)). **Gestartet wird dafür
nichts:** Ein Probestart lädt das Programm samt Bibliotheken von der Platte und
hielt `/verwaltung` beim ersten Aufruf auf. Auch auf einem ausgelasteten Rechner
gilt ein Programm so nie als fehlend (#142). Lässt sich ein vorhandenes Programm
nicht starten oder hängt es, meldet das der eigentliche Lauf bzw. dessen Zeitlimit; das Transkript wird `FAILED`, der Job ist
erledigt und wiederholt sich nicht.
`.mjs`-Pfade startet Node — nur für die Schein-Programme der Tests.

**Dauer unbekannt** (z. B. Aufnahmen aus dem Browser als WebM ohne
Längenangabe, `ffprobe` liefert keine Dauer): Der Server-Weg rechnet für
Ausgabegrenze und Zeitlimit mit 30 Minuten (höchstens
`TRANSCRIPTION_MAX_HOURS`), statt die Umwandlung nach 60 s abzuschneiden.
Der Endpunkt-Weg schickt wie bisher einen Abschnitt bis zur
Abschnittslänge.

**Diktieren** in der Schnelleingabe läuft **nicht** über diese
Transkription, sondern über die Spracherkennung des Browsers
([schnelleingang.md](schnelleingang.md#diktieren)). Die frühere
Sprachnotiz (Aufnahme hochladen → hier transkribieren → Folge-Job legt
die Notiz an) ist entfallen; der Lauf weckt keinen Folge-Job mehr. Der
Fix für Aufnahmen ohne Längenangabe (oben) bleibt — er gilt allen
Browser-Aufnahmen, etwa über Teilen.

## Worker frei halten: eigene Bahn

Bisher holte EINE Schleife (`worker/runner.ts`) alle Jobtypen mit
`WORKER_CONCURRENCY` (Standard 2) Plätzen — zwei lange Transkriptionen
hätten alles andere blockiert. Jetzt startet `worker/index.ts` eine zweite
Schleife nur für `transcription.run` (`TRANSCRIPTION_CONCURRENCY`, Standard
1 = höchstens eine Transkription gleichzeitig, lokal wie über Endpunkt);
die allgemeine Bahn holt diesen Typ nicht. Der Handler wartet nur
(Kindprozess bzw. `fetch`), die Ereignisschleife bleibt frei. Lange Läufe
frischen `lockedAt` jede Minute auf (sonst gälten sie nach 30 min als
verwaist und liefen doppelt). Beim Beenden (SIGTERM) wird der Kindprozess
beendet und der Auftrag zurück auf `QUEUED` gestellt.

Dieselbe Bahn holt auch `ocr.run` (Texterkennung,
[erstauswertung.md](erstauswertung.md)) — es läuft also höchstens ein langer
Lauf (Transkription oder Scan) zugleich.

**Issue #60** (Worker stand bei großen PDFs): gelöst mit Rechen-Threads für
Textauszug und Einbetten (`lib/compute/host.ts`,
[server-worker-ereignisse.md](server-worker-ereignisse.md)). Die
Transkription selbst blockiert die Schleife nicht (geprüft:
`tests/db/transcription.db.test.ts`, „eigene Bahn“, und E2E: Notiz wird
während einer laufenden Transkription indexiert).

## Modelle (`models.ts`)

Nicht im Image. Admin wählt tiny/base/small (mehrsprachig, volle
Genauigkeit) und drückt „Modell laden“ → Job
`transcription.model.download` (allgemeine Bahn) lädt von
`https://huggingface.co/ggerganov/whisper.cpp/resolve/<commit>/ggml-<name>.bin`
(Commit `5359861c…` festgelegt, MIT-Lizenz) nach `DATA_DIR/models/`. Nur
https, nur Hosts `huggingface.co`/`*.hf.co`, jede Weiterleitung geprüft
(höchstens 5), Größe und SHA-256 fest im Code (aus den LFS-Angaben des
Speichers; tiny am 07.12.2026 zusätzlich von Hand nachgeprüft), Abbruch
bei Übergröße, temporäre Datei erst nach bestandener Prüfung umbenannt.
„Vorhanden“ heißt: Datei da, Größe passt. Test-Ausnahme
`TRANSCRIPTION_MODEL_TEST_*` nur mit Test-Datenbank.

## Rechte

| Aktion | Wer |
|---|---|
| Transkript lesen, Player | Leserecht an der Datei (VIEWER) |
| Transkribieren, Neu transkribieren, Abbrechen | EDITOR am Ort (aktuelle Version); im archivierten Projekt gesperrt (Regel 7) |
| Als Notiz übernehmen | EDITOR am Ort (`createNote`) |
| Weg und Automatik je Ort | Verwalter (`setPlaceLlm`, wie die KI-Einstellung) |
| Server-Weg, Modelle | Admin, nur Web-Sitzung |
| MCP `transcribe_file` | API-Key mit Schreibrecht am Ort |

Anfragegrenze `transcribe` (20 je 10 min je Nutzer bzw. Key),
Warteschlange je Instanz `TRANSCRIPTION_QUEUE_MAX` (Standard 50 offene).
AuditLog: `transcription.request`, `transcription.cancel`,
`settings.transcription`, `transcription.model.download`,
`transcription.model.delete`. Archiviert: eingereihte Aufträge enden mit
Meldung, die Automatik greift nicht.

## Automatik

`autoTranscribe(fileId)` hängt in `createFile` und `replaceFile` (nach dem
COMMIT) — damit greift sie für Upload, Teilen-Ziel, Posteingang-Anhänge
und MCP `upload_file`/`replace_file`. Nur Audio/Video, nicht archiviert,
Ort mit `autoTranscribe`, ein Weg eingerichtet; Fehler lassen das
Hochladen nie scheitern. Neue Version ohne Automatik: das alte Transkript
bleibt an der alten Version und erscheint als „Veraltet“.

## Suche und Kurzfassung

Die Datei-Quelle (`lib/content/sources.ts`) liest bei Audio/Video NICHT den
Inhalt, sondern das fertige Transkript der aktuellen Version (Format
`transcript`). `chunkTranscript` fasst Abschnitte zu ~1200 Zeichen
zusammen, jeder Chunk trägt `metadata.time` (Beginn); `describeChunk`
hängt `#t=<s>` an den Link, die Suche zeigt „Transkript bei m:ss“. Die
Kurzfassung nutzt dieselbe Quelle ([llm.md](llm.md)).

## Oberfläche

- Datei-Seite: Player (`MediaPlayer`, natives `<audio>`/`<video>`,
  `preload="metadata"`; die Inhaltsroute liefert Audio/Video inline mit
  echtem Typ, Sandbox-CSP, Range → 206; globale CSP hat `media-src 'self'`).
  `#t=…` in der Adresse springt beim Öffnen. Darunter `TranscriptPanel`:
  Zustand, Fortschritt, Position in der Warteschlange, Fehler, Knöpfe,
  Datenschutz-Hinweis vor dem Anstoßen (Endpunkt im eigenen Netz bzw.
  fremder Dienst), Text als Absätze mit Zeitmarken (`TranscriptText`,
  springt im Player und setzt `#t=`), „Kopieren“, „Als Notiz übernehmen“,
  Herkunft (`originLine`, Datum deutsch „22.12.2026“ in Berliner Zeit;
  ebenso „abgerufen am …“ bei YouTube-Untertiteln). Live über `transcript.updated`, während der Arbeit zusätzlich
  alle 4 s.
- Dateiliste: „Transkript vorhanden“.
- KI-Auswertung des Ortes: Haken „Audio und Video transkribieren“ (nur bei
  Endpunkt mit Fähigkeit), Weg, Automatik; der Abschnitt erscheint auch
  ohne Endpunkte, wenn der Server-Weg an ist.
- Administration: „Transkription auf diesem Server“ (Schalter speichert
  sofort; Modellgröße und Sprache per Formular unter „Modell und Sprache“, Programme, Modelle laden/löschen, `Guide`), Endpunkt-Formular
  mit Abschnitt „Transkription“.

## MCP ([mcp.md](mcp.md))

`get_file` liefert bei Audio/Video das Transkript (als Daten markiert,
Absätze mit `[m:ss]`, abschaltbar mit `include_timestamps: false`,
seitenweise wie Text) bzw. den Zustand; `transcribe_file` stößt an
(Schreibrecht).

## Wiederverwendbar (z. B. Untertitel an Links, Issue #98)

Nicht an Dateien gebunden: `TranscriptSegment`, Parser (`parse.ts`),
Absatzbildung, Zeitmarken (`format.ts`, `formatClock`, `timeHash`),
`transcriptNoteMarkdown` (Quelle als fertiger Markdown-Link),
`chunkTranscript` und Format `transcript` im Index, die Client-Bausteine
`TranscriptText` und `MediaPlayer`/`seekMedia`. Datei-spezifisch sind die
Tabelle (Fremdschlüssel auf `FileVersion`), Dienst und Lauf.

Genutzt von den **YouTube-Untertiteln an Links**
([links.md](links.md#youtube-untertitel)): eigene Tabelle
`BookmarkTranscript` (diese Tabelle hier bleibt unverändert), dieselben
Abschnitte, `normalizeSegments`, `transcriptNoteMarkdown`,
`chunkTranscript` (über das neue Feld `transcript` von `LoadedSource`).
`TranscriptText` hat dafür `youtubeVideoId`: Zeitmarken sind dann externe
Links zu YouTube an der Stelle statt Sprünge im Player, und `#t=…` hebt den
passenden Absatz hervor.

## Tests

- `tests/transcription/pure.test.ts`: Auswahlregel, Abschnitte und
  Zusammenfügen, Parser (`verbose_json`, `json`, Text, whisper.cpp, ffprobe,
  Fortschritt), Absätze, Notiz-Markdown, Chunks mit Zeitmarke,
  Argumentlisten (Pfade, Zahlen, Sprache, Umgebung), Modell-Host-Liste und
  Prüfsummenprüfung (mit Schein-`fetch`).
- `tests/transcription/availability.test.ts`: Suche der Programme (Pfad,
  `PATH`, fehlt, Ordner, nicht ausführbar), kein Programmstart.
- `tests/db/transcription.db.test.ts`: Server-Weg (Erfolg, Programmfehler,
  Zeitlimit, Abbruch, hängendes Programm), Endpunkt (verbose_json, Rückfall json, nicht
  erreichbar → wartet bzw. Server), Rechte, Archiv, Rate-Limit, neue
  Version und Automatik, Grenze der Warteschlange, Index mit Zeitmarke,
  Notiz, eigene Bahn. Räumt offene Transkripte nach jedem Test ab (sie
  zählen für die Grenze der ganzen Test-Datenbank).
- `tests/misc/legal.test.ts`: Datenschutz.
- `e2e/transkription.spec.ts` (`@pflicht`): siehe Kopf der Datei.
- Schein-Programme `scripts/media-fake/` (ffprobe, ffmpeg, whisper),
  Schein-Endpunkt und -Modellspeicher in `scripts/llm-fake.mjs`.

**Nicht automatisch geprüft:** echte Endpunkte (speaches, LocalAI, OpenAI),
Leistung auf einer NAS. Von Hand geprüft: whisper.cpp im gebauten Image mit
dem tiny-Modell an einer selbst erzeugten deutschen Sprachaufnahme
(Windows-Sprachausgabe, 10 s) — richtig erkannt, rund 2,6 s mit 2 Threads
auf einem Desktop-Prozessor (x86-64, AVX2).

Betrieb: [../betrieb/transkription.md](../betrieb/transkription.md),
Endpunkt im eigenen Netz:
[../betrieb/whisper-endpunkt.md](../betrieb/whisper-endpunkt.md).
