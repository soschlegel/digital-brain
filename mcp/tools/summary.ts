/**
 * Automatisch erzeugte Kurzfassung und Stichworte (lib/llm/summary.ts) für
 * get_note, get_file und get_link. Steht in einer eigenen Daten-Markierung
 * und ist ausdrücklich als von einem Sprachmodell erzeugt gekennzeichnet —
 * nicht als Text der Nutzer.
 */
import { getSourceSummary, type SummarySourceType } from "@/lib/llm/summary";

import { dataBlock } from "./common";
import type { ToolContext } from "../context";

export async function summaryBlock(
  ctx: ToolContext,
  sourceType: SummarySourceType,
  sourceId: string,
): Promise<{ text: string | null; data: { text: string; keywords: string[]; origin: string | null; generatedBy: string | null; model: string | null; generatedAt: string | null } | null }> {
  const s = await getSourceSummary(ctx.actor, sourceType, sourceId).catch(() => null);
  if (!s?.summary) return { text: null, data: null };
  const how = s.origin === "RULES" ? "rule-based extract, no LLM" : "LLM output";
  const label = `${sourceType.toLowerCase()} ${sourceId} automatically generated summary (${how}, not written by a user, may be wrong)`;
  const by = s.origin === "RULES" ? "rule-based, without an LLM" : `by ${s.endpointName ?? "an LLM"}${s.model ? `, model ${s.model}` : ""}`;
  return {
    text: `automatically generated summary and keywords (${by}):\n${dataBlock(ctx, label, `${s.summary}\nkeywords: ${s.keywords.join(", ")}`)}`,
    data: { text: s.summary, keywords: s.keywords, origin: s.origin, generatedBy: s.endpointName, model: s.model, generatedAt: s.generatedAt?.toISOString() ?? null },
  };
}
