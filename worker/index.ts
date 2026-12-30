/**
 * Worker-Prozess (eigener Dienst, gleiches Image): `npm run worker` lokal,
 * im Container `entrypoint.sh worker`. Beendet sich bei SIGTERM sauber:
 * keine neuen Jobs, laufende zu Ende, dann Exit.
 */
import "../lib/load-env";

import { computeThreadScript, configureComputeThreads, stopEmbedThread } from "../lib/compute/host";
import { ensureReferenceBackfill } from "../lib/content/references";
import { ensureInsightBackfill } from "../lib/insights/backfill";
import { positiveIntFromEnv } from "../lib/env-number";
import { requeueOwnOrphans } from "../lib/jobs/orphans";
import { startPeriodicScheduler } from "../lib/maintenance/periodic";
import { cleanupWorkDirsAtStart } from "../lib/maintenance/work-dirs";
import { prisma } from "../lib/prisma";

import { transcriptionConcurrency } from "../lib/transcription/config";

import { allHandlerTypes, handlers, transcriptionLaneHandlers } from "./handlers";
import { DEFAULT_POLL_MS, startWorker } from "./runner";

// Textauszug, Auswertung und Einbetten in eigenen Threads (Issue #60): Die
// Ereignisschleife bleibt frei, andere Jobs laufen weiter. Das Skript liegt
// neben diesem Einstieg (dist/compute-thread.js bzw. die TS-Quelle).
configureComputeThreads({ script: computeThreadScript(import.meta.url) });

// Folgen eines harten Endes beseitigen (Issue #189), bevor dieser Prozess
// selbst Jobs holt: erst die Aufträge des Vorgängers, dann ihre Arbeitsdateien.
// Scheitert es, holen die 30-Minuten-Frist und der Aufräumlauf es nach.
try {
  const requeued = await requeueOwnOrphans();
  if (requeued) console.log(`[worker] Aufträge des unerwartet beendeten Vorgängers wieder eingereiht: ${requeued}`);
  const removed = await cleanupWorkDirsAtStart((m) => console.log(`[worker] ${m}`));
  if (removed) console.log(`[worker] Liegengebliebene Arbeitsordner entfernt: ${removed}`);
} catch (err) {
  console.error("[worker] Aufräumen beim Start fehlgeschlagen:", err);
}

// Leer (vom Stack als `${VAR:-}` durchgereicht) oder Unsinn = Standard.
const pollMs = positiveIntFromEnv(process.env.WORKER_POLL_MS, DEFAULT_POLL_MS);
const worker = startWorker({
  handlers,
  concurrency: positiveIntFromEnv(process.env.WORKER_CONCURRENCY, 2),
  pollMs,
});

// Eigene Bahn für lange Läufe (Transkription, Texterkennung): Minuten bis
// Stunden belegen keinen Platz der allgemeinen Bahn; Index, Erinnerungen,
// Spiegel laufen weiter. Standard: höchstens EIN solcher Lauf gleichzeitig.
const transcriptionWorker = startWorker({
  handlers: transcriptionLaneHandlers,
  concurrency: transcriptionConcurrency(),
  pollMs,
  log: (m) => console.log(`[worker:transkription] ${m}`),
});

// Feste Wiederholungen (Aufräumen, Transfer-Ablauf, Spiegel, alte Jobs).
const periodic = startPeriodicScheduler({ handledTypes: allHandlerTypes() });

// Einmalig nach Einführung der Verweistabelle bzw. einer Parser-Änderung:
// Verweise aller vorhandenen Notizen ermitteln (docs/komponenten/verweise.md).
void ensureReferenceBackfill()
  .then((queued) => {
    if (queued) console.log("[worker] Verweise aus Notizen werden nachgezogen (Job eingestellt).");
  })
  .catch((err) => console.error("[worker] Verweise nachziehen nicht einplanbar:", err));

// Erstauswertung ohne KI (lib/insights): Bestand gedrosselt nachziehen, wenn
// sich der Regelstand geändert hat (beim ersten Start nach dem Update).
void ensureInsightBackfill()
  .then((queued) => {
    if (queued) console.log("[worker] Erstauswertung des Bestands wird nachgezogen (gedrosselt).");
  })
  .catch((err) => console.error("[worker] Erstauswertung nachziehen nicht einplanbar:", err));

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`[worker] ${signal} empfangen, beende nach laufenden Jobs…`);
  const force = setTimeout(() => {
    console.error("[worker] Zeitüberschreitung beim Beenden.");
    process.exit(1);
  }, 60_000);
  force.unref();
  periodic.stop();
  await Promise.all([worker.stop(), transcriptionWorker.stop()]);
  await stopEmbedThread();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
