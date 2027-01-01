# RAG und Suche

**Zweck:** Inhalte (Notizen, Dateien, Grafiken, Repos, Links) in Abschnitte
zerlegen, einbetten und hybrid durchsuchen — Retrieval, das immer ohne LLM
funktioniert. Darauf bauen optional die KI-Antworten und Kurzfassungen auf
([llm.md](llm.md)).

## Ablauf
Änderung an einer Quelle → `requestIndex(type, id)` (nach dem COMMIT):
Status „wartet“ + Job `rag.index` (dedupeKey `index:<TYPE>:<id>`) → Worker
(`worker/handlers/rag.ts` → `runIndexJob`): Quelle über die Registry laden →
Text ziehen → zerlegen → einbetten → Chunks der Quelle in EINER Transaktion
ersetzen, Status setzen, Ereignis `rag.indexed`.

- **Löschen/Verschieben** ändern die Chunks sofort in der Transaktion der
  Änderung (`removeIndex`, `moveIndex`) — Projekt/Topic der Chunks stimmen
  immer, auch bevor ein Job läuft.
- Alle Schreibzugriffe auf die Chunks einer Quelle laufen unter einer
  Advisory-Sperre je Quelle. Der Job prüft darunter, ob die Quelle sich seit
  dem Laden geändert hat (`updatedAt`), und verwirft sonst sein Ergebnis.
- Der Job löst beim Start seinen dedupeKey: eine Änderung während des
  Laufs stellt einen neuen Job ein, statt im laufenden aufzugehen.
- `requestIndex(type, id, { delayMs })` stellt den Job verzögert ein
  (automatisches Speichern im Notiz-Editor, 20 s): Weitere Anfragen gehen
  im wartenden Job auf. Eine Anfrage ohne Verzögerung zieht einen wartenden
  verzögerten Job auf „jetzt“ vor.
- Fehler: Status „Fehler“ mit Meldung, Job wiederholt (höchstens 3 Versuche).

**Indexstatus** (Tabelle `IndexStatus`, `INDEX_STATE_LABEL`): `PENDING`
(wartet), `INDEXED` (indexiert), `UNSUPPORTED` (nicht indexierbar, z. B.
Bild, Archiv, gescanntes PDF — kein Fehler), `FAILED` (Fehler), ohne Zeile
„nicht indexiert“. Detailseiten zeigen ihn mit „Neu indexieren“ (EDITOR; im
Archiv — Projekt, Topic, einzelner Eintrag — lehnt `reindexSource` ab)
und laden sich neu, solange er „wartet“ (`AutoRefresh`): auf das
Echtzeit-Ereignis `rag.indexed` und nach jedem Verbinden; ohne
WebSocket-Verbindung als Rückfall alle 2,5 s (nur, wenn der Server antwortet),
mit Verbindung als Sicherheitsnetz einmal je Minute. Es zählt nur das
Ereignis der gezeigten Quelle (`sourceId`): Ein Häkchen oder „+ Eintrag“
verschiebt den Index um 20 s, danach lädt die Notiz genau einmal nach (Stand
der Suche, „Ähnliches“). Wird die Seite schon „wartend“ geöffnet, lädt sie
einmal nach 3 s nach: Ein Ereignis zwischen dem Rendern auf dem Server und dem
Zuhören im Browser ginge sonst verloren (im E2E-Gesamtlauf aufgefallen, das
Abzeichen blieb bis zum Minuten-Netz stehen). Andere Nutzer von `AutoRefresh` (Listen, Abruf,
Transkript) behalten das Netz alle 15 s. `INDEX_STATE_LABEL` bleibt für MCP und Technik;
die Oberfläche beschriftet ohne Fachwort (`INDEX_STATE_TEXT` in
`components/content/index-status.tsx`: „wird für die Suche vorbereitet“,
„durchsuchbar“, „nicht durchsuchbar“, „noch nicht durchsuchbar“,
„Fehler“). Listen (Notizen, Dateien, Links, Repos) zeigen das Abzeichen nur,
solange es nicht fertig ist (`IndexBadge quiet`; fertig bleibt ein
verborgenes Element mit `data-state` für die E2E-Tests).

