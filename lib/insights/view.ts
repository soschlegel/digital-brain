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
import { fileKind } from "@/lib/content/mime";
import { NotFoundError } from "@/lib/errors";
import { DEFER_REASON_UNAVAILABLE } from "@/lib/llm/availability";
import { visionAvailableFor } from "@/lib/llm/vision";
import { ocrImageProblem, ocrRetryAvailable } from "@/lib/ocr/run";
import { prisma } from "@/lib/prisma";
import { isScopeArchived } from "@/lib/projects/archive";
import { getSource } from "@/lib/rag/sources";

import { formatIban, type FoundAmount, type FoundDate } from "./analyze";
import { storedInsight, INSIGHT_SOURCE_TYPES, type InsightFacts, type InsightSourceType } from "./service";

export type SourceDateSuggestion = FoundDate & { durationMinutes: number; mark: CalendarMark | null };

export type OcrView = {
  state: "DONE" | "FAILED" | "PENDING";
  pagesDone: number;
  pageCount: number;
  message: string | null;
  /** Nur engine LLM: Meldung der Texterkennung, die vorher lief. */
  ocrMessage: string | null;
  found: boolean;
  /** Herkunft des Textes: Tesseract (regelbasiert) oder Bildmodell eines KI-Endpunkts. */
  engine: "TESSERACT" | "LLM";
  endpointName: string | null;
  model: string | null;
};

/** Lesen mit dem Bildmodell (lib/llm/vision.ts): möglich am Ort, läuft gerade, letzte Meldung. */
export type VisionView = { available: boolean; pending: boolean; waiting: boolean; message: string | null };

export type InsightView = {
  facts: InsightFacts;
  amounts: FoundAmount[];
  /** In Vierergruppen. */
  ibans: string[];
  dates: SourceDateSuggestion[];
  ocr: OcrView | null;
  vision: VisionView | null;
  /** Bild, das die Texterkennung nie liest (zu groß, fremdes Format): der Grund. */
  imageProblem: string | null;
  /** „Erneut lesen“ möglich: Texterkennung konnte von dieser Fassung keine Seite lesen (`ocrReadNothing`), kein Lauf offen, Bearbeitungsrecht, nicht im Archiv. */
  ocrRetry: boolean;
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
  const [stored, ocrStored, ocrJob, file, visionJob] = await Promise.all([
    storedInsight(sourceType, sourceId),
    sourceType === "FILE"
      ? prisma.fileOcr.findUnique({ where: { fileId: sourceId }, select: { state: true, pagesDone: true, pageCount: true, message: true, ocrMessage: true, pages: true, sha256: true, engine: true, endpointName: true, model: true } })
      : null,
    sourceType === "FILE" ? prisma.job.findFirst({ where: { type: "ocr.run", status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["fileId"], equals: sourceId } }, select: { id: true } }) : null,
    sourceType === "FILE" ? prisma.fileEntry.findUnique({ where: { id: sourceId }, select: { name: true, mimeType: true, size: true, sha256: true, vision: { select: { sha256: true, message: true } } } }) : null,
    sourceType === "FILE" ? prisma.job.findFirst({ where: { type: "llm.vision", status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["fileId"], equals: sourceId } }, select: { lastError: true } }) : null,
  ]);
  if (!stored && !ocrJob && !visionJob) return null;
  // Ergebnis einer früheren Fassung: Es sagt nichts über den aktuellen Inhalt.
  const ocrRow = ocrStored && ocrStored.sha256 === file?.sha256 ? ocrStored : null;

  const today = zonedDate(opts.now ?? new Date());
  const archived = await isScopeArchived(scope);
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
  if (ocrJob) ocr = { state: "PENDING", pagesDone: 0, pageCount: 0, message: null, ocrMessage: null, found: false, engine: "TESSERACT", endpointName: null, model: null };
  else if (ocrRow) {
    ocr = {
      state: ocrRow.state,
      pagesDone: ocrRow.pagesDone,
      pageCount: ocrRow.pageCount,
      message: ocrRow.message,
      ocrMessage: ocrRow.ocrMessage,
      found: Array.isArray(ocrRow.pages) && ocrRow.pages.length > 0,
      engine: ocrRow.engine,
      endpointName: ocrRow.endpointName,
      model: ocrRow.model,
    };
  }
  // Bildmodell: nur bei Scans und Fotos, nur wenn am Ort eingeschaltet (lib/llm/vision.ts entscheidet über den Ort).
  const scanLike = Boolean(stored?.facts.scan || stored?.facts.ocr || ocrRow || (file && fileKind(file.name, file.mimeType) === "image"));
  const visionAvailable = Boolean(file && scanLike && (await visionAvailableFor(scope, file)));
  const vision: VisionView | null =
    visionAvailable || visionJob || file?.vision
      ? {
          available: visionAvailable,
          pending: Boolean(visionJob),
          waiting: Boolean(visionJob?.lastError?.includes(DEFER_REASON_UNAVAILABLE)),
          message: file?.vision && file.vision.sha256 === file.sha256 ? file.vision.message : null,
        }
      : null;

  const canEdit = role === "EDITOR" || role === "MANAGER";
  const ocrRetry = Boolean(canEdit && !archived && !ocrJob && !visionJob && file && (await ocrRetryAvailable(file, ocrRow)));

  return {
    facts: stored?.facts ?? {},
    amounts: stored?.amounts ?? [],
    ibans: (stored?.ibans ?? []).map(formatIban),
    dates,
    ocr,
    vision,
    imageProblem: file ? ocrImageProblem(file) : null,
    ocrRetry,
    canEdit,
    place: { projectId: scope.projectId, topicId: scope.topicId },
  };
}
