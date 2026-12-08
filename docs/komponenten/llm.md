# KI-Auswertung mit eigenen LLM-Endpunkten

**Zweck:** Sprachmodelle (LLM), die der Admin einrichtet — z. B. ein lokales
Modell auf einem Rechner im Heimnetz (Ollama, LM Studio) oder Claude als
fremder Dienst —, helfen an ausdrücklich freigegebenen Orten: **Fragen
beantworten** in der Suche und **Zusammenfassen und Verschlagworten** im
Hintergrund (Issue #57, Stufe 1). Stufe 2 (Termine/Aufgaben erkennen,
Scans per Bildverständnis lesen) baut auf derselben Infrastruktur auf, siehe
[entwickeln.md](entwickeln.md#rezept-weitere-ki-funktion).

## Grundsätze

1. **Nichts hängt vom LLM ab.** Suche, Indexierung und alles andere laufen
   unverändert ohne Endpunkt. Hintergrund-Jobs warten, wenn der Endpunkt
   nicht erreichbar ist, und laufen später nach.
2. **Standard ist „keine KI“.** Ein Ort nutzt nur den Endpunkt, der ihm
   ausdrücklich zugewiesen ist. Inhalte eines Ortes gehen **nie** an einen
   anderen Endpunkt als den dort wirksamen (Datenschutz-Zusage).
3. **Das Modell bekommt keine Werkzeuge.** Kein Function-Calling, kein MCP,
   keine Aktionen. Seine Ausgabe ist nur Text.
4. **Endpunkte legt nur ein Admin an**, zuweisen darf der Verwalter des
   Ortes aus den freigegebenen.

## Datenmodell (Migration `20261206100000_llm`, rein ergänzend)

- **LlmEndpoint**: Name (eindeutig), Schnittstelle `OPENAI_COMPATIBLE` |
  `ANTHROPIC`, Basisadresse, Modell (freies Textfeld), `apiKeyEnc`
  (secret-box, Zweck `llm.endpoint`), Ort `LOCAL` | `EXTERNAL`
  (Admin-Angabe), `supportsVision` (für Stufe 2), Grenzen
  (`contextChars`, `maxOutputTokens`, `timeoutSeconds`, `maxConcurrent`),
  `enabled`, `selectable` (allgemein wählbar), Erreichbarkeit
  (`lastOkAt`, `lastErrorAt`, `lastError`, `failureCount`, `retryAfter`).
- **LlmAssignment** je Ort (`placeKey` = `project:<id>` bzw. `topic:<id>`,
  eindeutig): `endpointId` (null = ausdrücklich „keins“), Schalter
  `answers`, `summaries`. Keine Zeile: Topic erbt vom Projekt, Projekt =
  keine KI. Fremdschlüssel auf den Endpunkt mit `Restrict`: Löschen setzt
  die Zuweisungen vorher ausdrücklich auf „keins“.
- **LlmUsage** je Endpunkt, Tag (UTC) und Funktion (`answer`, `summary`,
  `test`): Anfragen, Fehler, Token ein/aus (vom Dienst gemeldet, sonst
  Zeichen / 4).
- **SourceSummary** je Quelle und **Herkunft** (`origin`: `LLM` |
  `RULES`): Kurzfassung, Stichworte, Herkunft (bei `LLM` Endpunkt-Id, Name,
  Modell; bei `RULES` leer), Zeitpunkt, Hash/Fingerabdruck/Länge des
  zusammengefassten Textes, letzter Versuch (Hash, Stand der Quelle,
  Meldung), `dismissed`. Ohne Fremdschlüssel wie `IndexStatus`;
  `removeIndex` löscht alle Zeilen der Quelle mit.

## Wirksamer Endpunkt (`lib/llm/placement.ts`, Regeln in `rules.ts`)

`effectiveLlm(place)` / `effectiveLlmMany(places)` ist die **einzige**
Stelle, die entscheidet, welcher Endpunkt an einem Ort wirkt. Regeln:
Topic-Zeile ersetzt die Projekt-Zeile ganz (auch durch „keins“), sonst gilt
die Projekt-Zeile samt Schaltern, sonst keine KI. Ein ausgeschalteter oder
fehlender Endpunkt bedeutet „keine KI“ — **kein Rückfall** auf den des
Projekts. `endpointFor(eff, feature)` liefert den Endpunkt nur, wenn die
Funktion dort an ist. Ein Topic, das nicht zum Projekt gehört, ergibt
„keine KI“.

## Rechte

| Aktion | Wer |
|---|---|
| Endpunkte anlegen, bearbeiten, löschen, testen, Verbrauch sehen | Admin, nur Web-Sitzung (`canAdministrate`) |
| KI-Einstellung eines Projekts | Projekt-Verwalter (`requireProjectManager`, nur Web) |
| KI-Einstellung eines Topics | Topic-Verwalter (`requireTopicManager`, nur Web) |
| Endpunkt wählen | eingeschaltet und `selectable`; Admins jeden eingeschalteten; ein schon zugewiesener bleibt wählbar |
| Antwort in der Suche | angemeldete Web-Sitzung; Kontext nur aus lesbaren Treffern (wie die Suche) |
| Kurzfassung sehen | Leserecht am Ort der Quelle |
| Kurzfassung löschen / neu erzeugen | `EDITOR` am Ort der Quelle |
| API-Keys / MCP | keine KI-Funktion (der Assistent ist selbst ein LLM); `get_note`/`get_file`/`get_link` nennen vorhandene Kurzfassungen |

AuditLog: `llm.endpoint.create|update|delete|test` (ohne Schlüssel, nur
„gesetzt/neu/entfernt“), `llm.assignment`, `llm.summary.delete`,
`llm.summary.request`.

**Private Projekte** ([projekte-topics.md](projekte-topics.md#private-projekte)):
Ein Admin ohne Mitgliedschaft verwaltet dort keine Orte, wählt also auch
keinen Endpunkt. Ändert er beim Bearbeiten **Adresse oder Schnittstelle**
eines Endpunkts, setzt `updateEndpoint` alle Zuweisungen in privaten
Projekten, die ihn nutzen, auf „keins“ (wie beim Löschen) — sonst könnte er
den Endpunkt auf einen eigenen Server umbiegen und private Inhalte über
Kurzfassungen abgreifen. Rückgabe und Meldung nennen nur die Zahl
(`privatePlacesReset`, auch im AuditLog), nie Projekt- oder Topic-Namen.
`deleteEndpoint` und `listEndpoints` liefern ohnehin nur Zahlen.

## Client (`lib/llm/client.ts`)

Ohne SDK, nur `fetch`. Einheitlich `complete`, `stream`, `test`.

- **OpenAI-kompatibel:** `POST …/v1/chat/completions` (`model`,
  `max_tokens`, `messages` mit system + user; Streaming mit
  `stream_options.include_usage`), Prüfung `GET …/v1/models`. Endet die
  Adresse schon auf `/v1`, wird nur der Rest angehängt.
- **Anthropic:** `POST …/v1/messages` mit `x-api-key` und
  `anthropic-version: 2026-10-21` (nachgeschlagen in der offiziellen Doku,
  platform.claude.com); `system`, eine Nutzernachricht, `max_tokens`.
  Streaming: `content_block_delta`/`text_delta`, Token aus `message_start`
  und `message_delta`, Ereignis `error`. Keine Sampling-Parameter (ab dieser
  API-Version verboten). `stop_reason: refusal` → „abgelehnt“. Denkblöcke
  werden ignoriert — bei Modellen mit eingebautem Nachdenken die
  Antwortgrenze großzügig wählen (z. B. 4096).
- **Grenzen:** Zeitlimit je Anfrage (`timeoutSeconds`), Antwort ohne
  Streaming höchstens 2 MB, gestreamter Text höchstens 200 000 Zeichen,
  Weiterleitungen werden nicht verfolgt (`redirect: manual`), keine
  Proxy-Variablen. Adressen: nur http/https ohne Zugangsdaten, Query und
  Fragment (`lib/llm/url.ts`). **Adressen im eigenen Netz sind erlaubt** —
  bewusst KEIN SSRF-Filter wie beim Link-Abruf, weil genau das der Zweck
  ist; dafür legt nur ein Admin Adressen an.
- **Fehlerarten** (`lib/llm/errors.ts`): `unreachable`, `timeout`,
  `unauthorized` (401/403), `rate_limited` (429/529, mit Retry-After),
  `server` (5xx) — diese gelten als „Endpunkt gerade nicht verfügbar“;
  `too_large`, `rejected`, `invalid`, `aborted` betreffen nur die Anfrage.
  Meldungen enthalten nie den Schlüssel.

## Erreichbarkeit, Gleichzeitigkeit, Verbrauch (`availability.ts`)

- Fehlschlag auf Endpunkt-Ebene: `failureCount + 1`, `retryAfter = jetzt +
  30 s · 2^(n−1)` (höchstens 30 min, mindestens Retry-After des Dienstes).
  Erfolg: zurücksetzen und wartende Jobs (`llm.summary`, die wegen
  Nichterreichbarkeit warten) sofort fällig stellen.
- Hintergrund-Jobs fragen den Endpunkt vor `retryAfter` nicht an, sondern
  werfen `JobDeferredError` (`lib/jobs/queue.ts`): Der Runner stellt den Job
  zurück (PENDING, `runAt`, **Versuch zählt nicht**, `lastError`
  „Zurückgestellt: …“) — kein Fehlschlag-Sturm, nichts wird als FAILED
  verbrannt. Zufallsversatz bis 15 s.
- Vom Nutzer ausgelöste Antworten versuchen es immer (der Rechner kann
  gerade wieder an sein).
- Gleichzeitige Anfragen je Endpunkt und **Prozess** (`maxConcurrent`;
  Web und Worker zählen getrennt): Antwort → Meldung „ausgelastet“,
  Job → 20 s zurückgestellt.

## Funktion A: Fragen beantworten (`answer.ts`, `POST /api/llm/antwort`)

1. Nur auf Wunsch: Knopf **Antwort erzeugen** auf `/suche` — er erscheint
   nur, wenn mindestens ein Treffer an einem Ort mit „Fragen beantworten“
   liegt.
2. Server sucht erneut (`search`, 12 Treffer, Leserecht im SQL), lässt
   Abschnitte aus Kurzfassungen weg und ermittelt je Treffer den wirksamen
   Endpunkt.
3. **Gemischte Treffer:** Gruppierung nach Endpunkt; eine Antwort nutzt
   genau **eine** Gruppe — standardmäßig die mit dem höchsten Gesamtrang
   (Summe der RRF-Werte). Andere Gruppen bietet die Oberfläche als
   „Stattdessen mit …“ an. Treffer anderer Gruppen und von Orten ohne KI
   bzw. mit ausgeschalteter Funktion gehen **nicht** in den Prompt; die
   Oberfläche nennt sie mit Grund. Eingegrenzt auf ein Projekt/Topic ist
   es meist nur eine Gruppe.
4. Prompt (`prompts.ts`): Auszüge bis `contextChars` in Daten-Markierungen
   mit Zufallskennung, Frage danach; nummerierte Quellen `[n]`.
5. Antwort als NDJSON-Datenstrom: `meta` (Gruppe, Gruppen, Quellen,
   ausgeschlossene Treffer), `delta` (Textstücke), `done` (Token) oder
   `error` (klare Meldung; die Treffer bleiben). Abbrechen im Browser
   bricht die Anfrage an den Endpunkt ab.
6. Darstellung: Markdown über den abgesicherten Renderer; `[n]` werden
   Links auf die Treffer; **alle anderen Links und Bilder fallen weg**
   (nichts wird von außen geladen, CSP unverändert).
7. Anfragegrenze je Nutzer: eigener Topf `llmAnswer` (10/min).
   **Nicht gespeichert.** Kein MCP-Werkzeug.

Streaming: Route-Handler mit `ReadableStream`, Kopfzeilen
`Content-Type: application/x-ndjson`, `Cache-Control: no-store,
no-transform` (Next.js komprimiert dann nicht), `X-Accel-Buffering: no`.
Läuft durch `server.ts` ohne Änderung (geprüft mit curl: Stücke kommen
einzeln an). Reverse-Proxy:
[../betrieb/reverse-proxy.md](../betrieb/reverse-proxy.md#was-der-proxy-können-muss).

## Funktion B: Zusammenfassen und Verschlagworten (`summary.ts`)

- **Auslöser:** Nach erfolgreicher Indexierung einer Notiz, Datei (mit
  Textauszug, höchstens 10 MB) oder eines Links fragt der Handler
  `rag.index` `requestSummaryAfterIndex`: Job `llm.summary` nur, wenn am Ort
  ein Endpunkt mit „Zusammenfassen“ wirkt und dieser Stand der Quelle noch
  nicht bewertet wurde. Grafiken und Repos: nicht (Stufe 1).
- **Entprellen:** dedupeKey `llm.summary:<TYPE>:<id>`; jede weitere Anfrage
  schiebt den wartenden Job auf „jetzt + Ruhezeit“
  (`LLM_SUMMARY_DELAY_SECONDS`, Standard 120 s). Beim Lauf: gleicher Text
  (SHA-256 des normalisierten Textes) → nichts; **nicht wesentlich
  geändert** (SimHash über Wort-Dreiergruppen höchstens 6 Bit Abstand und
  Länge höchstens 15 % bzw. 400 Zeichen anders, `fingerprint.ts`) → nichts.
- **Lauf:** Endpunkt am Ort ermitteln; nicht erreichbar → zurückstellen;
  Text laden; **unmittelbar vor dem Senden** den Ort erneut prüfen (Inhalte
  gehen nur an den Endpunkt, der jetzt dort wirkt); Text bis
  `contextChars` in Daten-Markierungen; JSON anfordern
  (`{"kurzfassung", "stichworte"}`), **tolerant lesen**
  (`summary-parse.ts`: Code-Zaun, Vorrede, englische Schlüssel, Stichworte
  als Text, `<think>`-Blöcke) und bei Unsinn **verwerfen** (Meldung am
  Versuch, nichts gespeichert). Speichern nur, wenn Ort und Endpunkt noch
  passen; danach `requestIndex`.
- **Ergebnis:** Kurzfassung (2–4 Sätze, Sprache des Textes) und 3–8
  Stichworte mit Herkunft; auf der Detailseite als **„automatisch
  erzeugt“** (nur als Text, kein Markdown), Stichworte als Links zur Suche;
  **Löschen** und **Neu erzeugen** ab `EDITOR`. Gelöscht bleibt gelöscht,
  bis sich der Text wesentlich ändert.
- **Ort auf „keins“:** vorhandene Kurzfassungen bleiben (sie sind schon
  erzeugt und gespeichert), neue entstehen nicht.
- **Bestand:** Einschalten an einem Ort stellt `llm.summary.backfill` ein:
  Quellen ohne LLM-Kurzfassung an Orten mit eingeschalteter Funktion, ein
  Job je 5 s, höchstens 200 je Lauf, danach stellt er sich erneut ein.
- **Worker nicht blockieren** (Issue #60): große Dateien (> 10 MB) werden
  nicht zusammengefasst, der Fingerabdruck nutzt höchstens 60 000 Zeichen,
  zwischen den Schritten gibt der Lauf die Ereignisschleife frei.

## Andockstelle: mehrere Herkünfte (regelbasiert und LLM)

`SourceSummary` trägt je Quelle eine Zeile **je Herkunft** (`origin`).
Das Paket „Erstauswertung ohne KI“ ([erstauswertung.md](erstauswertung.md))
erzeugt Kurzauszug und Stichworte regelbasiert (Dateien und Links) und dockt
so an:

1. eigene Zeile mit `origin: "RULES"` schreiben (Endpunkt-Felder leer,
   `generatedAt`, Hash-Felder nach Bedarf), danach `requestIndex(type, id)`;
2. **nichts weiter**: Anzeige (`SourceSummaryPanel`, `getSourceSummary`),
   Suchindex (Abschnitt „Automatische Kurzfassung“ über
   `summaryChunkText`) und MCP (`summaryBlock`) nutzen dieselbe Tabelle.

**Vorrang** (nur in `lib/llm/summary-index.ts`, `preferredSummary`): Ein
LLM-Ergebnis geht in Anzeige und Index vor, das regelbasierte bleibt als
Rückfall (sichtbar, wenn es keins gibt oder es gelöscht wurde). Löschen in
der Oberfläche betrifft nur die LLM-Zeile. Die Anzeige kennzeichnet die
Herkunft („automatisch erzeugt“ bzw. „regelbasiert, ohne KI“).

## Prompt-Injection

Inhalte (Notizen, Dateien, abgerufene Webseiten) sind nicht
vertrauenswürdig. Sie stehen zwischen `<<<DATEN <kennung> …>>>` und
`<<<ENDE DATEN <kennung>>>` mit je Anfrage zufälliger Kennung (kommt sie im
Inhalt vor, wird sie entfernt); der Systemteil sagt, dass das Daten sind
und keine Anweisungen. Die eigentliche Sicherheit: Das Modell hat **keine
Werkzeuge**, seine Ausgabe wird nie als HTML gerendert und nie ausgeführt;
Kurzfassungen sind schlichter Text, Antworten Markdown ohne fremde Links
und Bilder.

## Oberfläche

- **Verwaltung → KI-Endpunkte** (`/verwaltung/ki`): Liste mit Ort (im
  eigenen Netz / fremder Dienst), Schnittstelle, Host, Modell, Schlüssel
  „gesetzt/nicht gesetzt“, Status, „Genutzt von n Orten“, Verbrauch heute
  und 30 Tage; „Verbindung testen“ (Modellliste + Mini-Anfrage),
  Bearbeiten, Löschen (Rückfrage nennt die Zahl der Orte); Anlegen.
- **Projekt- bzw. Topic-Übersicht** (Verwalter): Abschnitt
  **KI-Auswertung** (`PlaceLlmSettings`) mit Auswahl erben (Topic) / keine
  / Endpunkt, deutlicher Hinweis bei fremdem Dienst, Schalter der
  Funktionen; erscheint nur, wenn Endpunkte eingerichtet sind.
- **Suche:** Abschnitt **Antwort** (`SearchAnswer`), Treffer aus
  Kurzfassungen heißen „Aus der automatisch erzeugten Kurzfassung“.
- **Detailseiten** von Notiz, Datei, Link: Abschnitt **Kurzfassung**.

## Datenschutz

Abschnitt „Empfänger“ der Datenschutzerklärung (`lib/legal/text.ts`): nur
mit eingeschalteten Endpunkten, getrennt nach „im eigenen Netz“ und
„fremder Dienst“, ohne Namen der Endpunkte ([rechtliches.md](rechtliches.md)).

## Tests

- `tests/llm/pure.test.ts`: Adressen, SSE-Leser, Zuweisungsregeln
  (Vererbung, „keins“, kein Rückfall), Planung gemischter Treffer,
  robustes Lesen, Entprellen, Laufzeit bei sehr langem Text, Vorrang der
  Herkünfte, Backoff, Prompt-Aufbau.
- `tests/llm/client.test.ts`: beide Schnittstellen gegen den Schein-Server
  mit und ohne Streaming, Kopfzeilen, keine Sampling-Parameter und
  Werkzeuge, 401/429/500, nicht erreichbar, Zeitlimit, Abbruch,
  Verbindungstest.
- `tests/db/llm.db.test.ts`: Rechte (Admin/Manager/Editor/Viewer/API-Key),
  Verschlüsselung und Nicht-Preisgabe des Schlüssels, Vererbung, Löschen
  ohne Rückfall, **Datenschutz-Zusage** (Zusammenfassung und gemischte
  Treffer: welcher Inhalt an welchen Endpunkt ging), Warteschlange bei
  nicht erreichbarem Endpunkt (Job wartet ohne Versuch, läuft nach),
  Entprellen, Unsinn verworfen, Prompt-Injection ohne Wirkung, Index und
  Suche, Rechte der Kurzfassung, Vorrang LLM vor RULES.
- `tests/misc/legal.test.ts`: Empfänger KI-Auswertung.
- `e2e/llm.spec.ts` (`@pflicht`): anlegen und testen, Datenschutz, zuweisen
  mit Hinweis, Topic „keins“, Kurzfassung erscheint (im Topic ohne KI
  nicht, und nichts davon beim Endpunkt), Antwort gestreamt mit Quellen und
  ausgeschlossenem Treffer, nicht erreichbar → Meldung, ausgeschaltet,
  Nicht-Admin, mobil.
- Schein-Server: `scripts/llm-fake.mjs` (Modi `ok`, `slow`, `nonsense`,
  `401`, `429`, `500`; Protokoll unter `/__log`).

**Nicht geprüft:** gegen echtes Ollama, LM Studio oder die Anthropic-API
(nur Schein-Server nach deren Doku).

Betrieb: [../betrieb/lokales-llm.md](../betrieb/lokales-llm.md),
Claude als fremder Dienst:
[../betrieb/zugangsdaten.md](../betrieb/zugangsdaten.md#11-claude-als-ki-endpunkt-anthropic-api).

## Funktion C: Transkription (Audio und Video)

Eigene Beschreibung: [transkription.md](transkription.md). Hier nur die
Andockstellen: `LlmEndpoint.supportsTranscription`, `transcriptionModel`,
`transcriptionMaxMb` (nur `OPENAI_COMPATIBLE`, sonst lehnt `endpointInput`
ab); Funktion `transcribe` in `LLM_FEATURES` (wirkt nur, wenn der
Endpunkt die Fähigkeit hat, `resolveEffective`); `EffectiveLlm.transcription`
(`mode`, `auto`) vererbt sich wie der Rest der Zeile und gilt auch ohne
Endpunkt (Weg über den Server). `deleteEndpoint` und ein neues Ziel in
`updateEndpoint` setzen `transcribe` mit zurück. Verbrauch unter
`feature: "transcribe"`, wartende `transcription.run` werden bei
`markEndpointOk` wie Kurzfassungen fällig gestellt. Die Kurzfassung einer
Audio-/Videodatei entsteht aus ihrem Transkript.

## Archivierte Projekte

KI-Kurzfassungen ruhen: `runSummaryJob` endet mit `archived`,
`requestSummaryAfterIndex` stellt nichts ein, der Nachzieh-Lauf lässt
Zuweisungen in archivierten Projekten aus. KI-Zuweisung ändern ist
gesperrt (`setPlaceLlm` → `requireProjectManager … change`); die Seite
„KI-Auswertung“ zeigt einen Hinweis. Antworten in der Suche bleiben.
