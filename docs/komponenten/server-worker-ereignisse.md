# Server, Worker, Warteschlange, Ereignisse, Echtzeit

## Server (`server.ts`)
Startet Next.js (dev: `npm run dev` = `tsx server.ts`; prod: `npm start` =
`node dist/server.js`, gebündelt von `scripts/build-server.mjs`, das ohne
Angabe `NODE_ENV=production` setzt). Zwei Andockstellen, die server.ts nie
ändern müssen:
- **`/git/…`** → `handleGitHttp(req, res)` aus `lib/git/http.ts`, vor Next,
  roher Datenstrom: Git Smart-HTTP ([git.md](git.md)).
- **WebSocket-Upgrade `/api/ws`** → `handleRealtimeUpgrade(req, socket, head)`
  aus `lib/realtime/upgrade.ts` (Echtzeitkanal, unten). Beim Beenden ruft
  der Server `closeRealtime()`. Andere Upgrades (HMR im Dev-Modus) bedient
  Next. Der WebSocket läuft nur über `server.ts` — `next start`/`next dev`
  allein haben keinen.
- **Umgebung im Dev-Modus** (`lib/next-env.ts`, `trackNextEnv` um `next()` und
  `prepare()`): Eine geänderte `.env` lädt Next bei laufendem Server neu, ohne
  seine eigenen Startwerte zu verlieren ([entwickeln.md](entwickeln.md)). In
  Produktion wirkungslos.
- **Verbindungsabbruch** (`lib/http-abort.ts`, `guardClientAbort` je
  Anfrage): Next.js entfernt beim Lesen des Rumpfs einer Server Action alle
  'error'-Listener des Requests, die Antwort (Redirect-Rendern) läuft aber
  noch. Trennt der Browser in dieser Lücke, erzeugte Node früher
  `uncaughtException: [Error: aborted] { code: 'ECONNRESET' }` (im E2E-Lauf
  reproduzierbar mit „Projekt löschen“ am Ende von `e2e/projects.spec.ts`).
  Der Schutz setzt einen Listener und beim Schließen einer unfertigen
  Antwort erneut; Client-Abbrüche werden nicht protokolliert. Uploads
  (`stageBlob`) räumen ihre temporäre Datei bei abgebrochenem Datenstrom
  selbst weg.

## Warteschlange (`lib/jobs`)
- `enqueue(type, payload, { runAt?, maxAttempts?, dedupeKey?, db? })` —
  meldet per NOTIFY `job.enqueued`. `dedupeKey`: höchstens ein offener Job
  (Teilindex).
- `claimJobs(workerId, types, limit)` — `FOR UPDATE SKIP LOCKED`,
  zählt `attempts` hoch. `nextRunAt(types)` — frühestes `runAt` wartender
  Jobs (für die Pause des Workers).
- **Vorziehen per `updateMany`** (Dedupe-Treffer, z. B. „Jetzt abrufen“
  beim Spiegel, Push-Ziel, Kurzfassung, Vorschläge, Bildmodell): danach
  `wakeIfDue(type, runAt, anzahl)` — ist der Job jetzt fällig, weckt ein
  NOTIFY den Worker; sonst wartete er bis zum Rückfall-Abruf.
- `completeJob(id)`, `failJob(job, err)` — Wiederholung mit Backoff
  (10 s · 2^(n−1), höchstens 1 h), nach `maxAttempts` `FAILED`.
- **Zurückstellen:** Wirft ein Handler `JobDeferredError(runAt, grund)`,
  setzt der Runner den Job mit `deferJob` wieder auf PENDING ab `runAt`;
  der Versuch zählt **nicht** (`attempts` − 1), `lastError` beginnt mit
  „Zurückgestellt:“. Für Abhängigkeiten, die zeitweise fehlen dürfen (ein
  ausgeschalteter Rechner mit LLM, [llm.md](llm.md)) — ohne Fehlschlag-Sturm
  und ohne Jobs als FAILED zu verbrennen.