## Extraktion (`lib/rag/extract.ts`)
Text/Markdown/Code direkt: BOM (UTF-8/16), striktes UTF-8, sonst
Windows-1252; NUL-Bytes bzw. >10 % Steuerzeichen = binär. PDF über `unpdf`
(je Seite), DOCX über `mammoth` (HTML → Markdown-Text, Überschriften
bleiben). Unbekannte Endung: als Text, wenn es wie Text aussieht.
Defekte Dateien sind „nicht indexierbar“ mit Grund, kein Fehler: Der
Inhalt liegt im Speicher, ein Fehler von pdf.js bzw. mammoth liegt also an
der Datei, und ein Wiederholen änderte nichts („PDF ist
passwortgeschützt.“, „PDF ist beschädigt oder kein gültiges PDF.“,
„Word-Dokument ist beschädigt …“). Dasselbe Ergebnis sehen `get_file` und
`get_transfer_item` (MCP) als Hinweis neben den Metadaten. Testdateien:
`makeBrokenPdf()` und `makePdf(…, { passwordProtected: true })` in
`tests/support/fixtures.ts`.
Höchstens 2 Mio. Zeichen je Quelle (Rest abgeschnitten, Hinweis im
Status); Dateien über 50 MB werden nicht indexiert.

Im Worker laufen PDF- und DOCX-Auszug in einem eigenen Thread
(`lib/rag/extract-safe.ts` → `lib/compute/host.ts`, Zeitlimit 180 s,
Speichergrenze 1 GB; Zeitlimit/Speicher = „nicht indexierbar“ mit Grund),
Issue #60. Die Speichergrenze wirkt nur, solange der Worker ohne
`--max-old-space-size` (auch in `NODE_OPTIONS`) läuft: Der Schalter gilt in
Node für alle Threads und geht vor; der Stack setzt ihn nicht. Der Auszug liefert zusätzlich PDF-Eckdaten (`DocumentMeta`) und
das Kennzeichen „Scan“ samt Seiten ohne Textebene; daraus entstehen
Erstauswertung und Texterkennung ([erstauswertung.md](erstauswertung.md)).
Erkannter Text (`FileOcr`) füllt beim Laden die leeren Seiten
(`mergeOcr` in `lib/content/sources.ts`). `runIndexJob` ruft nach dem
Laden `opts.onLoaded` (Worker: Erstauswertung) — vor dem Abschnitt
„Automatische Kurzfassung“, damit ein neuer Kurzauszug im selben Lauf in
den Index geht. `removeIndex` löscht auch `SourceInsight` und
`SourceCalendarEntry` der Quelle.

