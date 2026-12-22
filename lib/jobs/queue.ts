/**
 * Warteschlange in Postgres (Tabelle Job).
 *
 * - enqueue: stellt einen Job ein; optional mit dedupeKey (höchstens ein
 *   offener Job je Schlüssel, Teilindex in der Migration) und meldet ihn
 *   per NOTIFY, damit der Worker sofort aufwacht.
 * - claimJobs: holt fällige Jobs mit FOR UPDATE SKIP LOCKED — mehrere
 *   Worker greifen nie denselben Job.
 * - completeJob / failJob: Erfolg bzw. Fehler mit Wiederholung und Backoff.
 * - recoverStaleJobs: Jobs abgestürzter Worker wieder freigeben.
 */
import { Prisma } from "@/lib/generated/prisma/client";

import { prisma, type Db } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

import { nextStateAfterFailure } from "./backoff";
import type { JobPayloads, JobRecord, JobType } from "./types";

export type EnqueueOptions = {
  runAt?: Date;
  maxAttempts?: number;
  dedupeKey?: string;
  /**
   * Innerhalb einer Transaktion einstellen (Job entsteht nur mit ihr).
   * Achtung: Ein dedupeKey-Konflikt bricht dort die ganze Transaktion ab
   * (Postgres) — dedupeKey in Transaktionen nur, wenn das gewollt ist.
   */
  db?: Db;
};

export async function enqueue<T extends JobType>(
  type: T,
  payload: JobPayloads[T],
  opts: EnqueueOptions = {},
): Promise<{ id: string; deduplicated: boolean }> {
  const db = opts.db ?? prisma;
  try {
    const job = await db.job.create({
      data: {
        type,
        payload: payload as Prisma.InputJsonValue,
        runAt: opts.runAt ?? new Date(),
        maxAttempts: opts.maxAttempts ?? 5,
        dedupeKey: opts.dedupeKey ?? null,
      },
      select: { id: true },
    });
    // NOTIFY in einer Transaktion wird erst mit COMMIT zugestellt — passt.
    await publish("job.enqueued", { jobType: type }, db);
    return { id: job.id, deduplicated: false };
  } catch (err) {
    if (opts.dedupeKey && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const open = await db.job.findFirst({
        where: { dedupeKey: opts.dedupeKey, status: { in: ["PENDING", "RUNNING"] } },
        select: { id: true },
      });
      if (open) return { id: open.id, deduplicated: true };
    }
    throw err;
  }
}

type ClaimedRow = { id: string; type: string; payload: unknown; attempts: number; maxAttempts: number };

/** Holt bis zu `limit` fällige Jobs der genannten Typen und markiert sie als RUNNING. */
export async function claimJobs(workerId: string, types: readonly string[], limit: number): Promise<JobRecord[]> {
  if (types.length === 0 || limit <= 0) return [];
  const rows = await prisma.$queryRaw<ClaimedRow[]>`
    UPDATE "Job" SET
      "status" = 'RUNNING',
      "lockedAt" = now(),
      "lockedBy" = ${workerId},
      "attempts" = "attempts" + 1,
      "updatedAt" = now()
    WHERE "id" IN (
      SELECT "id" FROM "Job"
      WHERE "status" = 'PENDING' AND "runAt" <= now() AND "type" = ANY(${[...types]}::text[])
      ORDER BY "runAt", "createdAt"
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "type", "payload", "attempts", "maxAttempts"`;
  return rows as JobRecord[];
}

/**
 * Frühestes `runAt` wartender Jobs der genannten Typen (null: keiner) — damit
 * der Worker bis genau dann schläft. Jobs mit späterem `runAt` (Entprellung,
 * Backoff, verzögerte Läufe) meldet kein NOTIFY, wenn sie fällig werden.
 */
export async function nextRunAt(types: readonly string[]): Promise<Date | null> {
  if (types.length === 0) return null;
  const next = await prisma.job.aggregate({ where: { status: "PENDING", type: { in: [...types] } }, _min: { runAt: true } });
  return next._min.runAt;
}

/**
 * Nach dem Vorziehen eines wartenden Jobs per `updateMany` (Dedupe-Treffer):
 * Ist er jetzt fällig, den Worker per NOTIFY wecken — sonst wartete er bis zum
 * Rückfall-Abruf (`WORKER_POLL_MS`). Ein späterer Termin braucht das nicht:
 * Der Worker schläft höchstens bis zum frühesten `runAt`, das er kennt.
 * Fehler beim Melden sind egal, der Abruf holt den Job trotzdem.
 */
export async function wakeIfDue(type: JobType, runAt: Date, moved: number): Promise<void> {
  if (moved > 0 && runAt.getTime() <= Date.now() + 1000) await publish("job.enqueued", { jobType: type }).catch(() => undefined);
}

export async function completeJob(id: string): Promise<void> {
  await prisma.job.update({
    where: { id },
    data: { status: "DONE", finishedAt: new Date(), lockedAt: null, lockedBy: null, lastError: null },
  });
}

export async function failJob(job: Pick<JobRecord, "id" | "attempts" | "maxAttempts">, error: unknown, now = new Date()): Promise<"FAILED" | "PENDING"> {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const next = nextStateAfterFailure(job, now);
  await prisma.job.update({
    where: { id: job.id },
    data: {
      status: next.status,
      runAt: next.runAt ?? undefined,
      finishedAt: next.status === "FAILED" ? now : null,
      lockedAt: null,
      lockedBy: null,
      lastError: message.slice(0, 4000),
    },
  });
  return next.status;
}

/**
 * Ein Handler wirft das, wenn er JETZT nicht arbeiten kann, der Job aber
 * später laufen soll (z. B. LLM-Endpunkt nicht erreichbar, lib/llm). Anders
 * als ein Fehler zählt das nicht als Versuch — ein ausgeschalteter Rechner
 * darf keine Jobs „verbrennen“.
 */
export class JobDeferredError extends Error {
  constructor(
    readonly runAt: Date,
    reason: string,
  ) {
    super(reason);
    this.name = "JobDeferredError";
  }
}

/** Stellt einen laufenden Job zurück: wieder PENDING ab `runAt`, der Versuch zählt nicht. */
export async function deferJob(job: Pick<JobRecord, "id">, runAt: Date, reason: string): Promise<void> {
  await prisma.job.update({
    where: { id: job.id },
    data: {
      status: "PENDING",
      runAt,
      attempts: { decrement: 1 },
      lockedAt: null,
      lockedBy: null,
      lastError: `Zurückgestellt: ${reason}`.slice(0, 4000),
    },
  });
}

/** RUNNING-Jobs, deren Sperre älter als `staleMs` ist, wieder einreihen (Worker abgestürzt). */
export async function recoverStaleJobs(staleMs: number): Promise<number> {
  const cutoff = new Date(Date.now() - staleMs);
  const res = await prisma.job.updateMany({
    where: { status: "RUNNING", lockedAt: { lt: cutoff } },
    data: { status: "PENDING", lockedAt: null, lockedBy: null, runAt: new Date() },
  });
  return res.count;
}

/** Erledigte Jobs nach Frist löschen (fehlgeschlagene bleiben zur Ansicht). */
export async function purgeFinishedJobs(olderThanMs: number): Promise<number> {
  const res = await prisma.job.deleteMany({
    where: { status: "DONE", finishedAt: { lt: new Date(Date.now() - olderThanMs) } },
  });
  return res.count;
}
