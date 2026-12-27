/**
 * Bestand nachziehen (Issue #61): Dateien und Links ohne Erstauswertung im
 * aktuellen Regelstand werten nacheinander und gedrosselt aus.
 *
 * Last (Zielsystem NAS mit schwacher CPU): ein Job je
 * `INSIGHT_BACKFILL_SPACING_SECONDS` (Standard 15 s), höchstens
 * `BACKFILL_BATCH` je Lauf, danach stellt sich der Lauf nach dem letzten Job
 * erneut ein. Der Einzeljob lädt die Quelle (Textauszug im Rechen-Thread),
 * wertet aus und speichert — stößt aber KEINE Neuindizierung an. Nur wo die
 * Texterkennung neuen Text findet, wird die Datei neu indexiert (lib/ocr).
 *
 * Start: beim Hochfahren des Workers, wenn der gespeicherte Regelstand
 * (`insights.rulesVersion`) nicht dem aktuellen entspricht; beim Einschalten
 * der Texterkennung der Teil „Scans erkennen“; beim Wiederherstellen eines
 * Projekts oder Topics (lib/projects/archive.ts) beides nur für diesen Ort —
 * die großen Läufe lassen Archiviertes aus und gelten danach als fertig.
 */
import { Prisma } from "@/lib/generated/prisma/client";

import { positiveIntFromEnv } from "@/lib/env-number";
import { enqueue } from "@/lib/jobs/queue";
import { requestOcr } from "@/lib/ocr/run";
import { isOcrEnabled, writeOcrEnabled } from "@/lib/ocr/settings";
import type { Actor } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { activeTopicSql, isPlaceArchived } from "@/lib/projects/archive";
import { getSource } from "@/lib/rag/sources";

import { RULES_VERSION } from "./analyze";
import { analyzeLoadedSource, INSIGHT_SOURCE_TYPES, type InsightOutcome, type InsightSourceType } from "./service";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Erstauswertung einer Quelle ohne Neuindizierung (Bestand, lib/insights/backfill.ts). */
    "insight.analyze": { sourceType: InsightSourceType; sourceId: string; /** Regelstand beim Einreihen (fehlt bei Jobs von Stand 1). */ rulesVersion?: number };
    /**
     * Bestand gedrosselt einreihen. `ocrOnly`: nur Scans ohne Texterkennung (nach dem Einschalten).
     * `projectId`/`topicId`: nur dieser Ort (nach dem Wiederherstellen aus dem Archiv), Auswertung und danach Scans.
     */
    "insight.backfill": InsightBackfillPayload;
  }
}

export type InsightBackfillPayload = { ocrOnly?: boolean; projectId?: string; topicId?: string };

export const RULES_VERSION_KEY = "insights.rulesVersion";
export const BACKFILL_BATCH = 100;

/** Abstand der Einzeljobs (INSIGHT_BACKFILL_SPACING_SECONDS, Standard 15 s). */
export function backfillSpacingMs(env: Record<string, string | undefined> = process.env): number {
  return positiveIntFromEnv(env.INSIGHT_BACKFILL_SPACING_SECONDS, 15) * 1000;
}

export function analyzeDedupeKey(type: InsightSourceType, id: string): string {
  return `insight.analyze:${type}:${id}`;
}

/** Beim Start des Workers: Lauf einstellen, falls der Bestand nicht zum Regelstand passt. */
export async function ensureInsightBackfill(): Promise<boolean> {
  const row = await prisma.instanceSetting.findUnique({ where: { key: RULES_VERSION_KEY } });
  if (row?.value === RULES_VERSION) return false;
  const res = await enqueue("insight.backfill", {}, { dedupeKey: "insight.backfill", maxAttempts: 3 });
  return !res.deduplicated;
}

/** Nur Quellen des Orts (Alias `alias`, fester Bezeichner im Code); ohne Ort: keine Einschränkung. */
function inPlaceSql({ projectId, topicId }: InsightBackfillPayload, alias: string): Prisma.Sql {
  const a = Prisma.raw(`"${alias}"`);
  return topicId ? Prisma.sql`AND ${a}."topicId" = ${topicId}` : projectId ? Prisma.sql`AND ${a}."projectId" = ${projectId}` : Prisma.empty;
}

/** Beginn eines Laufs für einen Ort: hinter den schon wartenden Jobs dieser Art, damit der Abstand insgesamt gilt. */
async function startAfterWaiting(type: "insight.analyze" | "ocr.run", now: Date, spacing: number): Promise<number> {
  const last = await prisma.job.aggregate({ where: { type, status: "PENDING" }, _max: { runAt: true } });
  return Math.max(now.getTime(), last._max.runAt ? last._max.runAt.getTime() + spacing : 0);
}