## Zerlegung (`lib/rag/chunk.ts`)
e5-small verarbeitet ≤ 512 Tokens. Text: Ziel ~1200, höchstens 1600
Zeichen, Überlappung bis 200 Zeichen (ganze Absätze/Sätze vom Ende des
vorigen Chunks). Markdown: an Überschriften (außerhalb von Code-Blöcken),
Überschriftenpfad in `metadata.heading`. Code: ~1000 Zeichen bzw.
höchstens 80 Zeilen, bevorzugt an Leerzeilen, 4 Zeilen Überlappung,
`metadata.lineStart/lineEnd`. PDF: je Seite, `metadata.page`. Transkript
einer Audio-/Videodatei (Format `transcript`, [transkription.md](transkription.md)):
Abschnitte zu ~1200 Zeichen zusammengefasst, `metadata.time` = Beginn in
Sekunden; die Datei-Quelle hängt im Treffer `#t=<s>` an den Link
(`describeChunk`), die Position heißt „Transkript bei m:ss“. Ein Link mit
YouTube-Transkript liefert neben seinem Markdown-Dokument die Abschnitte im
Feld `transcript` von `LoadedSource`; `runIndexJob` hängt deren Chunks
(`chunkTranscript`, mit `time`) hinten an, die Link-Quelle setzt im Treffer
ebenfalls `#t=<s>` ([links.md](links.md#youtube-untertitel)). Die
Kurzfassung bekommt den Transkript-Text mit. Eingebettet
wird `passage: <Titel > Überschriften>\n<Inhalt>`; gespeichert wird nur
der Inhalt (Volltext und Ausschnitt).

## Embedding (`lib/rag/embedder.ts`)
`Xenova/multilingual-e5-small`, q8, 384 Dimensionen, normalisiert. Ein
Modell je Prozess, erst beim ersten Bedarf geladen (Worker: Passagen in
Stapeln zu 4 — gemessen am schnellsten — in einem dauerhaften
Einbett-Thread, Issue #60; Web-Prozess: Anfragen mit `query: `). Lokal lädt
`@huggingface/transformers` das Modell einmalig nach
`TRANSFORMERS_CACHE_DIR`; im Image ist es eingebacken.

## Quellen-Registry (`lib/rag/sources.ts`)
```ts
interface SourceProvider {
  type: ChunkSourceType;              // "NOTE" | "FILE" | "DIAGRAM" | "REPO" | "BOOKMARK"
  label: string;                      // „Notiz“
  load(id): Promise<LoadedSource | null>;     // Text + Ort; null = weg
  scope(id, tx?): Promise<{ projectId; topicId; updatedAt } | null>;
  describe(ids): Promise<Map<id, { title; href; projectId; topicId }>>;
  index?(id, { signal?, log?, embed? }): Promise<IndexOutcome>;   // eigener Lauf
  describeChunk?(desc, { sourcePath, metadata }): { title; href }; // je Chunk
}
LoadedSource = { projectId, topicId, updatedAt, title, metadata? }
  & ({ document: ExtractedDocument; truncated? } | { unsupported: string })
```
Notizen und Dateien: `lib/content/sources.ts` (Notizen samt Abschnitt „Anmerkungen zu Aufgaben“ mit allen [Anmerkungen](aufgaben.md#anmerkungen), auch verwaisten — keine eigene Quellart, Treffer führen zur [Aufgabe](#treffer-in-anmerkungen); Speichern, Zuordnen und Löschen einer Anmerkung rufen `requestIndex` für die Notiz); Grafiken: `lib/diagrams/source.ts`; Links: `lib/bookmarks/source.ts` (Titel, Host, Adresse, Beschreibung; bei eingeschaltetem Abruf zusätzlich der Text der Zielseite als Markdown-Abschnitt „Seiteninhalt“ — Chunks daraus tragen diese Überschrift und werden in Suche und MCP als Seitentext gekennzeichnet; Stand = späterer von `updatedAt` und `fetchedAt`; Treffer verlinken auf den Eintrag in der App, siehe [links.md](links.md)); Repos: `lib/git/index-source.ts`
mit eigenem Lauf (`index`: dateiweise, inkrementell nach Blob-Id,
`sourcePath` = Dateipfad) und Treffer-Link je Datei samt Zeilen
(`describeChunk`) — siehe [git.md](git.md). `runIndexJob` ruft bei einer
Quellart mit `index` nur diesen auf. **Neue Quellart** (z. B.
Grafiken): Provider schreiben, in `BUILTIN_SOURCES` eintragen, bei jeder
Änderung `requestIndex`, beim Löschen `removeIndex(type, id, tx)`, beim
Verschieben `moveIndex(type, id, { projectId, topicId }, tx)` aufrufen.

## Suche (`lib/rag/search.ts`)
`search(actor, { query, projectId?, topicId?, sourceTypes?, tags?, limit = 10 })`
→ `{ hits: SearchHit[], textOnly }`; je Treffer (`chunkId`, `sourceType`, `sourceId`, `title`, `href`,
`projectId`, `topicId`, `snippet`, `content`, `position { index, heading?,
lineStart?, lineEnd?, page? }`, `score`, `vectorRank`, `textRank`,
`similarity` — Kosinus-Ähnlichkeit, wenn über die Bedeutung gefunden, sonst
`null`).

- **Stichwort-Filter** `tags` (Seite: `?stichwort=`): je Stichwort ein
  `EXISTS` auf `SourceTag` an derselben Quelle in beiden Abfragen; der
  Lesefilter der Chunks bleibt ([stichworte.md](stichworte.md)). Stichworte
  selbst stehen nicht in den Chunks.
- Zwei Abfragen mit je 50 Kandidaten: Vektor (`embedding <=> $q`,
  HNSW-Teilindex, `WHERE embedding IS NOT NULL`, `hnsw.iterative_scan =
  relaxed_order`, `hnsw.ef_search = 200`, `jit = off` — Gründe unter
  [Gemessen](#gemessen-am-27122026-suche-mit-archiv-filter)) und Volltext (`tsv @@ to_tsquery('simple', …)`, Wörter mit
  ODER, ab 4 Zeichen Präfix, Füllwörter entfernt, Rang `ts_rank_cd`).
- **Ausfall der Bedeutungssuche** (Issue #130): Der Volltext startet sofort,
  neben dem Embedding der Anfrage. Scheitert dieses oder dauert es länger
  als 1,5 s (`EMBED_TIMEOUT_MS`), kommen die Volltext-Treffer allein, mit
  `textOnly: true`; der Fehler steht im Server-Log (`[suche] …`, ohne den
  Suchtext). Gemessen auf dem Entwicklungsrechner: geladenes Modell im
  Median 8 ms, höchstens 160 ms, erstes Laden je Prozess gut 2 s. Die Grenze
  trifft also praktisch nur das erste Laden. Es wird nicht abgebrochen,
  sondern läuft im Hintergrund weiter; die nächste Suche hat das Modell.
  Ein gescheitertes Laden versucht die nächste Suche neu. Fehler der
  Datenbank werfen weiter. Verhalten der Aufrufer:

  | Aufrufer | bei `textOnly` |
  |---|---|
  | `/suche` | Hinweis „Nur Wortsuche: …“ unter dem Formular (`data-testid="search-text-only"`), auch ohne Treffer |
  | `GET /api/search` | Feld `textOnly` in der Antwort |
  | MCP `search` | Hinweis im Textteil und `textOnly: true` in den Daten |
  | KI-Antwort | antwortet aus den Worttreffern, `meta.textOnly`, Zusatz an der Zeile zum Modell |
  | „Ähnliches“ (Seiten, Route, MCP `similar_items`) | nicht betroffen: gespeicherte Vektoren, kein Modellaufruf |
  | Schnellwechsler | nicht betroffen: `ILIKE` auf Titel |
- **Ähnlichkeitsschwelle:** Vektortreffer nur ab Kosinus-Ähnlichkeit
  `SEARCH_MIN_SIMILARITY` (Standard **0,80**; 0 = aus). Ohne Schwelle
  liefert die Vektorsuche für jede Anfrage die nächsten Nachbarn — auch für
  völlig unpassende. Messung mit dem echten Modell (q8) an deutschen
  Beispielen (zehn Abschnitte zu Strom, Git, Rezept, Urlaub, Versicherung …
  plus die Daten der Such-E2E): passende Anfrage → richtiger Abschnitt
  0,82–0,90 (kleinster Wert 0,823), unpassende Anfragen → bester Abschnitt
  0,69–0,81 (z. B. „Präsident von Brasilien“ 0,70, „Origami“ 0,81,
  „Atomkraftwerk“ 0,81). Die Bereiche überlappen nicht, liegen aber eng:
  0,80 verwirft die meisten unpassenden und lässt den passenden Luft; ganz
  knapp darüber liegende Unsinnsanfragen können weiter einen Treffer
  liefern. Der Volltext findet exakte Wörter unabhängig von der Schwelle.
  Diese Schwelle gilt für MCP und `/api/search`; die Suchseite stuft
  danach strenger ein (nächster Punkt).
- **Einstufung der Suchseite** (`lib/rag/relevance.ts`, rein): Für
  „qwertzuiop“ kam mit 0,80 trotzdem ein Treffer (0,805). Nachgemessen mit
  dem echten Modell an einem Alltagsbestand (47 deutsche Notizen, 8 Links,
  55 Abschnitte; bester Abschnitt je Anfrage): Unsinn und fremde Themen
  0,762–0,822 („qwertzuiop“ 0,805, „lorem ipsum dolor“ 0,812, „zzzz“ 0,815,
  „Origami Kranich falten“ 0,822), Umschreibungen ohne gemeinsames Wort mit
  der richtigen Notiz vorn 0,836–0,873, Anfragen mit gemeinsamem Wort
  0,89–0,92. Relative Merkmale (Abstand zum Median bzw. zum Mittelpunkt
  aller Abschnitte) trennten nicht besser und hängen von der Größe des
  Bestands ab. Deshalb feste Stufen für Treffer **nur über die Bedeutung**
  (ohne Wortlaut-Rang): unter `MEANING_MIN` = 0,83 verworfen, bis unter
  `MEANING_STRONG` = 0,85 unter „Weniger passend“, darüber normal. Ein
  Treffer mit Wortlaut-Rang ist immer normal. Eine Quelle zählt nach ihrem
  stärksten Treffer (`splitGroups`). Ist `SEARCH_MIN_SIMILARITY`
  ausdrücklich gesetzt, ersetzt der Wert die 0,83 (`meaningMin`). Grenzen:
  Die Werte liegen eng (Abstand 0,008 nach unten, 0,006 nach oben); in einem
  viel größeren Bestand steigt der beste Unsinn-Wert etwas — dann landet
  Unsinn eher unter „Weniger passend“ als in der Hauptliste. Umschreibungen,
  bei denen die richtige Notiz schon vorher nicht vorn lag („Mittel gegen
  Kreuzweh“ 0,804), bleiben unauffindbar.
- **MCP** (`search`) behält 0,80: Fragen eines Assistenten sind lang und
  treffen die richtige Stelle teils nur knapp (gemessen 0,821 für „Feier
  für die Tochter organisieren“ → Kindergeburtstag), und der Assistent
  beurteilt die Passung selbst. Reine Bedeutungstreffer unter 0,85 tragen
  dort `weakMatch: true` und im Text „weak match“ — gekennzeichnet, nicht
  weggelassen.
- **Titel im Volltext:** Der erste Abschnitt jeder Quelle (bei Repos: jeder
  Datei) trägt zusätzlich `metadata.title` im `tsv`, Gewicht A (Trigger,
  Migration `20261129110000_chunk_tsv_title`; bestehende Abschnitte wurden
  nachberechnet). Nur der erste, damit ein Titelwort nicht alle Abschnitte
  einer Quelle in die Kandidaten spült.
- Zusammenführung per Reciprocal Rank Fusion (k = 60, `lib/rag/rrf.ts`),
  höchstens 3 Treffer je Quelle (bei Repos: je Datei, `sourcePath`).
- **Rechte:** `readableScope(actor)` steht als Bedingung direkt in beiden
  SQL-Abfragen (Projekt lesbar und Topic nicht verborgen, oder Topic
  einzeln lesbar) — nie nachträglich gefiltert. API-Keys wirken über ihre
  Scopes. Alle Eingaben als Parameter (`Prisma.sql`).
- Titel und Links kommen zur Suchzeit aus der Registry (aktuelle Namen).
- **Automatische Kurzfassung:** Gibt es für eine Quelle eine Kurzfassung
  (`SourceSummary`, LLM vor regelbasiert, [llm.md](llm.md)), hängt
  `runIndexJob` an ihre Abschnitte einen weiteren mit der Überschrift
  „Automatische Kurzfassung“ (Kurzfassung + „Stichworte: …“) — ohne die
  Zerlegung zu ändern. So findet die Suche Quellen auch über ihre
  Stichworte. `removeIndex` löscht die Kurzfassungen mit. Nach erfolgreicher
  Indexierung stößt der Handler `rag.index` ggf. eine neue Kurzfassung an
  (`requestSummaryAfterIndex`).

**Oberfläche:** `/suche` (GET-Formular, Filter Projekt, Topic, Art — Notizen, Dateien, Grafiken, Repos, Links;
Treffer mit Ausschnitt, Position, Sprung zur Quelle; Treffer aus dem abgerufenen Text einer Link-Zielseite heißen
„Aus dem Text der abgerufenen Zielseite“, Treffer aus der Kurzfassung „Aus der automatisch erzeugten Kurzfassung“).
Nur die Darstellung bereitet auf (`lib/rag/excerpt.ts`, rein; API und MCP
liefern `snippet`/`content` unverändert): je Quelle eine Karte
(`groupHits`, Schlüssel Art + Kennung + Titel, also Repo-Dateien getrennt),
bester Treffer oben (trifft die Suche neben der Kurzfassung auch den
eigentlichen Text, ist dessen Stelle die Hauptfundstelle, weil nur sie zur
Seite, Zeile oder Zeitmarke führt), weitere Fundstellen als kurze Zeilen mit eigenem
Sprungziel (Notizen: Anker der letzten Überschrift `#abschnitt-…`, Repos:
Datei und Zeilen); Auszug aus `content` — bei Notizen, Links und
`.md`-Dateien ohne Markdown-Zeichen (`markdownToPlain`: Überschriften,
Listen, Aufgabenboxen, Betonung, Links, Tabellen; Codeblöcke als „[Code]“,
Mermaid als „[Diagramm]“), dann um das erste Suchwort gekürzt; Suchwörter
per `highlightParts` in `<mark>` (nur Textknoten, kein
`dangerouslySetInnerHTML`); „Relevanz · Bedeutung · Wortlaut“ hinter
„Details“. Verworfene Treffer fallen vor dem Bündeln weg (`keepHits`);
schwache Quellen stehen unter der Überschrift **Weniger passend**
(`data-testid="search-results-weak"`, mit Hinweis, dass die Wörter nicht
vorkommen; ohne passende davor beginnt er mit „Nichts passt genau.“).
Keine Treffer: „Keine Treffer. Versuch es mit anderen Wörtern“, bei
gesetzten Filtern „… oder weniger Filtern“.
Liegt ein Treffer an einem Ort mit „Fragen beantworten“, erscheint darüber der
Abschnitt **Antwort** mit „Antwort erzeugen“ ([llm.md](llm.md), Funktion A).
`GET /api/search?q=&projectId=&topicId=&type=NOTE&type=FILE&limit=` (Sitzung,
`{ hits, textOnly }`, 401 ohne Anmeldung).

### Treffer in Anmerkungen

Abschnitte aus Anmerkungen erkennt die Suche am Überschriftenpfad „… ›
Anmerkungen zu Aufgaben › <Wortlaut der Aufgabe>“ (`remarkTargets` in
`lib/tasks/remark-text.ts`): Der Treffer bekommt `remark` (Id und Text der
Aufgabe), `href` führt zu `/aufgaben/<id>`, bei einer verwaisten Anmerkung zum
Abschnitt in der Notiz. `/suche` schreibt „Aus der Anmerkung zur Aufgabe
‚…‘“, MCP `search` liefert `fromTaskRemark`. Keine Aufgaben-Id im Index, weil
Aufgaben ihre Id wechseln können, ohne dass der Text sich ändert. Hat sich der
Wortlaut seit der Indexierung geändert oder steht er in der Notiz an mehreren
Anmerkungen, bleibt es beim Treffer zur Notiz. Überschriften *in* einer
Anmerkung stuft der Index-Text unter ihre Aufgabe (`nestHeadings`); vor
diesem Paket indexierte Anmerkungen mit eigenen Überschriften werden erst mit
der nächsten Indexierung der Notiz ganz erkannt.

## Ähnliches

Zu einer Quelle die ähnlichsten anderen über die gespeicherten Vektoren
(ohne Modellaufruf, Rechtefilter im SQL, eigene Schwelle 0,895 mit
Messwerten): [aehnliches.md](aehnliches.md).

## Schnellwechsler

Springen statt suchen (Strg/⌘+K, `/` außerhalb von Eingabefeldern, Knopf
„Suchen oder springen …“ in der Seitenleiste, Lupe am Handy):
`components/shell/quick-switcher.tsx`, einmal im App-Layout.

- **Bedienung:** modaler `<dialog>` (Browser hält den Fokus darin, Escape
  schließt, Fokus zurück zum Auslöser; am Handy Vollbild). Eingabe
  `role="combobox"` mit `aria-controls`/`aria-activedescendant`, Liste
  `role="listbox"` mit Gruppen (`role="group"`, beschriftet) und Zeilen
  `role="option"`/`aria-selected`. Pfeiltasten (umlaufend), Enter, Klick.
  Leeres Feld: „Zuletzt besucht“ (eigene `PlaceVisit`, jüngste zuerst,
  höchstens sechs) und die Bereiche.
- **Editor hat Vorrang:** Strg+K in CodeMirror ist „Link einfügen“ (der
  Editor ruft `preventDefault`); zusätzlich ignoriert der Schnellwechsler
  Strg+K aus bearbeitbaren Flächen. `/` nur außerhalb von Eingabefeldern.
- **Treffer im Browser** (`lib/navigation/switcher.ts`, rein): Projekte und
  Topics aus den schon geladenen Daten der Seitenleiste (Topic auch über
  „Projekt Topic“), Seiten der App (alle Bereiche — auch ausgeblendete —,
  Neuigkeiten, alle erlaubten Einstellungs- und Verwaltungsseiten samt
  Stichworten). Wortanfang vor Wortmitte, je Gruppe höchstens sechs.
- **Titel vom Server:** `GET /api/schnellwechsler?q=` (ab zwei Zeichen,
  180 ms entprellt, ältere Anfragen abgebrochen) →
  `quickSwitchSearch` (`lib/navigation/quick-switch.ts`): zod (2–100
  Zeichen), nur Web-Sitzung (`requireActor`; API-Key-Akteure lehnt der
  Dienst zusätzlich ab), Ratenbegrenzung `lookup`, Filter `readableWhere`.
  Je Art (Notiz, Datei, Link, Grafik, Repo) eine Abfrage
  `ILIKE '%…%'` auf Titel bzw. Name, `LIMIT 4`, zuletzt geänderte zuerst;
  `%`, `_` und `\` werden maskiert. Gestützt durch Trigramm-GIN-Indizes
  (`pg_trgm`, Migration `20261220100000_einstellungen_navigation`). Kein
  Einbettungsmodell, kein Volltext — die letzte Zeile „In allen Inhalten suchen:
  ‚…‘“ führt zu `/suche?q=…`. Kosten je Tastendruck nach dem Entprellen:
  fünf kleine Indexabfragen plus die Rechte (`readableWhere`). Dazu
  Stichworte (`listVisibleTags`, nur über lesbare Quellen, höchstens vier)
  als eigene Gruppe „Stichworte“ mit Ziel `/stichworte/<key>`; die Seite
  „Stichworte“ steht unter den Bereichen (kein Punkt der Hauptnavigation).
- **Ausgabe:** Typ, Titel, Ort („Projekt › Topic“), Adresse der Seite,
  Farbe und Symbol des Projekts. Titel sind Nutzereingaben und werden nur
  als Text gerendert.
- **Tests:** `tests/db/quick-switch.db.test.ts` (eigene Titel, Mitglied
  ohne Topic-Recht, Fremde, privates Projekt auch für Admins, alle Arten,
  Platzhalter als Text, Grenze je Art, Eingabeprüfung, API-Key abgelehnt),
  `tests/misc/preferences.test.ts` (Treffer aus der Navigation),
  `e2e/schnellwechsler.spec.ts` (Projekt, Topic, Seite, Notiz per Tastatur,
  Volltextsuche, Escape mit Fokus zurück, zweite Person findet nichts, 401
  ohne Sitzung, Editor behält Strg+K, `/`, Handy-Vollbild).

**Weitere Dienste** (`lib/rag/indexing.ts`): `requestIndex`, `removeIndex`,
`moveIndex`, `runIndexJob`, `getIndexStatuses(type, ids)`,
`getIndexStatus(actor, type, id)` (VIEWER), `reindexSource(actor, type,
id)` (EDITOR, AuditLog `index.request`). Sammelimport: `@/lib/rag`.

**Tests:** `tests/rag/chunk-extract.test.ts`, `tests/rag/search-pure.test.ts`
(RRF, Anfrage, Ausschnitt), `tests/rag/excerpt.test.ts` (Markdown entfernen,
Hervorheben, Bündeln, Anker), `tests/rag/relevance.test.ts` (Einstufung mit
den gemessenen Werten, Untergrenze aus der Umgebung, Gruppen), `tests/db/content-rag.db.test.ts`
(Indexierung, Rechtefilter inkl. Topic-Rolle NONE und API-Key-Scope, mit
Ersatz-Embeddings), `tests/db/search-quality.db.test.ts` (unpassende
Anfrage liefert nichts, ohne Schwelle schon; Ähnlichkeit am Treffer, `null`
bei reinem Wortlaut; Titel im Volltext; Embedding wirft bzw. hängt:
Volltext-Treffer mit `textOnly`, Rechtefilter gilt; Normalfall mit Rängen
und Score der Fusion),
`tests/db/search-archive.db.test.ts` (2000 ähnlichere Abschnitte scheitern am
Filter: Archiv, Ort und Leserecht verdecken den passenden Eintrag nicht; über
den Vektorindex erzwungen, mit Gegenprobe),
`e2e/suche.spec.ts` (echtes Modell, sinngemäße deutsche Fragen, unpassende
Fragen ohne Treffer, zweiter Nutzer ohne Recht, „Details“; Auszug ohne
Markdown, Hervorhebung, gebündelte Fundstellen mit Sprung zum Abschnitt), `e2e/grafiken-suche.spec.ts`
(Mermaid-Grafik mit eindeutigem Begriff: nach der Indexierung gefunden,
Treffer führt zur Grafik).

## Archiv und Ausgeblendetes

Filter „Ort“ der Suchseite ist die Ortswahl (`SearchPlaceFilter`, schreibt
weiter `projekt` und `topic`). Bis die Ortswahl geladen ist (und ohne
JavaScript), stehen dort zwei Auswahlfelder in zwei gleich breiten Spalten,
genauso hoch wie die Ortswahl. Brächen sie um, sprängen die Treffer darunter
beim Wechsel, und ein Klick in diesem Moment ginge verloren (Issue #196, Test in
`e2e/suche.spec.ts`). Am Handy stehen Ort, „Archiv einschließen“
und Quellart hinter dem Knopf „Filter“ (`components/search/search-filters.tsx`,
`aria-expanded`; die Felder bleiben im Formular), daneben die gesetzten
Filter als Kurztext (`activeSearchFilters`, `lib/rag/filter-summary.ts`,
Test `tests/rag/filter-summary.test.ts`); ab Tablet-Breite immer offen. „Archiv einschließen“ (Standard an; nur ein
abgeschicktes Formular ohne Haken schließt aus, `search({
excludeProjectIds })`): Treffer aus archivierten und selbst ausgeblendeten
Projekten bleiben auffindbar, sind gekennzeichnet („archiviert“,
„ausgeblendet“) und stehen hinter den übrigen — so findet man altes Wissen,
ohne dass es laufende Arbeit verdrängt.

### Archivierte Topics, Notizen und Links

`search()` lädt die Sichten (`listVisibleProjects`, je Darstellung gemerkt)
statt nur `readableScope` und kennt damit archivierte Projekte und Topics
ohne weitere Abfrage. Jeder Treffer trägt `archived` (Projekt, Topic oder
die Quelle selbst — `SourceDescription.archived` aus `describe()` der
Notizen und Links). Die Suchseite und MCP `search` stellen solche Treffer
nach hinten und kennzeichnen sie. Mit `excludeArchived` (Haken „Archiv
einschließen“ aus, MCP `include_archived=false`) kommen drei Bedingungen in
beide Abfragen: Projekt-Ids und Topic-Ids als Parameterlisten (wenige
Zeilen) und für Notizen/Links `NOT EXISTS (… "Note"/"Bookmark" … WHERE id =
"Chunk"."sourceId" AND "archivedAt" IS NOT NULL)` — je Kandidat ein
Primärschlüssel-Zugriff oder, nach Wahl des Planers, einmal die Liste der
archivierten Ids. Bewusst kein Merkmal am Chunk: Archivieren bettet
so nichts neu ein und ändert keine Chunk-Zeile; der HNSW-Weg filtert wie
bisher iterativ (`iterative_scan`), die Bedingung kommt nur mit dem Filter
dazu. „Ähnliches“ (lib/rag/similar.ts) liest dafür `topicId` am Chunk und
einmal die archivierten Ids der Kandidaten.

### Gemessen am 27.12.2026: Suche mit Archiv-Filter

`scripts/measure-search.ts` (Issue #125) legt in einer eigenen
Paket-Datenbank einen künstlichen Bestand an, schneidet die Abfragen von
`search()` mit und wiederholt sie mit `EXPLAIN (ANALYZE, BUFFERS)`:
`npx tsx scripts/measure-search.ts --db digitalbrain_<paket> [--notizen
50000]`. Es leert die Datenbank und verweigert deshalb alles außer einer
Paket-Datenbank auf localhost ohne fremde Inhalte.

Bestand **klein**: 5000 Notizen, 1000 Links, 417 Dateien, 8 Repos = 17 948
Abschnitte. **Groß**: das Zehnfache, 179 066 Abschnitte. 12 Projekte mit je
8 Topics; 12 Anfragen, je 5 Wiederholungen. PostgreSQL 17.12, pgvector 1.0.0.
Vektorabfrage warm, Median / p95 in ms, Zugriff auf alles, „ohne Archiv“
(der Filter ist an); „vorher“ ist der Stand mit JIT und `ef_search` 100:

| Archiviert (Anteil der Abschnitte klein/groß) | klein vorher | klein jetzt | groß vorher | groß jetzt |
|---|---|---|---|---|
| nichts | 16 / 127 | 2,3 / 110 | 37 / 285 | 18 / 247 |
| üblich: 2 Projekte, 5 Topics, 5 % der Notizen und Links (21/23 %) | 54 / 57 | 43 / 45 | **258 / 468** | **3,2 / 207** |
| fast alles, über Projekte und Topics (98/97 %) | 21 / 23 | 10 / 11 | 322 / 331 | 120 / 150 |
| fast alles, 97 % der Notizen und Links einzeln (66 %) | 18 / 128 | 4,9 / 120 | 71 / 314 | 46 / 279 |

Zum Vergleich „mit Archiv“ (Standard), unabhängig vom Archiv-Zustand: klein
43 / 46, groß 2 / 215. Person mit nur drei Topics: klein höchstens 2, groß
höchstens 20, in jeder Stellung. Volltext: klein höchstens 2,2 / 6, groß
höchstens 22 / 85.

- **Plan:** Im großen Bestand bleibt der Vektorindex mit Archiv-Filter in
  Gebrauch. Exakt gelesen wird, wenn fast alle Orte archiviert sind (richtig
  so: wenige Zeilen bleiben übrig) und bei wenigen lesbaren Topics (Index
  `projectId, topicId`). Im kleinen Bestand liegen beide Wege in den
  geschätzten Kosten nah beieinander; der Planer liest dort auch ohne
  Archiv-Filter meist alles, vollständig und in rund 45 ms.
- **JIT:** Der Filter hebt die geschätzten Kosten über die Schwelle, ab der
  PostgreSQL die Abfrage zur Laufzeit übersetzt. Das dauerte bis gut 200 ms
  bei 4 ms Arbeit, daher `SET LOCAL jit = off` in der Vektorabfrage.
- **`ef_search` 200:** Mit 100 traf der Index vereinzelt die falsche Gegend
  und verfehlte fast alle nahen Treffer, mit und ohne Archiv-Filter. Je 240
  Anfragen gegen das exakte Ergebnis, dieselben Indexbauten: groß 88–89 %
  der Treffer mit 100, 95–96 % mit 200 (zwei Bauten; Anfragen mit weniger
  als der Hälfte: 10 von 480, danach 3), klein 99,5–99,8 % gegen 100 %
  (fünf Bauten). Kosten etwa 1 ms je Suche.
- **Fremde Anfragen** ohne 50 Treffer über der Schwelle sind die p95-Werte:
  Der Index sucht weiter bis `hnsw.max_scan_tuples` (20 000 Abschnitte).
- **Grenze:** Stehen mehr als rund 20 000 *ähnlichere* Abschnitte vor dem
  Ziel, die alle am Filter scheitern, findet der Vektorindex es nicht mehr
  (geprüft: 15 000 gefunden, 25 000 nicht). Erst Bestände oberhalb dieser
  Größe können das treffen; der Volltext findet Wörter weiterhin. Die Grenze
  auf 200 000 zu heben kostete im großen Bestand gut 3 s je fremder Anfrage
  und ist deshalb nicht geschehen.
- **Aussagekraft:** Künstliche Vektoren (Kosinuswerte wie bei e5 gemessen,
  Themen aber gleichmäßig verteilt) und erfundene Wörter; vier schnelle Kerne
  statt eines NAS. Übertragbar sind Pläne und Verhältnisse, nicht die
  Millisekunden und Trefferquoten.
