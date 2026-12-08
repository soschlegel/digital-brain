import { insightHook } from "@/lib/insights/hook";
import { requestSummaryAfterIndex } from "@/lib/llm/summary";
import { runIndexJob } from "@/lib/rag/indexing";

import type { JobHandlerMap } from "../types";

/**
 * RAG: Quelle laden, Text ziehen, zerlegen, einbetten, Chunks ersetzen
 * (lib/rag/indexing.ts). Fehler wirft der Lauf weiter — die Warteschlange
 * wiederholt mit Backoff, der Indexstatus zeigt „Fehler“.
 *
 * Nach dem Laden: Erstauswertung ohne KI und ggf. Texterkennung
 * (lib/insights/hook.ts). Nach erfolgreicher Indexierung: Kurzfassung
 * anstoßen, falls am Ort der Quelle eine KI-Auswertung eingeschaltet ist
 * (lib/llm/summary.ts). Ein Fehler dabei lässt die Indexierung nicht scheitern.
 */
export const ragHandlers: JobHandlerMap = {
  "rag.index": async (payload, job, ctx) => {
    const outcome = await runIndexJob(payload.sourceType, payload.sourceId, {
      jobId: job.id,
      signal: ctx.signal,
      log: ctx.log,
      onLoaded: (loaded) => insightHook(payload.sourceType, payload.sourceId, loaded, ctx.log),
    });
    if (outcome.result === "indexed") {
      await requestSummaryAfterIndex(payload.sourceType, payload.sourceId).catch((err) => ctx.log(`Kurzfassung nicht angestoßen: ${String(err)}`));
    }
  },
};
