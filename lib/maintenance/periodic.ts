/**
 * Wiederkehrende Jobs.
 *
 * Bisher plante sich jeder periodische Job selbst neu — scheiterte er
 * endgültig (oder stürzte der Worker beim Einplanen ab), lief er nie wieder.
 * Hier stellt der Worker beim Start und danach jede Minute sicher, dass
 * jede Aufgabe einen offenen Job hat:
 *
 *   - Gibt es einen offenen (PENDING/RUNNING) Job dieses Typs, nichts tun —
 *     egal ob er aus der Planung hier, aus einer Selbst-Neuplanung (z. B.
 *     drops.cleanup zum nächsten Ablauf) oder aus einem Anlass (Aufräumen
 *     nach dem Löschen eines Projekts) stammt.
 *   - Sonst einen einstellen: fällig ein Intervall nach dem Ende des letzten
 *     Laufs dieses Typs (erledigt ODER endgültig gescheitert), ohne
 *     früheren Lauf sofort.
 *
 * Mehrere Worker gleichzeitig sind unkritisch: der dedupeKey lässt nur
 * einen offenen Job je Aufgabe zu.
 */
import { enqueue, purgeFinishedJobs } from "@/lib/jobs/queue";
import type { JobType } from "@/lib/jobs/types";
import { prisma } from "@/lib/prisma";

import { CLEANUP_JOB } from "./cleanup";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Alte erledigte (und sehr alte gescheiterte) Jobs löschen. */
    "maintenance.purge-jobs": Record<string, never>;
  }
}

export const PURGE_JOBS_JOB = "maintenance.purge-jobs";
/** Erledigte Jobs bleiben eine Woche zur Ansicht, gescheiterte 30 Tage. */
export const PURGE_DONE_AFTER_MS = 7 * 24 * 3600_000;
export const PURGE_FAILED_AFTER_MS = 30 * 24 * 3600_000;

export type PeriodicTask = {
  type: JobType;
  everyMs: number;
  /** Schlüssel des offenen Jobs; Standard `periodic:<type>`. */
  dedupeKey?: string;
  maxAttempts?: number;
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * Die festen Wiederholungen. Typen, für die der Worker keinen Handler hat,
 * werden übersprungen (startPeriodicScheduler).
 */
export const PERIODIC_TASKS: readonly PeriodicTask[] = [
  { type: CLEANUP_JOB, everyMs: 6 * HOUR, maxAttempts: 3 },
  // Gleicher Schlüssel wie die Selbst-Neuplanung, damit „früherer Termin
  // gewinnt“ (scheduleDropCleanup) weiter greift.
  { type: "drops.cleanup", everyMs: HOUR, dedupeKey: "drops:cleanup", maxAttempts: 10 },
  { type: "git.mirror.ensure", everyMs: 15 * MINUTE, maxAttempts: 3 },
  { type: PURGE_JOBS_JOB, everyMs: 24 * HOUR, maxAttempts: 3 },
  // Aufgaben-Index des Bestands (erster Lauf sofort nach dem Update, danach nur Nachzügler).
  { type: "tasks.backfill", everyMs: 6 * HOUR, maxAttempts: 3 },
  // Erinnerungen an Aufgaben (Web-Push); Planung in lib/reminders/plan.ts.
  { type: "reminders.run", everyMs: 5 * MINUTE, maxAttempts: 2 },
];

export function periodicDedupeKey(task: PeriodicTask): string {
  return task.dedupeKey ?? `periodic:${task.type}`;
}

/** Stellt für jede Aufgabe ohne offenen Job einen ein; liefert die eingestellten Typen. */
export async function ensurePeriodicJobs(tasks: readonly PeriodicTask[] = PERIODIC_TASKS, now = new Date()): Promise<JobType[]> {
  if (tasks.length === 0) return [];
  const types = tasks.map((t) => t.type);
  const open = new Set(
    (await prisma.job.findMany({ where: { type: { in: types }, status: { in: ["PENDING", "RUNNING"] } }, select: { type: true }, distinct: ["type"] })).map(
      (j) => j.type,
    ),
  );
  const created: JobType[] = [];
  for (const task of tasks) {
    if (open.has(task.type)) continue;
    const last = await prisma.job.findFirst({
      where: { type: task.type, status: { in: ["DONE", "FAILED"] }, finishedAt: { not: null } },
      orderBy: { finishedAt: "desc" },
      select: { finishedAt: true },
    });
    const due = last?.finishedAt ? new Date(last.finishedAt.getTime() + task.everyMs) : now;
    const runAt = due.getTime() < now.getTime() ? now : due;
    const res = await enqueue(task.type, {} as never, { runAt, dedupeKey: periodicDedupeKey(task), maxAttempts: task.maxAttempts ?? 3 });
    if (!res.deduplicated) created.push(task.type);
  }
  return created;
}

/** Löscht alte erledigte und sehr alte gescheiterte Jobs. */
export async function runPurgeJobs(): Promise<{ done: number; failed: number }> {
  const done = await purgeFinishedJobs(PURGE_DONE_AFTER_MS);
  const failed = (
    await prisma.job.deleteMany({ where: { status: "FAILED", finishedAt: { lt: new Date(Date.now() - PURGE_FAILED_AFTER_MS) } } })
  ).count;
  return { done, failed };
}

export type PeriodicScheduler = { stop(): void; tick(): Promise<void> };

/**
 * Prüft beim Start und danach im Takt (Standard 1 min), ob alle Aufgaben
 * eingeplant sind. Fehler (z. B. Datenbank kurz weg) werden geloggt, der
 * nächste Takt versucht es wieder.
 */
export function startPeriodicScheduler(opts: {
  handledTypes: readonly string[];
  intervalMs?: number;
  tasks?: readonly PeriodicTask[];
  log?: (msg: string) => void;
}): PeriodicScheduler {
  const log = opts.log ?? ((m: string) => console.log(`[periodic] ${m}`));
  const tasks = (opts.tasks ?? PERIODIC_TASKS).filter((t) => opts.handledTypes.includes(t.type));
  let running: Promise<void> | null = null;
  const tick = () => {
    running ??= ensurePeriodicJobs(tasks)
      .then((created) => {
        if (created.length) log(`eingeplant: ${created.join(", ")}`);
      })
      .catch((err) => log(`Planung fehlgeschlagen: ${String(err)}`))
      .finally(() => {
        running = null;
      });
    return running;
  };
  void tick();
  const timer = setInterval(() => void tick(), opts.intervalMs ?? MINUTE);
  timer.unref();
  return {
    tick,
    stop() {
      clearInterval(timer);
    },
  };
}
