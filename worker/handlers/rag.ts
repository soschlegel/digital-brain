import { insightHook } from "@/lib/insights/hook";
import { requestSuggestAfterIndex } from "@/lib/llm/suggest";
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
 * und Termin-/Aufgabenvorschläge anstoßen, falls am Ort der Quelle die
 * Funktion eingeschaltet ist (lib/llm/summary.ts, lib/llm/suggest.ts). Ein Fehler dabei lässt die Indexierung nicht scheitern.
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
      await requestSuggestAfterIndex(payload.sourceType, payload.sourceId).catch((err) => ctx.log(`Vorschläge nicht angestoßen: ${String(err)}`));
    }
  },
};
