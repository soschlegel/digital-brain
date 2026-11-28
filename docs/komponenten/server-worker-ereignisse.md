# Server, Worker, Warteschlange, Ereignisse

## Server (`server.ts`)
Startet Next.js (dev: `npm run dev` = `tsx server.ts`; prod: `npm start` =
`node dist/server.js`, gebündelt von `scripts/build-server.mjs`, das ohne
Angabe `NODE_ENV=production` setzt). Zwei Andockstellen, die server.ts nie
ändern müssen:
- **`/git/…`** → `handleGitHttp(req, res)` aus `lib/git/http.ts`, vor Next,
  roher Datenstrom: Git Smart-HTTP ([git.md](git.md)).
- **WebSocket-Upgrade `/api/ws`** → `handleRealtimeUpgrade(req, socket, head)`
  aus `lib/realtime/upgrade.ts`. Standard: 503. Beim Beenden ruft der Server
  `closeRealtime()`. Andere Upgrades (HMR im Dev-Modus) bedient Next.

## Warteschlange (`lib/jobs`)
- `enqueue(type, payload, { runAt?, maxAttempts?, dedupeKey?, db? })` —
  meldet per NOTIFY `job.enqueued`. `dedupeKey`: höchstens ein offener Job
  (Teilindex).
- `claimJobs(workerId, types, limit)` — `FOR UPDATE SKIP LOCKED`,
  zählt `attempts` hoch.
- `completeJob(id)`, `failJob(job, err)` — Wiederholung mit Backoff
  (10 s · 2^(n−1), höchstens 1 h), nach `maxAttempts` `FAILED`.
- `recoverStaleJobs(ms)`, `purgeFinishedJobs(ms)`.
- Job-Typen per Declaration Merging in `lib/jobs/types.ts`
  (`interface JobPayloads`), Konvention `<bereich>.<aufgabe>`.

## Worker (`worker/`)
`npm run worker` bzw. Container `worker`. Handler-Registry:
`worker/handlers/<bereich>.ts` (system, rag, git, drops, content), vereinigt
in `worker/handlers/index.ts` (doppelte Typen = Fehler). Schleife in
`worker/runner.ts`: wacht per LISTEN sofort auf, sonst Abfrage alle
`WORKER_POLL_MS`; `WORKER_CONCURRENCY` parallel; verwaiste Jobs nach 30 min
wieder eingereiht. SIGTERM: keine neuen Jobs, laufende beenden
(`ctx.signal`), dann Exit.

Job-Typen bisher: `system.noop`, `rag.index` (`{ sourceType, sourceId }`,
dedupeKey `index:<TYPE>:<id>`, siehe [rag-suche.md](rag-suche.md)),
`git.mirror.sync` (`{ repoId }`, dedupeKey `mirror:<id>`, plant sich im
Intervall selbst neu, siehe [git.md](git.md)).

## Ereignisse (`lib/realtime/events.ts`)
Ein NOTIFY-Kanal `digitalbrain_events`, Umschlag `{ type, data, at }`.
`publish(type, data, db?)` (in Transaktionen erst bei COMMIT),
`subscribeEvents()` mit eigener pg-Verbindung und Wiederverbinden
(`onReconnect`). Typen per Declaration Merging (`interface RealtimeEvents`).
Ereignisse tragen nur Kennungen (≤ ~8 KB); Empfänger laden nach und prüfen
Rechte. Typen bisher: `job.enqueued`, `rag.indexed` (`{ sourceType,
sourceId, state }`), `git.pushed` (`{ repoId }`), `git.synced`
(`{ repoId, ok }`).

**Tests:** `tests/misc/pure.test.ts`, `tests/db/jobs-events.db.test.ts`
(SKIP LOCKED, Backoff, Dedupe, Wiederherstellung, NOTIFY/LISTEN, Worker).