- `recoverStaleJobs(ms)`, `purgeFinishedJobs(ms)`.
- Job-Typen per Declaration Merging in `lib/jobs/types.ts`
  (`interface JobPayloads`), Konvention `<bereich>.<aufgabe>`.
- **Wiederkehrende Jobs** (`lib/maintenance/periodic.ts`): Der Worker
  prüft beim Start und danach jede Minute (`startPeriodicScheduler`), ob
  jede Aufgabe aus `PERIODIC_TASKS` einen offenen Job (PENDING/RUNNING)
  ihres Typs hat; sonst stellt er einen ein — fällig ein Intervall nach dem
  Ende des letzten Laufs (erledigt **oder** endgültig gescheitert), ohne
  früheren Lauf sofort; dedupeKey `periodic:<typ>`. Ein endgültig
  gescheiterter Job verhindert also keine weiteren Läufe. Aufgaben:
  `maintenance.cleanup` (6 h), `drops.cleanup` (1 h, Schlüssel
  `drops:cleanup` wie die Selbst-Neuplanung), `git.mirror.ensure` (15 min,
  `ensureMirrorSchedules`: jeder Spiegel mit Intervall ohne offenen
  `git.mirror.sync` bekommt einen, fällig `lastSyncedAt` +
  `syncIntervalMinutes` (Standard 60, „nur von Hand“ = kein Intervall),
  überfällige sofort — so werden Spiegel externer Repos von selbst
  abgeholt, auch wenn ihre Selbst-Neuplanung verloren ging), `maintenance.purge-jobs` (24 h: erledigte Jobs
  nach 7 Tagen, gescheiterte nach 30 Tagen löschen), `tasks.backfill` (6 h),
  `reminders.run` (5 min, Erinnerungen per Web-Push,
  [erinnerungen.md](erinnerungen.md)). Jobs, die sich selbst
  neu planen (Spiegel, Transfer), dürfen das weiter tun — ein offener Job
  gleich welcher Herkunft genügt. Neue Aufgabe: Eintrag in
  `PERIODIC_TASKS`, Handler im Worker.

## Worker (`worker/`)
`npm run worker` bzw. Container `worker`. Handler-Registry:
`worker/handlers/<bereich>.ts` (system, rag, git, drops, content, maintenance, bookmarks, reminders, llm, github-backup, transcription), vereinigt
in `worker/handlers/index.ts` (doppelte Typen = Fehler). Schleife in
`worker/runner.ts`: wacht per LISTEN sofort auf (auch ein Weckruf während
einer Datenbankabfrage geht nicht verloren). Ohne Arbeit schläft er bis zum
frühesten `runAt` wartender Jobs seiner Typen (mindestens 200 ms), höchstens
`WORKER_POLL_MS` (Standard 15 s) — geplante Jobs (Entprellung, Backoff,
Zurückstellen, verzögerte Läufe) melden sich nicht per NOTIFY, laufen so aber
pünktlich. Das Intervall ist nur Rückfall für verpasste Ereignisse und
ohne NOTIFY vorgezogene Jobs. Nach einem Fehler der Schleife höchstens 10 s
Pause. `WORKER_CONCURRENCY` parallel; verwaiste Jobs nach 30 min
wieder eingereiht. SIGTERM: keine neuen Jobs, laufende beenden
(`ctx.signal`), dann Exit.

