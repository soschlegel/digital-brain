import { runSummaryBackfill, runSummaryJob } from "@/lib/llm/summary";
import { prisma } from "@/lib/prisma";

import type { JobHandlerMap } from "../types";

/**
 * KI-Auswertung (lib/llm/summary.ts). Beide Jobs lösen zuerst ihren
 * dedupeKey: Eine Änderung während des Laufs stellt einen neuen Job ein,
 * statt im laufenden aufzugehen. Ist der Endpunkt nicht erreichbar, wirft
 * der Lauf JobDeferredError — der Job wartet dann, ohne einen Versuch zu
 * verbrauchen (worker/runner.ts).
 */
export const llmHandlers: JobHandlerMap = {
  "llm.summary": async (payload, job, ctx) => {
    await prisma.job.update({ where: { id: job.id }, data: { dedupeKey: null } }).catch(() => undefined);
    const outcome = await runSummaryJob(payload, { signal: ctx.signal, log: ctx.log });
    ctx.log(`${payload.sourceType} ${payload.sourceId}: ${outcome}`);
  },
  "llm.summary.backfill": async (_payload, job, ctx) => {
    await prisma.job.update({ where: { id: job.id }, data: { dedupeKey: null } }).catch(() => undefined);
    const n = await runSummaryBackfill();
    if (n) ctx.log(`${n} Quellen zum Zusammenfassen eingereiht`);
  },
};
