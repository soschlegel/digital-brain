/**
 * Erstauswertung einer Datei bzw. eines Links für die Detailseite — mit
 * Leserecht am Ort der Quelle (lib/access). Termine nur ab heute, mit Merker
 * (eingetragen bzw. „Kein Termin“); in archivierten Projekten nur schon
 * Eingetragenes. Kurzauszug und Stichworte zeigt `SourceSummaryPanel`
 * (lib/llm/summary.ts, Vorrang KI vor regelbasiert).
 */
import { z } from "zod";

import { requireContentRole, type Actor } from "@/lib/access";
import type { CalendarMark } from "@/lib/calendar/suggest";
import { compareDates, parseIsoDate, parseTime, zonedDate } from "@/lib/dates/zone";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { isProjectArchived } from "@/lib/projects/archive";
import { getSource } from "@/lib/rag/sources";

import { formatIban, type FoundAmount, type FoundDate } from "./analyze";
import { storedInsight, INSIGHT_SOURCE_TYPES, type InsightFacts, type InsightSourceType } from "./service";

export type SourceDateSuggestion = FoundDate & { durationMinutes: number; mark: CalendarMark | null };

export type OcrView = { state: "DONE" | "FAILED" | "PENDING"; pagesDone: number; pageCount: number; message: string | null; found: boolean };

export type InsightView = {
  facts: InsightFacts;
  amounts: FoundAmount[];
  /** In Vierergruppen. */
  ibans: string[];
  dates: SourceDateSuggestion[];
  ocr: OcrView | null;
  canEdit: boolean;
  place: { projectId: string; topicId: string | null };
};

const input = z.object({ sourceType: z.enum(INSIGHT_SOURCE_TYPES), sourceId: z.string().min(1).max(100) });

function duration(d: FoundDate): number {
  if (d.allDay) return 24 * 60;
  const s = d.startTime ? parseTime(d.startTime) : null;
  const e = d.endTime ? parseTime(d.endTime) : null;
  return s && e ? e.h * 60 + e.min - (s.h * 60 + s.min) : 60;
}

export async function getSourceInsight(actor: Actor, sourceType: InsightSourceType, sourceId: string, opts: { now?: Date; includeDismissed?: boolean } = {}): Promise<InsightView | null> {
  input.parse({ sourceType, sourceId });
  const scope = await getSource(sourceType).scope(sourceId);
  if (!scope) throw new NotFoundError();
  const role = await requireContentRole(actor, scope, "VIEWER");
  const [stored, ocrRow, ocrJob] = await Promise.all([
    storedInsight(sourceType, sourceId),
    sourceType === "FILE" ? prisma.fileOcr.findUnique({ where: { fileId: sourceId }, select: { state: true, pagesDone: true, pageCount: true, message: true, pages: true, sha256: true } }) : null,
    sourceType === "FILE" ? prisma.job.findFirst({ where: { type: "ocr.run", status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["fileId"], equals: sourceId } }, select: { id: true } }) : null,
  ]);
  if (!stored && !ocrJob) return null;

  const today = zonedDate(opts.now ?? new Date());
  const archived = await isProjectArchived(scope.projectId);
  const marks = new Map(
    (
      await prisma.sourceCalendarEntry.findMany({ where: { sourceType, sourceId }, include: { user: { select: { name: true, email: true } } } })
    ).map((r) => [r.key, { way: r.way, who: r.user ? (r.user.name ?? r.user.email) : null, at: r.createdAt, eventUrl: r.eventUrl, date: r.date, startTime: r.startTime } satisfies CalendarMark]),
  );
  const dates: SourceDateSuggestion[] = [];
  for (const d of stored?.dates ?? []) {
    const day = parseIsoDate(d.date);
    if (!day || compareDates(day, today) < 0) continue;
    const mark = marks.get(d.key) ?? null;
    if (mark?.way === "DISMISSED" && !opts.includeDismissed) continue;
    if (archived && !mark) continue;
    dates.push({ ...d, durationMinutes: duration(d), mark });
  }

  let ocr: OcrView | null = null;
  if (ocrJob) ocr = { state: "PENDING", pagesDone: 0, pageCount: 0, message: null, found: false };
  else if (ocrRow) {
    ocr = { state: ocrRow.state, pagesDone: ocrRow.pagesDone, pageCount: ocrRow.pageCount, message: ocrRow.message, found: Array.isArray(ocrRow.pages) && ocrRow.pages.length > 0 };
  }

  return {
    facts: stored?.facts ?? {},
    amounts: stored?.amounts ?? [],
    ibans: (stored?.ibans ?? []).map(formatIban),
    dates,
    ocr,
    canEdit: role === "EDITOR" || role === "MANAGER",
    place: { projectId: scope.projectId, topicId: scope.topicId },
  };
}
