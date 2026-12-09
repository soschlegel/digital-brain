/**
 * Andockstelle im Index-Lauf des Workers (`onLoaded` von runIndexJob,
 * worker/handlers/rag.ts): Erstauswertung ohne KI speichern und — bei Scans
 * ohne erkannten Text — die Texterkennung bzw. das Bildmodell einreihen.
 *
 * Eigene Datei, damit lib/rag nicht von lib/ocr abhängt (lib/ocr stellt
 * selbst Index-Jobs ein).
 */
import type { ChunkSourceType } from "@/lib/generated/prisma/client";

import { requestVisionIfNeeded } from "@/lib/llm/vision";
import { requestOcr } from "@/lib/ocr/run";
import type { LoadedSource } from "@/lib/rag/sources";

import { analyzeLoadedSource, isInsightSource } from "./service";

export async function insightHook(sourceType: ChunkSourceType, sourceId: string, loaded: LoadedSource, log?: (m: string) => void): Promise<void> {
  if (!isInsightSource(sourceType)) return;
  const outcome = await analyzeLoadedSource(sourceType, sourceId, loaded);
  if (outcome === "saved") log?.(`${sourceType} ${sourceId}: Erstauswertung gespeichert`);
  const ins = loaded.insight;
  if (sourceType === "FILE" && ins?.scan && !ins.ocr) {
    const pages = ins.emptyPages ?? (ins.meta?.pageCount ? Array.from({ length: ins.meta.pageCount }, (_, i) => i + 1) : undefined);
    if (await requestOcr(sourceId, { pages })) log?.(`FILE ${sourceId}: Texterkennung eingereiht`);
    // Tesseract aus, nicht verfügbar oder schon dürftig gelaufen: ggf. das Bildmodell des Ortes (lib/llm/vision.ts).
    else if (await requestVisionIfNeeded(sourceId, { pages })) log?.(`FILE ${sourceId}: Bildmodell eingereiht`);
  }
}
