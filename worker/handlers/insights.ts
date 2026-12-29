import { runInsightAnalyze, runInsightBackfill } from "@/lib/insights/backfill";
import { requestVisionIfNeeded, runVisionJob } from "@/lib/llm/vision";
import { runOcrJob } from "@/lib/ocr/run";
import { prisma } from "@/lib/prisma";

import type { JobHandlerMap } from "../types";

/**
 * Erstauswertung ohne KI (lib/insights): Bestand gedrosselt nachziehen —
 * allgemeine Bahn, je Job eine Quelle.
 */
export const insightHandlers: JobHandlerMap = {
  "insight.analyze": async (payload, _job, ctx) => {
    const outcome = await runInsightAnalyze(payload);
    ctx.log(`${payload.sourceType} ${payload.sourceId}: ${outcome}`);
  },
  "insight.backfill": async (payload, job, ctx) => {
    await prisma.job.update({ where: { id: job.id }, data: { dedupeKey: null } }).catch(() => undefined);
    const n = await runInsightBackfill(payload);
    if (n) ctx.log(`${n} Quellen zur Erstauswertung eingereiht${payload.ocrOnly ? " (Texterkennung)" : payload.projectId || payload.topicId ? " (wiederhergestellter Ort)" : ""}`);
  },
};

/**
 * Texterkennung (lib/ocr) auf der Bahn für lange Läufe (worker/index.ts,
 * zusammen mit der Transkription): Ein Scan mit vielen Seiten belegt so
 * keinen Platz der allgemeinen Bahn. Die Arbeit machen Kindprozesse
 * (pdftoppm, tesseract) mit niedriger Priorität; der Handler wartet nur und
 * frischt die Sperre des Jobs auf.
 *
 * Danach entscheidet lib/llm/vision.ts, ob das Bildmodell des Ortes die
 * Datei lesen soll (Tesseract fand kaum etwas, scheiterte oder kann nicht
 * laufen); `llm.vision` läuft auf derselben Bahn (viele Seiten, langsame
 * lokale Modelle).
 */
function keepAlive(jobId: string) {
  return setInterval(() => {
    void prisma.job.updateMany({ where: { id: jobId, status: "RUNNING" }, data: { lockedAt: new Date() } }).catch(() => undefined);
  }, 60_000);
}

export const ocrLaneHandlers: JobHandlerMap = {
  "ocr.run": async (payload, job, ctx) => {
    await prisma.job.update({ where: { id: job.id }, data: { dedupeKey: null } }).catch(() => undefined);
    const timer = keepAlive(job.id);
    try {
      const outcome = await runOcrJob(payload, { signal: ctx.signal, log: ctx.log });
      ctx.log(`Datei ${payload.fileId}: Texterkennung ${outcome}`);
      if (outcome !== "gone" && outcome !== "unchanged" && (await requestVisionIfNeeded(payload.fileId, { pages: payload.pages, pagesTotal: payload.pagesTotal }))) ctx.log(`Datei ${payload.fileId}: Bildmodell eingereiht`);
    } finally {
      clearInterval(timer);
    }
  },
  "llm.vision": async (payload, job, ctx) => {
    await prisma.job.update({ where: { id: job.id }, data: { dedupeKey: null } }).catch(() => undefined);
    const timer = keepAlive(job.id);
    try {
      const outcome = await runVisionJob(payload, { signal: ctx.signal, log: ctx.log });
      ctx.log(`Datei ${payload.fileId}: Bildmodell ${outcome}`);
    } finally {
      clearInterval(timer);
    }
  },
};
