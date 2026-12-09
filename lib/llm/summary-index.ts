/**
 * Kurzfassung und Stichworte einer Quelle — gemeinsame Andockstelle für
 * ALLE Erzeuger (Tabelle SourceSummary, je Herkunft eine Zeile):
 *  - LLM: Sprachmodell eines KI-Endpunkts (lib/llm/summary.ts)
 *  - RULES: regelbasiert ohne Sprachmodell (späteres Paket „Erstauswertung
 *    ohne KI“) — schreibt seine Zeile mit `origin: "RULES"` und ohne
 *    Endpunkt/Modell, ruft danach `requestIndex`.
 *
 * Vorrang-Regel (hier und nur hier): Ein LLM-Ergebnis geht in Anzeige und
 * Index vor; das regelbasierte bleibt als Rückfall (sichtbar, wenn es kein
 * LLM-Ergebnis gibt oder dieses gelöscht wurde).
 *
 * Die Indexierung (lib/rag/indexing.ts) hängt an die Abschnitte einer Quelle
 * EINEN weiteren mit der Überschrift `SUMMARY_HEADING` an — ohne die
 * Zerlegung selbst zu ändern.
 *
 * Bewusst ohne Abhängigkeit zu lib/rag (sonst Ringabhängigkeit).
 */
import type { ChunkSourceType, SourceSummary, SummaryOrigin } from "@/lib/generated/prisma/client";

import { prisma, type Db } from "@/lib/prisma";

/** Überschrift des Abschnitts mit der automatisch erzeugten Kurzfassung (Chunk-`heading`). */
export const SUMMARY_HEADING = "Automatische Kurzfassung";

/** Reihenfolge des Vorrangs: zuerst LLM, dann regelbasiert. */
export const SUMMARY_PRECEDENCE: readonly SummaryOrigin[] = ["LLM", "RULES"];

/** Wählt aus den Zeilen einer Quelle die anzuzeigende (rein, getestet). */
export function preferredSummary<T extends Pick<SourceSummary, "origin" | "summary">>(rows: readonly T[]): T | null {
  for (const origin of SUMMARY_PRECEDENCE) {
    const r = rows.find((x) => x.origin === origin && x.summary);
    if (r) return r;
  }
  return null;
}

export function summaryIndexText(summary: string, keywords: readonly string[]): string {
  return keywords.length ? `${summary}\n\nStichworte: ${keywords.join(", ")}` : summary;
}

/** Alle Zeilen einer Quelle (je Herkunft eine). */
export async function summaryRows(sourceType: ChunkSourceType, sourceId: string, db: Db = prisma): Promise<SourceSummary[]> {
  return db.sourceSummary.findMany({ where: { sourceType, sourceId } });
}

/** Text des Zusatzabschnitts (bevorzugte Kurzfassung) oder null. */
export async function summaryChunkText(sourceType: ChunkSourceType, sourceId: string, db: Db = prisma): Promise<string | null> {
  const row = preferredSummary(await summaryRows(sourceType, sourceId, db));
  return row?.summary ? summaryIndexText(row.summary, row.keywords) : null;
}

/** Ist ein Chunk der Abschnitt mit der Kurzfassung? (Anzeige in Suche und MCP) */
export function isSummaryHeading(heading: readonly string[] | undefined): boolean {
  return heading?.[0] === SUMMARY_HEADING;
}

export const ORIGIN_LABEL: Record<SummaryOrigin, string> = {
  LLM: "von einem Sprachmodell",
  RULES: "regelbasiert, ohne KI",
};