const TABLE: Record<InsightSourceType, Prisma.Sql> = { FILE: Prisma.sql`"FileEntry"`, BOOKMARK: Prisma.sql`"Bookmark"` };

/**
 * Reiht bis zu `BACKFILL_BATCH` Quellen ohne aktuelle Auswertung ein (neueste
 * zuerst, archivierte Projekte nicht). Gescheiterte Einzeljobs sperren nur
 * im selben Regelstand — sie werden nie gelöscht, und die Quelle bliebe sonst
 * für immer auf dem alten Stand. Liefert die Zahl; 0 = Bestand fertig.
 *
 * Mit Ort (nach dem Wiederherstellen): nur dessen Quellen, hinten angestellt
 * an schon wartende Einzeljobs, damit der Abstand auch dann gilt, wenn
 * gerade der große Lauf arbeitet oder mehrere Orte zurückkommen. Den
 * gemerkten Regelstand ändert ein solcher Lauf nie — er sagt nichts über
 * den übrigen Bestand. Ist der Ort durch, folgen im selben Lauf seine Scans
 * ohne Texterkennung (Issue #148): Sie wurde vielleicht eingeschaltet, während
 * er archiviert war, oder ein wartender Auftrag verfiel im Archiv.
 */
export async function runInsightBackfill(payload: InsightBackfillPayload = {}, now = new Date()): Promise<number> {
  const spacing = backfillSpacingMs();
  if (payload.ocrOnly) return runOcrBackfill(payload, now, spacing);
  const placeId = payload.topicId ?? payload.projectId;
  const inPlace = inPlaceSql(payload, "s");
  const start = placeId ? await startAfterWaiting("insight.analyze", now, spacing) : now.getTime();
  let n = 0;
  for (const type of INSIGHT_SOURCE_TYPES) {
    if (n >= BACKFILL_BATCH) break;
    const found = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT s."id" FROM ${TABLE[type]} s
      JOIN "Project" p ON p."id" = s."projectId" AND p."archivedAt" IS NULL
      WHERE ${activeTopicSql("s")} ${inPlace}
        AND NOT EXISTS (SELECT 1 FROM "SourceInsight" i WHERE i."sourceType"::text = ${type} AND i."sourceId" = s."id" AND i."rulesVersion" >= ${RULES_VERSION})
        AND NOT EXISTS (SELECT 1 FROM "Job" j WHERE j."type" = 'insight.analyze' AND j."payload"->>'sourceId' = s."id"
          AND (j."status" IN ('PENDING', 'RUNNING') OR (j."status" = 'FAILED' AND j."payload"->>'rulesVersion' = ${String(RULES_VERSION)})))
      ORDER BY s."updatedAt" DESC
      LIMIT ${BACKFILL_BATCH - n}`;
    for (const r of found) {
      await enqueue("insight.analyze", { sourceType: type, sourceId: r.id, rulesVersion: RULES_VERSION }, { dedupeKey: analyzeDedupeKey(type, r.id), maxAttempts: 2, runAt: new Date(start + n * spacing) });
      n++;
    }
  }
  if (placeId) {
    // Weniger als ein Schub = alles eingereiht; dann die Scans des Orts.
    if (n < BACKFILL_BATCH) return n + (await runOcrBackfill(payload, now, spacing));
    await enqueue("insight.backfill", payload, { dedupeKey: `insight.backfill.next:${placeId}`, maxAttempts: 3, runAt: new Date(start + n * spacing) });
  } else if (n >= BACKFILL_BATCH) {
    await enqueue("insight.backfill", {}, { dedupeKey: "insight.backfill.next", maxAttempts: 3, runAt: new Date(now.getTime() + n * spacing) });
  } else if (n === 0) {
    // Fertig: beim nächsten Start nichts mehr einreihen. (Quellen, deren Auswertung scheiterte, bleiben
    // ohne Zeile und kommen bei ihrer nächsten Indexierung dran.)
    await prisma.instanceSetting.upsert({ where: { key: RULES_VERSION_KEY }, create: { key: RULES_VERSION_KEY, value: RULES_VERSION }, update: { value: RULES_VERSION } });
  } else {
    // Rest des Bestands: nach diesem Schub noch einmal nachsehen (dann meist 0 → fertig).
    await enqueue("insight.backfill", {}, { dedupeKey: "insight.backfill.next", maxAttempts: 3, runAt: new Date(now.getTime() + n * spacing + spacing) });
  }
  return n;
}

/**
 * Scans ohne Texterkennung einreihen, ebenfalls gestreckt: nach dem
 * Einschalten der Erkennung überall, nach dem Wiederherstellen nur am Ort
 * (hinter schon wartenden Läufen). Wartet für eine Datei noch die
 * Erstauswertung, stellt sie den Auftrag selbst ein (`runInsightAnalyze`, mit
 * Seitenliste) — hier wäre er doppelt. Ein laufender `ocr.run` hat seinen
 * dedupeKey schon abgegeben, deshalb zählt der Inhalt des Jobs.
 */
async function runOcrBackfill(place: InsightBackfillPayload, now: Date, spacing: number): Promise<number> {
  if (!(await isOcrEnabled())) return 0;
  const placeId = place.topicId ?? place.projectId;
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT i."sourceId" AS id FROM "SourceInsight" i
    JOIN "FileEntry" f ON f."id" = i."sourceId"
    JOIN "Project" p ON p."id" = f."projectId" AND p."archivedAt" IS NULL
    WHERE i."sourceType" = 'FILE' AND (i."facts"->>'scan') = 'true' AND ${activeTopicSql("f")} ${inPlaceSql(place, "f")}
      AND NOT EXISTS (SELECT 1 FROM "FileOcr" o WHERE o."fileId" = f."id" AND o."sha256" = f."sha256")
      AND NOT EXISTS (SELECT 1 FROM "Job" j WHERE j."status" IN ('PENDING', 'RUNNING')
        AND ((j."type" = 'ocr.run' AND j."payload"->>'fileId' = f."id") OR (j."type" = 'insight.analyze' AND j."payload"->>'sourceId' = f."id")))
    ORDER BY f."updatedAt" DESC
    LIMIT ${BACKFILL_BATCH}`;
  if (rows.length === 0) return 0;
  const start = placeId ? await startAfterWaiting("ocr.run", now, spacing) : now.getTime();
  let n = 0;
  for (const r of rows) {
    // Seitenliste kennt erst der Textauszug — ohne Liste liest der Lauf von vorn bis zur Seitengrenze.
    if (await requestOcr(r.id, { runAt: new Date(start + n * spacing) })) n++;
  }
  // Nichts einzureihen (Tesseract fehlt): Dieselben Zeilen kämen sonst endlos wieder.
  if (rows.length >= BACKFILL_BATCH && n > 0) {
    await enqueue("insight.backfill", { ...place, ocrOnly: true }, { dedupeKey: placeId ? `insight.backfill.ocr:${placeId}` : "insight.backfill.ocr", maxAttempts: 3, runAt: new Date(start + n * spacing + spacing) });
  }
  return n;
}

/**
 * Einzeljob des Bestands: Quelle laden (Textauszug im Rechen-Thread),
 * auswerten, speichern. KEINE Neuindizierung — der Kurzauszug erscheint
 * sofort auf der Detailseite und geht beim nächsten Index-Lauf der Quelle
 * mit in den Suchindex.
 */
export async function runInsightAnalyze(payload: { sourceType: InsightSourceType; sourceId: string }): Promise<InsightOutcome | "gone" | "archived"> {
  const provider = getSource(payload.sourceType);
  const scope = await provider.scope(payload.sourceId);
  if (!scope) return "gone";
  // Archiviertes Projekt oder Topic (Regel 7a): ruht.
  if (await isPlaceArchived(scope)) return "archived";
  const loaded = await provider.load(payload.sourceId);
  if (!loaded) return "gone";
  const outcome = (await analyzeLoadedSource(payload.sourceType, payload.sourceId, loaded)) ?? "unchanged";
  const ins = loaded.insight;
  if (payload.sourceType === "FILE" && ins?.scan && !ins.ocr) {
    const pages = ins.emptyPages ?? (ins.meta?.pageCount ? Array.from({ length: ins.meta.pageCount }, (_, i) => i + 1) : undefined);
    await requestOcr(payload.sourceId, { pages, runAt: new Date(Date.now() + backfillSpacingMs()) });
  }
  return outcome;
}

/**
 * Texterkennung ein- bzw. ausschalten (Admin, Web-Sitzung; Prüfung in
 * `writeOcrEnabled`). Einschalten reiht die schon bekannten Scans ohne
 * erkannten Text gedrosselt ein.
 */
export async function setOcr(actor: Actor, enabled: boolean): Promise<void> {
  const changed = await writeOcrEnabled(actor, enabled);
  if (enabled && changed) await enqueue("insight.backfill", { ocrOnly: true }, { dedupeKey: "insight.backfill.ocr", maxAttempts: 3 });
}
