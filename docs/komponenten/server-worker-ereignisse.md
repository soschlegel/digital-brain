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
- **Wiederkehrende Jobs** (`lib/maintenance/periodic.ts`): Der Worker
  prüft beim Start und danach jede Minute (`startPeriodicScheduler`), ob
  jede Aufgabe aus `PERIODIC_TASKS` einen offenen Job (PENDING/RUNNING)
  ihres Typs hat; sonst stellt er einen ein — fällig ein Intervall nach dem
  Ende des letzten Laufs (erledigt **oder** endgültig gescheitert), ohne
  früheren Lauf sofort; dedupeKey `periodic:<typ>`. Ein endgültig
  gescheiterter Job verhindert also keine weiteren Läufe. Aufgaben:
  `maintenance.cleanup` (6 h), `drops.cleanup` (1 h, Schlüssel
  `drops:cleanup` wie die Selbst-Neuplanung), `git.mirror.ensure` (15 min,
  `ensureMirrorSchedules`), `maintenance.purge-jobs` (24 h: erledigte Jobs
  nach 7 Tagen, gescheiterte nach 30 Tagen löschen). Jobs, die sich selbst
  neu planen (Spiegel, Transfer), dürfen das weiter tun — ein offener Job
  gleich welcher Herkunft genügt. Neue Aufgabe: Eintrag in
  `PERIODIC_TASKS`, Handler im Worker.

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
Intervall selbst neu, siehe [git.md](git.md)), `git.mirror.ensure`
(regelmäßig, verlorene Spiegel-Planung nachholen), `maintenance.purge-jobs`,
`drops.cleanup` (abgelaufene Transfer-Einträge, siehe
[transfer.md](transfer.md)), `maintenance.cleanup` (`{ reason? }`,
verwaiste Dateien/Repos/Indexzeilen, siehe [betrieb.md](betrieb.md)).

## Ereignisse (`lib/realtime/events.ts`)
Ein NOTIFY-Kanal `digitalbrain_events`, Umschlag `{ type, data, at }`.
`publish(type, data, db?)` (in Transaktionen erst bei COMMIT),
`subscribeEvents()` mit eigener pg-Verbindung und Wiederverbinden
(`onReconnect`). Typen per Declaration Merging (`interface RealtimeEvents`).
Ereignisse tragen nur Kennungen (≤ ~8 KB); Empfänger laden nach und prüfen
Rechte. Typen bisher: `job.enqueued` (intern), `rag.indexed` (`{ sourceType,
sourceId, state }`), `git.pushed` (`{ repoId }`), `git.synced`
(`{ repoId, ok }`) — beide bisher nur intern, da ohne Projekt/Topic —,
`drop.created` / `drop.updated` (`{ userId, dropId }`),
`drop.deleted` (`{ userId, dropIds }`).

## Echtzeitkanal (`lib/realtime/hub.ts`, `/api/ws`)
**Verbindungsaufbau** (`handleUpgrade`):
1. `Origin` muss die eigene Herkunft sein — Origin aus `AUTH_URL` oder der
   angefragte Host (`X-Forwarded-Host` vor `Host`), sonst **403** (Schutz
   gegen Cross-Site-WebSocket-Hijacking; ohne Origin ebenfalls 403,
   `lib/realtime/origin.ts`).
2. Sitzungs-Cookie → `actorFromSessionToken` (gleiche Prüfung wie Seiten
   inkl. MFA): fehlend, unbekannt, abgelaufen, gesperrt oder halbe
   MFA-Sitzung → **401**.
3. Höchstens 10 Verbindungen je Nutzer (**429**), während des Beendens 503.

**Betrieb einer Verbindung:**
- Server-Ping alle 30 s; wer bis zum nächsten nicht mit Pong antwortet,
  wird getrennt.
- Sitzungsprüfung alle 30 s je Sitzung: ungültig (Abmelden, Sperren,
  MFA zurückgesetzt/neu eingerichtet, Ablauf) → Schließen mit **4401**.
  Geänderte Rolle → Akteur aktualisiert, Rechte-Cache geleert.
- Eingehend nur `{"type":"ping"}` (höchstens 1 KB, 30 Nachrichten je 10 s);
  anderes → 1008, Binär → 1003, zu groß → 1009. Der Kanal ist bewusst
  einseitig: Änderungen laufen über Route-Handler mit Rechteprüfung.
- `closeRealtime()`: alle mit 1001 schließen, LISTEN beenden.

**Verteilung** (`lib/realtime/audience.ts`): Der Server abonniert die
Postgres-Ereignisse EINMAL (erst beim ersten Verbinden) und stellt jedes
Ereignis nur Berechtigten zu:
- trägt `data.projectId` (+ optional `topicId`) → nur Verbindungen, deren
  Akteur dort lesen darf (`requireContentRole(…, "VIEWER")`, Antwort 30 s
  je Verbindung zwischengespeichert);
- sonst `data.userId` → nur Verbindungen dieses Nutzers (`drop.*`);
- Sonderfälle mit eigener Auflösung: `rag.indexed` → Ort der Quelle über die
  RAG-Registry (`getSource(type).scope(id)`), dann wie oben;
- alles andere (z. B. `job.enqueued`) geht nicht hinaus.
Neue Bereiche brauchen für ihre Ereignisse also nichts zu registrieren,
wenn sie `projectId`/`topicId` bzw. `userId` mitschicken. Mehrere
App-Instanzen funktionieren prinzipiell, da jede selbst LISTEN hört. Bricht
LISTEN ab, bekommen nach dem Wiederverbinden alle Verbindungen `resync`.

**Protokoll** (`lib/realtime/protocol.ts`): Server → Browser `hello`
(`userId`, `heartbeatMs`), `event` (`{ type, data, at }`), `pong`,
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

**Tests:** `tests/misc/pure.test.ts`, `tests/misc/transfer-pure.test.ts`
(Origin, Protokoll, Empfängerkreis), `tests/db/jobs-events.db.test.ts`
(SKIP LOCKED, Backoff, Dedupe, Wiederherstellung, NOTIFY/LISTEN, Worker),
`tests/db/periodic.db.test.ts` (wiederkehrende Jobs: genau ein offener Job,
Neuplanung nach Scheitern, Intervall, alte Jobs löschen),
`tests/db/maintenance.db.test.ts` (Aufräumen inkl. Wettläufe),
`tests/db/realtime.db.test.ts` (echter `ws`-Client: ohne Cookie / fremder
oder fehlender Origin / halbe MFA-Sitzung / gesperrt abgelehnt;
Nutzer-Ereignisse nur beim Nutzer; Inhalts-Ereignisse nur bei Leserecht;
Protokollverstöße; Verbindungslimit; ungültige Sitzung → 4401; Schließen).
