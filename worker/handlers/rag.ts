import { runIndexJob } from "@/lib/rag/indexing";

import type { JobHandlerMap } from "../types";

/**
 * RAG: Quelle laden, Text ziehen, zerlegen, einbetten, Chunks ersetzen
 * (lib/rag/indexing.ts). Fehler wirft der Lauf weiter — die Warteschlange
 * wiederholt mit Backoff, der Indexstatus zeigt „Fehler“.
 */
export const ragHandlers: JobHandlerMap = {
  "rag.index": async (payload, job, ctx) => {
    await runIndexJob(payload.sourceType, payload.sourceId, { jobId: job.id, signal: ctx.signal, log: ctx.log });
  },
};