**Nach hartem Ende** (Stromausfall, Speichermangel, `docker kill`; Issue #189)
bleiben Jobs `RUNNING` und Arbeitsdateien liegen. Die Oberfläche zeigt einen
solchen Auftrag wie einen laufenden („Texterkennung läuft …“). Der Worker räumt
beim Start auf, bevor er selbst Jobs holt:
1. `requeueOwnOrphans` (`lib/jobs/orphans.ts`): Jobs, deren `lockedBy` den
   eigenen Rechnernamen und einen nicht mehr laufenden Prozess nennt (oder die
   eigene Prozessnummer, die der Vorgänger im Container meist auch hatte), sind
   nach der üblichen Pause (10 s, 20 s …) wieder dran; der Versuch zählt.
2. `cleanupWorkDirsAtStart` (`lib/maintenance/work-dirs.ts`): Arbeitsordner ohne
   laufenden Auftrag löschen ([betrieb.md](betrieb.md#aufräumen-verwaister-daten-libmaintenancecleanupts)).

Bei den **30 Minuten** bleibt es für:
- Jobs eines anderen Rechners, auch eines neu erstellten Containers (anderer
  Name): Ob er noch arbeitet, ist nicht festzustellen. Kürzer geht die Frist
  nicht für alle, weil nur lange Läufe `lockedAt` auffrischen; ein großer
  Index-Lauf liefe sonst doppelt.
- Jobs ohne verbleibenden Versuch. Ein Auftrag, der den Worker selbst abstürzen
  lässt, risse ihn sonst nach jedem Neustart gleich wieder mit. Das gilt immer für
  `github.backup` (ein Versuch).

Voraussetzung: Zwei Worker in getrennten Containern tragen nicht denselben
Rechnernamen (kein festes `hostname:`, kein `network_mode: host` mit mehreren
Workern); im Stack ist das so.

**Bahnen:** `worker/index.ts` startet zwei Schleifen. Die allgemeine Bahn
(`handlers`, `WORKER_CONCURRENCY`) holt alle Typen außer den langen
Läufen; eine eigene Bahn (`transcriptionLaneHandlers`,
`TRANSCRIPTION_CONCURRENCY`, Standard 1, Log-Präfix
`[worker:transkription]`) holt nur `transcription.run` und `ocr.run`. So
belegt eine stundenlange Transkription oder ein langer Scan keinen Platz der
allgemeinen Bahn ([transkription.md](transkription.md),
[erstauswertung.md](erstauswertung.md)). Die Arbeit läuft dort in
Kindprozessen; der Job frischt `lockedAt` jede Minute auf.

**Rechen-Threads (Issue #60):** Textauszug aus PDF/DOCX läuft im Worker je
Aufruf in einem frischen Worker-Thread mit Zeitlimit und Speichergrenze,
das Einbetten in einem dauerhaften Thread (`lib/compute/host.ts`, nur im
Worker eingeschaltet; Bündel `dist/compute-thread.js`). Die
Ereignisschleife bleibt frei: Während ein 300-Seiten-PDF indexiert wird,
kommen andere Jobs binnen Millisekunden dran
(`tests/db/worker-responsive.db.test.ts`).

Job-Typen bisher: `system.noop`, `rag.index` (`{ sourceType, sourceId }`,
dedupeKey `index:<TYPE>:<id>`, siehe [rag-suche.md](rag-suche.md)),
`git.mirror.sync` (`{ repoId }`, dedupeKey `mirror:<id>`, plant sich im
Intervall selbst neu, siehe [git.md](git.md)), `git.mirror.ensure`
(regelmäßig, verlorene Spiegel-Planung nachholen), `maintenance.purge-jobs`,
`drops.cleanup` (abgelaufene Transfer-Einträge, siehe
[transfer.md](transfer.md)), `maintenance.cleanup` (`{ reason? }`,
verwaiste Dateien/Repos/Indexzeilen/Verweise und abgelaufene Einträge des
AuditLog, siehe [betrieb.md](betrieb.md#protokoll-auditlog)),
`content.note-references.backfill` (`{ parserVersion }`, beim Start des
Workers eingestellt, solange der Bestand der Verweise nicht zur
Parserversion passt, siehe [verweise.md](verweise.md)), `bookmark.fetch`
(`{ bookmarkId }`, dedupeKey `bookmark.fetch:<id>`, 3 Versuche — Zielseite
eines Links abrufen, nur bei eingeschaltetem Abruf; der einzige Job, der
ins Internet geht, siehe [links.md](links.md#zielseiten-abrufen)),
`bookmark.fetch.backfill` (`{}`, beim Einschalten: noch nie abgerufene
Links gedrosselt einreihen), `reminders.run` (`{}`, regelmäßig: fällige
Erinnerungen als Web-Push an die Push-Dienste der Browser, siehe
[erinnerungen.md](erinnerungen.md)),
`llm.summary` (`{ sourceType, sourceId,
force? }`, dedupeKey `llm.summary:<TYPE>:<id>`, entprellt; nach erfolgreicher
Indexierung, wenn am Ort eine KI-Auswertung eingeschaltet ist; wartet per
`JobDeferredError`, solange der Endpunkt nicht erreichbar ist, siehe
[llm.md](llm.md)), `llm.summary.backfill` (`{}`, Bestand gedrosselt
einreihen, wenn an einem Ort Zusammenfassen eingeschaltet wird),
`transcription.run` (`{ transcriptId }`, dedupeKey
`transcription:<versions-id>`, eigene Bahn, siehe
[transkription.md](transkription.md)), `transcription.model.download`
(`{ model }`, Whisper-Modell laden und prüfen, nur auf Admin-Aktion),
`capture.voicenote` (**Auslauf** seit 23.12.2026: es entstehen keine
neuen; der Handler verwirft Rest-Jobs der früheren Sprachnotiz ohne
Wiederholung — ohne Handler blieben sie für immer wartend, weil
`claimJobs` nur bekannte Typen holt; kann ab Februar 2027 weg, siehe
[schnelleingang.md](schnelleingang.md#diktieren)),
`github.backup` (`{ targetId }`, dedupeKey `github-backup:<ziel-id>`, ein
Versuch — Sicherung nach GitHub; frischt `lockedAt` alle 5 Minuten auf, damit
lange Läufe nicht als hängengeblieben gelten; geht nach github.com, siehe
[github-sicherung.md](github-sicherung.md)), `insight.analyze`
(`{ sourceType, sourceId }`, Erstauswertung einer Datei bzw. eines Links
ohne Neuindizierung) und `insight.backfill` (`{ ocrOnly?, projectId?, topicId? }`, beim Start des
Workers bei neuem Regelstand, beim Einschalten der Texterkennung bzw. für
einen Ort nach dem Wiederherstellen: Bestand gedrosselt einreihen), `ocr.run` (`{ fileId, sha256, pages? }`,
dedupeKey `ocr:<id>`, Bahn für lange Läufe — Texterkennung eines Scans,
siehe [erstauswertung.md](erstauswertung.md)).

## Ereignisse (`lib/realtime/events.ts`)
Ein NOTIFY-Kanal `digitalbrain_events`, Umschlag `{ type, data, at,
changeId? }` (`changeId`: [eigene Änderungen](#eigene-änderungen)).
`publish(type, data, db?)` (in Transaktionen erst bei COMMIT),
`subscribeEvents()` mit eigener pg-Verbindung und Wiederverbinden
(`onReconnect`). Das Abo liefert `ready`: erfüllt, sobald LISTEN zum ersten
Mal steht (vorher veröffentlichte Ereignisse kommen nicht an). Scheitert das
Verbinden, bleibt `ready` offen, bis ein Wiederverbinden gelingt; abgelehnt
wird es nur, wenn `close()` vorher kommt — ohne unbehandelte Ablehnung, wenn
niemand wartet. Server und Worker warten nicht darauf; Tests warten mit
`await sub.ready` statt fester Pausen. Typen per Declaration Merging (`interface RealtimeEvents`).
Ereignisse tragen nur Kennungen (≤ ~8 KB); Empfänger laden nach und prüfen
Rechte. Typen bisher: `job.enqueued` (intern), `rag.indexed` (`{ sourceType,
sourceId, state }`), `git.pushed` (`{ repoId, projectId, topicId }`),
`git.synced` (`{ repoId, ok, projectId, topicId }`),
`drop.created` / `drop.updated` (`{ userId, dropId }`),
`drop.deleted` (`{ userId, dropIds }`), Notizen und Dateien (`lib/content/events.ts`):
`note.created` / `note.updated` (`{ noteId, projectId, topicId, version }`),
`note.moved` / `note.deleted` (`{ noteId, projectId, topicId }`), entsprechend
`file.created` / `file.updated` (neue Version, umbenannt) / `file.moved` /
`file.deleted` mit `fileId`, Grafiken (`lib/diagrams/events.ts`):
`diagram.created` / `diagram.updated` (`{ diagramId, projectId, topicId,
version }`; auch Umbenennen), `diagram.moved` / `diagram.deleted`, Links
(`lib/bookmarks/events.ts`): `bookmark.created` / `bookmark.updated` /
`bookmark.moved` / `bookmark.deleted` / `bookmark.fetched` (Abruf der
Zielseite abgeschlossen, vom Worker) (`{ bookmarkId, projectId, topicId }`),
`github.backup` (`{ targetId, projectId, topicId, state: queued | running |
done, ok? }`, Sicherung nach GitHub), `transcript.updated` (`{ fileId,
projectId, topicId, state }`, Zustand eines Transkripts), `task.linked`
(`lib/tasks/events.ts`, `{ noteId, projectId, topicId, targetProjectId,
targetTopicId }`: am Ziel hat sich geändert, welche Aufgaben mit ihm verknüpft
sind; `projectId`/`topicId` ist der Ort der Aufgabe). Verschieben an einen anderen Ort meldet je ein
Ereignis mit altem und neuem Ort (beide Listen aktualisieren sich, niemand
erfährt vom jeweils anderen Ort ohne Leserecht dort). Veröffentlicht wird in
der Transaktion der Änderung.

## Echtzeitkanal (`lib/realtime/hub.ts`, `/api/ws`)
**Verbindungsaufbau** (`handleUpgrade`):
1. `Origin` muss die eigene Herkunft sein — Origin aus `AUTH_URL` oder der
   angefragte Host (`X-Forwarded-Host` vor `Host`), sonst **403** (Schutz
   gegen Cross-Site-WebSocket-Hijacking; ohne Origin ebenfalls 403,
   `isAllowedOrigin` in `lib/http/origin.ts`, [http.md](http.md)).
2. Sitzungs-Cookie → `actorFromSessionToken` (gleiche Prüfung wie Seiten
   inkl. MFA): fehlend, unbekannt, abgelaufen, gesperrt oder halbe
   MFA-Sitzung → **401**.
3. Höchstens 10 Verbindungen je Nutzer (**429**), während des Beendens 503.

**Betrieb einer Verbindung:**
- Server-Ping alle 30 s; wer bis zum nächsten nicht mit Pong antwortet,
  wird getrennt.
- Sitzungsprüfung alle 30 s je Sitzung: ungültig (Abmelden, Sperren,
  MFA zurückgesetzt/neu eingerichtet, Ablauf) → Schließen mit **4401**.
  Geänderte Rolle → Akteur aktualisiert, Rechte-Cache des Nutzers geleert.
- Eingehend nur `{"type":"ping"}` (höchstens 1 KB, 30 Nachrichten je 10 s);
  anderes → 1008, Binär → 1003, zu groß → 1009. Der Kanal ist bewusst
  einseitig: Änderungen laufen über Route-Handler mit Rechteprüfung.
- `closeRealtime()`: alle mit 1001 schließen, LISTEN beenden.

**Verteilung** (`lib/realtime/audience.ts`): Der Server abonniert die
Postgres-Ereignisse EINMAL (erst beim ersten Verbinden) und stellt jedes
Ereignis nur Berechtigten zu:
- trägt `data.projectId` (+ optional `topicId`) → nur Verbindungen, deren
  Akteur dort lesen darf (`requireContentRole(…, "VIEWER")`). Die Antwort
  gilt höchstens 30 s ab Beginn der Prüfung und **je Nutzer** (Schlüssel
  Nutzer, Akteur-Art, Rolle, Ort) für alle seine Verbindungen gemeinsam;
  gleichzeitige Prüfungen teilen sich ein Promise. Rollenwechsel und das
  Ende seiner letzten Verbindung leeren den Eintrag, Fehlschläge der
  Prüfung werden nicht gemerkt;
- sonst `data.userId` → nur Verbindungen dieses Nutzers (`drop.*`);
- Sonderfälle mit eigener Auflösung: `rag.indexed` → Ort der Quelle über die
  RAG-Registry (`getSource(type).scope(id)`), dann wie oben;
- **zwei Orte** (`task.linked`, `Audience.alsoScope`): nur Verbindungen, deren
  Akteur **beide** lesen darf. Wer nur das Ziel liest, bekommt gar nichts,
  auch kein leeres Ereignis (es verriete, dass gerade eine unsichtbare Aufgabe
  verknüpft wurde); wer nur die Aufgabe liest, bekommt `note.updated` ohne ein
  Wort über das Ziel. Fehlt einer der Orte im Ereignis, geht es an niemanden.
  Nicht durch zwei Ereignisse mit je einem Ort ersetzen;
- alles andere (z. B. `job.enqueued`) geht nicht hinaus.
Neue Bereiche brauchen für ihre Ereignisse also nichts zu registrieren,
wenn sie `projectId`/`topicId` bzw. `userId` mitschicken. Mehrere
App-Instanzen funktionieren prinzipiell, da jede selbst LISTEN hört. Bricht
LISTEN ab, bekommen nach dem Wiederverbinden alle Verbindungen `resync`.

**Reihenfolge:** Jede Verbindung bekommt die Ereignisse in der Reihenfolge,
in der Postgres sie meldet (bei Transaktionen: Reihenfolge der COMMITs).
Empfänger und Leserechte werden je Ereignis sofort und parallel bestimmt,
zugestellt wird aber über eine Kette nacheinander — sonst überholte ein
schnell geprüftes Ereignis (Cache-Treffer, `userId`) ein langsames (Ort
über die RAG-Registry, Datenbankabfrage). Ein Fehler bei einem Ereignis
hält die Kette nicht an.

**Protokoll** (`lib/realtime/protocol.ts`): Server → Browser `hello`
(`userId`, `heartbeatMs`), `event` (`{ type, data, at, changeId? }`), `pong`,
`resync`; Browser → Server nur `ping`.

**Browser** (`components/realtime/realtime-provider.tsx`, im App-Layout):
eine Verbindung je Tab, Wiederverbinden mit Backoff (1 s … 30 s, Zufall),
sofort bei `online`/Sichtbarwerden, eigenes Lebenszeichen (Ping alle 25 s,
ohne Pong nach 10 s neu verbinden).
- `useRealtime(type, (data, event) => …)` — Ereignis abonnieren.
- `useRealtimeStatus()` — `"connecting" | "open" | "closed" |
  "unavailable"` (ohne Provider).
- `useRealtimeConnect(({ initial }) => …)` — nach jedem (Wieder-)Verbinden
  und bei `resync`: Stand neu laden.

**Live-Aktualisierung** (`components/realtime/live-refresh.tsx`):
`<LiveRefresh types={[…]} ids? projectId? topicId? />` ruft bei passenden
Ereignissen entprellt `router.refresh()` auf (Server-Komponenten neu, Zustand
der Client-Komponenten bleibt) und ebenso nach einem Wiederverbinden.
Eingegrenzt wird nach Ids (Detailseiten) oder Ort (Listen), `task.linked`
nach dem Ziel (`linkedTo`); ohne beides
reagiert die Übersicht auf alle zugestellten Ereignisse. Eingebaut in
Notiz-/Dateiliste und -detail, Notiz-Versionen, Linkliste und -detail, Grafik-Übersicht und
Nur-Lese-Ansicht einer Grafik, Repo-Liste, -Dateien, -Datei, -Verlauf und
die Übersicht. Der Notiz-Editor überschreibt nie: Er zeigt bei
`note.updated` mit höherer Version (bzw. verschoben/gelöscht) den Hinweis
„wurde inzwischen geändert“ mit „Neu laden“ und „als Kopie sichern“; das
(automatische) Speichern meldet über `baseVersion` den Konflikt und hält
an (siehe [notizen.md](notizen.md)). Jeder automatisch gespeicherte Stand
erzeugt ein `note.updated`. Die Grafik-Editoren verhalten sich ebenso
(Hinweis, kein Überschreiben, siehe [grafiken.md](grafiken.md)).

### Eigene Änderungen

Eine Server Action mit `revalidatePath` liefert die neu gerenderte Seite schon
in ihrer Antwort. Ein `router.refresh()` danach und das Ereignis der eigenen
Änderung brächten nur dieselbe Seite noch einmal (Issue #131: drei Ladungen je
Häkchen). Deshalb gilt für Abhaken, „Rückgängig“, „+ Eintrag“, das Speichern
einer Anmerkung, „+ Aufgabe“ und die Schnelleingabe der Übersicht:
- `runOwnChange` (`components/realtime/own-changes.ts`) denkt sich je Änderung
  eine Zufallskennung aus und gibt sie der Action mit; `withChangeId`
  (`lib/realtime/change-id.ts`, geprüft mit zod, über `AsyncLocalStorage`)
  sorgt dafür, dass `publish` sie in den Umschlag legt.
- `LiveRefresh` übergeht ein Ereignis mit einer Kennung **dieses** Tabs, sobald
  die Action erfolgreich geantwortet hat. Trifft es vorher ein, wartet es auf
  die Antwort; scheitert sie oder geht sie verloren, lädt es die Seite doch.
  Andere Tabs und Geräte kennen die Kennung nicht und laden wie immer.
- Nicht über `version` lösen: Anmerkungen und „Checkliste“ melden
  `note.updated` mit unveränderter Version, eine fremde Änderung ginge unter.
- Formulare (`useActionState`): `ownFormAction`
  (`components/realtime/own-form-action.ts`) legt die Kennung als Feld
  `changeId` ins Formular; ohne JavaScript bleibt es die Server Action selbst.
- `router.refresh()` ruft der Auslöser nur auf, wenn der Server einen Fehler
  gemeldet hat. Ohne Echtzeitverbindung ist die eigene Seite damit trotzdem
  aktuell.
- **Nie `router.refresh()` nach einem Verbindungsabbruch:** Next.js weicht bei
  unerreichbarem Server auf ein volles Laden aus, übrig bleibt die Fehlerseite
  des Browsers, Eingaben sind weg. `actionFailure` (`components/connection.ts`)
  macht aus der geworfenen Action eine Meldung (Verbindung, Fehler auf dem
  Server, App inzwischen aktualisiert; Umleitungen fliegen weiter),
  `guardFormAction` dasselbe für Formulare (auch `ActionForm`). Den Stand holt
  `LiveRefresh`: Ging nur die Antwort verloren, zählt das eigene Ereignis; war
  alles weg, lädt es nach dem Wiederverbinden. Wer ohne offene Verbindung doch
  neu laden will, fragt vorher `serverReachable` (`/api/health`).
- Neue Stelle: nur mit einer Action, die bei Erfolg `revalidatePath` für die
  offene Seite aufruft; sonst fehlt die neue Seite ganz.

**Tests:** `tests/misc/connection.test.ts` (Meldungen, Umleitung, Formulare mit
und ohne Browser, Kennung im Formular), `e2e/verbindungsabbruch.spec.ts`,
`tests/realtime/own-changes.test.ts` (Kennung im Umschlag, unbrauchbare
Werte, Ereignis vor der Antwort, gescheiterte Änderung, Verfall),
`tests/realtime/hub-cache.test.ts` (Rechte-Cache: eine Prüfung
je Nutzer statt je Verbindung, geteilte laufende Prüfung, Ablauf nach
`accessCacheMs`, Rollenwechsel, Fehlschlag nicht gemerkt),
`tests/misc/next-env.test.ts` (geänderte `.env` im Dev-Modus),
`tests/misc/http-abort.test.ts` (Abbruch nach entfernten
Listenern), `tests/misc/stage-abort.test.ts` (temporäre Datei weg),
`tests/db/content-events.db.test.ts` (Ereignisse der Notizen und
Dateien: Reihenfolge, Ort, keine Inhalte), `tests/db/diagram-events.db.test.ts`
(Grafiken), `e2e/grafiken-live.spec.ts`, `e2e/live.spec.ts` (zwei
Browser-Kontexte: Liste, Übersicht, Detailseite, Editor-Hinweis),
`tests/misc/pure.test.ts`, `tests/misc/transfer-pure.test.ts`
(Origin, Protokoll, Empfängerkreis), `tests/db/jobs-events.db.test.ts`
(SKIP LOCKED, Backoff, Dedupe, Wiederherstellung, NOTIFY/LISTEN, `ready`
erfüllt bzw. bei `close()` vor LISTEN abgelehnt, Worker, geplanter Job läuft
pünktlich ohne NOTIFY, Pause `idleSleepMs`),
`tests/db/worker-crash.db.test.ts` (hartes Ende: eigene Aufträge sofort, fremde,
lebende und letzte Versuche nicht; Arbeitsordner),
`tests/db/periodic.db.test.ts` (wiederkehrende Jobs: genau ein offener Job,
Neuplanung nach Scheitern, Intervall, alte Jobs löschen),
`tests/db/maintenance.db.test.ts` (Aufräumen inkl. Wettläufe; der
Wettlauf um einen noch nicht festgeschriebenen Inhalt gibt erst frei, wenn
der Aufräumlauf laut `pg_locks` auf die Sperre des Inhalts wartet),
`tests/db/realtime.db.test.ts` (echter `ws`-Client: ohne Cookie / fremder
oder fehlender Origin / halbe MFA-Sitzung / gesperrt abgelehnt;
Kennung einer Änderung kommt an; Nutzer-Ereignisse nur beim Nutzer; Inhalts-Ereignisse nur bei Leserecht;
`task.linked` nur bei Leserecht an Aufgabe und Ziel, sonst kein Frame, auch für
Admins an privaten Projekten; Protokollverstöße; Verbindungslimit; ungültige Sitzung → 4401; Schließen),
`tests/db/realtime-order.db.test.ts` (Reihenfolge unter Last: 630 gemischte
Ereignisse einzeln, in einer Transaktion und parallel, ohne Rechte-Cache —
jede Verbindung sieht sie in Meldereihenfolge).

## Archivierte Projekte

Jobs mit Bezug zu einem Projekt prüfen beim Start, ob es archiviert ist,
und enden dann sauber ohne Arbeit: `git.mirror.sync`, `github.backup`,
`llm.summary`, `bookmark.fetch`, `transcription.run` (Transkript mit
Meldung „archiviert“), `ocr.run`, `insight.analyze`; die Planer (`git.mirror.ensure`,
Nachzieh-Läufe von Kurzfassungen, Erstauswertung und Link-Abruf) lassen archivierte
Projekte aus, `reminders.run` ebenso. Der Suchindex bleibt; Echtzeit-
Ereignisse unverändert.
