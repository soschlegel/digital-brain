/**
 * Arbeitsschleife des Workers: holt Jobs (lib/jobs), ruft den Handler auf,
 * meldet Erfolg oder Fehler. Wacht per NOTIFY sofort auf; ohne Arbeit
 * schläft er bis zum nächsten geplanten Job (`runAt` — Entprellung, Backoff,
 * verzögerte Läufe melden sich nicht per NOTIFY), höchstens `pollMs`. Das
 * Intervall ist nur noch Rückfall für verpasste Ereignisse und Jobs, deren
 * `runAt` ohne NOTIFY vorgezogen wurde.
 */
import { workerId as ownWorkerId } from "@/lib/jobs/orphans";
import { claimJobs, completeJob, deferJob, failJob, JobDeferredError, nextRunAt, recoverStaleJobs } from "@/lib/jobs/queue";
import type { JobRecord } from "@/lib/jobs/types";
import { subscribeEvents, type EventSubscription } from "@/lib/realtime/events";

import type { JobHandler, JobHandlerMap } from "./types";

/** Standard für `pollMs` (auch `WORKER_POLL_MS`): Rückfall, nicht der Takt für geplante Jobs. */
export const DEFAULT_POLL_MS = 15_000;
/** Kürzeste Pause bis zum nächsten geplanten Job — kein Dauerlauf, falls ein fälliger Job gerade von einem anderen Worker gegriffen wird. */
const MIN_SLEEP_MS = 200;
/** Längste Pause nach einem Fehler der Schleife (z. B. Datenbank weg) — dort hilft kein NOTIFY. */
const MAX_ERROR_SLEEP_MS = 10_000;

/** Wie lange schlafen, wenn nichts zu tun ist: bis zum nächsten `runAt`, höchstens `pollMs`. */
export function idleSleepMs(next: Date | null, pollMs: number, now = Date.now()): number {
  if (!next) return pollMs;
  return Math.min(pollMs, Math.max(MIN_SLEEP_MS, next.getTime() - now));
}

export type WorkerOptions = {
  handlers: JobHandlerMap;
  concurrency?: number;
  pollMs?: number;
  /** RUNNING-Jobs ohne Lebenszeichen gelten nach dieser Zeit als verwaist. */
  staleMs?: number;
  listen?: boolean;
  log?: (msg: string) => void;
};

export type Worker = { stop(): Promise<void>; done: Promise<void> };

export function startWorker(opts: WorkerOptions): Worker {
  const concurrency = Math.max(1, opts.concurrency ?? 2);
  const pollMs = opts.pollMs ?? DEFAULT_POLL_MS;
  const staleMs = opts.staleMs ?? 30 * 60_000;
  const log = opts.log ?? ((m: string) => console.log(`[worker] ${m}`));
  const workerId = ownWorkerId();
  const types = Object.keys(opts.handlers);
  const controller = new AbortController();
  const running = new Set<Promise<void>>();
  let wake: (() => void) | null = null;
  // Weckruf, während die Schleife gerade nicht schläft (sie fragt die Datenbank):
  // Der nächste Schlaf endet sofort, statt das Ereignis bis zu `pollMs` zu verschlucken.
  let wokenMeanwhile = false;
  let subscription: EventSubscription | null = null;

  const notify = () => {
    if (wake) wake();
    else wokenMeanwhile = true;
  };

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      if (wokenMeanwhile) {
        wokenMeanwhile = false;
        resolve();
        return;
      }
      const t = setTimeout(() => {
        wake = null;
        resolve();
      }, ms);
      wake = () => {
        clearTimeout(t);
        wake = null;
        resolve();
      };
    });

  if (opts.listen !== false) {
    subscription = subscribeEvents({ log });
    subscription.on("job.enqueued", (e) => {
      if (types.includes(e.data.jobType)) notify();
    });
  }

  const runJob = async (job: JobRecord) => {
    const handler = opts.handlers[job.type] as JobHandler | undefined;
    const started = Date.now();
    try {
      if (!handler) throw new Error(`Kein Handler für ${job.type}`);
      await handler(job.payload, job, { signal: controller.signal, log: (m) => log(`${job.type} ${job.id}: ${m}`) });
      await completeJob(job.id);
      log(`${job.type} ${job.id} erledigt (${Date.now() - started} ms)`);
    } catch (err) {
      if (err instanceof JobDeferredError) {
        await deferJob(job, err.runAt, err.message).catch((e) => log(`Zurückstellen von ${job.id} nicht speicherbar: ${String(e)}`));
        log(`${job.type} ${job.id} zurückgestellt bis ${err.runAt.toISOString()}: ${err.message}`);
        return;
      }
      const state = await failJob(job, err).catch((e) => {
        log(`Fehlerstatus für ${job.id} nicht speicherbar: ${String(e)}`);
        return "?";
      });
      log(`${job.type} ${job.id} fehlgeschlagen (Versuch ${job.attempts}/${job.maxAttempts}, jetzt ${state}): ${String(err)}`);
    }
  };

  const loop = async () => {
    log(`gestartet (${workerId}, ${concurrency} parallel, Typen: ${types.join(", ") || "keine"})`);
    await recoverStaleJobs(staleMs).then((n) => n && log(`${n} verwaiste Jobs wieder eingereiht`)).catch(() => undefined);
    let lastRecover = Date.now();
    while (!controller.signal.aborted) {
      try {
        if (Date.now() - lastRecover > staleMs / 2) {
          await recoverStaleJobs(staleMs);
          lastRecover = Date.now();
        }
        wokenMeanwhile = false;
        const free = concurrency - running.size;
        const jobs = free > 0 ? await claimJobs(workerId, types, free) : [];
        for (const job of jobs) {
          const p = runJob(job).finally(() => {
            running.delete(p);
            notify();
          });
          running.add(p);
        }
        // Alle Plätze belegt: Ein fertiger Job weckt die Schleife (wake im finally).
        if (running.size >= concurrency) await sleep(pollMs);
        else if (jobs.length === 0) await sleep(idleSleepMs(await nextRunAt(types), pollMs));
      } catch (err) {
        log(`Schleifenfehler: ${String(err)}`);
        await sleep(Math.min(pollMs * 2, MAX_ERROR_SLEEP_MS));
      }
    }
    // Laufende Jobs zu Ende bringen (sie sehen ctx.signal.aborted).
    await Promise.allSettled([...running]);
    await subscription?.close();
    log("beendet");
  };

  const done = loop();
  return {
    done,
    async stop() {
      controller.abort();
      notify();
      await done;
    },
  };
}
