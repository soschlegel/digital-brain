/**
 * Arbeitsschleife des Workers: holt Jobs (lib/jobs), ruft den Handler auf,
 * meldet Erfolg oder Fehler. Wacht per NOTIFY sofort auf, fragt sonst im
 * Intervall nach (fällige Wiederholungen, verpasste Ereignisse).
 */
import { hostname } from "node:os";

import { claimJobs, completeJob, deferJob, failJob, JobDeferredError, recoverStaleJobs } from "@/lib/jobs/queue";
import type { JobRecord } from "@/lib/jobs/types";
import { subscribeEvents, type EventSubscription } from "@/lib/realtime/events";

import type { JobHandler, JobHandlerMap } from "./types";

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
  const pollMs = opts.pollMs ?? 2000;
  const staleMs = opts.staleMs ?? 30 * 60_000;
  const log = opts.log ?? ((m: string) => console.log(`[worker] ${m}`));
  const workerId = `${hostname()}:${process.pid}`;
  const types = Object.keys(opts.handlers);
  const controller = new AbortController();
  const running = new Set<Promise<void>>();
  let wake: (() => void) | null = null;
  let subscription: EventSubscription | null = null;

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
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
      if (types.includes(e.data.jobType)) wake?.();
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
        const free = concurrency - running.size;
        const jobs = free > 0 ? await claimJobs(workerId, types, free) : [];
        for (const job of jobs) {
          const p = runJob(job).finally(() => {
            running.delete(p);
            wake?.();
          });
          running.add(p);
        }
        if (jobs.length === 0 || running.size >= concurrency) await sleep(pollMs);
      } catch (err) {
        log(`Schleifenfehler: ${String(err)}`);
        await sleep(pollMs * 2);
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
      wake?.();
      await done;
    },
  };
}
