/**
 * Worker-Prozess (eigener Dienst, gleiches Image): `npm run worker` lokal,
 * im Container `entrypoint.sh worker`. Beendet sich bei SIGTERM sauber:
 * keine neuen Jobs, laufende zu Ende, dann Exit.
 */
import "../lib/load-env";

import { computeThreadScript, configureComputeThreads, stopEmbedThread } from "../lib/compute/host";
import { ensureReferenceBackfill } from "../lib/content/references";
import { positiveIntFromEnv } from "../lib/env-number";
import { startPeriodicScheduler } from "../lib/maintenance/periodic";
import { prisma } from "../lib/prisma";

import { handlers } from "./handlers";
import { startWorker } from "./runner";

// Textauszug, Auswertung und Einbetten in eigenen Threads (Issue #60): Die
// Ereignisschleife bleibt frei, andere Jobs laufen weiter. Das Skript liegt
// neben diesem Einstieg (dist/compute-thread.js bzw. die TS-Quelle).
configureComputeThreads({ script: computeThreadScript(import.meta.url) });

// Leer (vom Stack als `${VAR:-}` durchgereicht) oder Unsinn = Standard.
const worker = startWorker({
  handlers,
  concurrency: positiveIntFromEnv(process.env.WORKER_CONCURRENCY, 2),
  pollMs: positiveIntFromEnv(process.env.WORKER_POLL_MS, 2000),
});

// Feste Wiederholungen (Aufräumen, Transfer-Ablauf, Spiegel, alte Jobs).
const periodic = startPeriodicScheduler({ handledTypes: Object.keys(handlers) });

// Einmalig nach Einführung der Verweistabelle bzw. einer Parser-Änderung:
// Verweise aller vorhandenen Notizen ermitteln (docs/komponenten/verweise.md).
void ensureReferenceBackfill()
  .then((queued) => {
    if (queued) console.log("[worker] Verweise aus Notizen werden nachgezogen (Job eingestellt).");
  })
  .catch((err) => console.error("[worker] Verweise nachziehen nicht einplanbar:", err));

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
  await worker.stop();
  await stopEmbedThread();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
