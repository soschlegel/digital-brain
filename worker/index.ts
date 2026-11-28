/**
 * Worker-Prozess (eigener Dienst, gleiches Image): `npm run worker` lokal,
 * im Container `entrypoint.sh worker`. Beendet sich bei SIGTERM sauber:
 * keine neuen Jobs, laufende zu Ende, dann Exit.
 */
import "../lib/load-env";

import { startPeriodicScheduler } from "../lib/maintenance/periodic";
import { prisma } from "../lib/prisma";

import { handlers } from "./handlers";
import { startWorker } from "./runner";

const worker = startWorker({
  handlers,
  concurrency: Number(process.env.WORKER_CONCURRENCY) || 2,
  pollMs: Number(process.env.WORKER_POLL_MS) || 2000,
});

// Feste Wiederholungen (Aufräumen, Transfer-Ablauf, Spiegel, alte Jobs).
const periodic = startPeriodicScheduler({ handledTypes: Object.keys(handlers) });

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
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
