import { prisma } from "@/lib/prisma";
import { runModelDownload } from "@/lib/transcription/model-job";
import { runTranscriptionJob } from "@/lib/transcription/run";

import type { JobHandlerMap } from "../types";

/**
 * Transkription (lib/transcription). `transcription.run` läuft auf einer
 * EIGENEN Bahn des Workers (worker/index.ts: eigene Schleife, Standard
 * höchstens ein Auftrag gleichzeitig) — eine stundenlange Transkription
 * belegt so keinen Platz der allgemeinen Warteschlange; Index, Erinnerungen
 * und Spiegel laufen weiter. Die Arbeit selbst machen Kindprozesse bzw. ein
 * Endpunkt, der Handler wartet nur.
 *
 * Der Lauf frischt die Sperre des Jobs jede Minute auf (sonst gälte er nach
 * 30 min als verwaist und liefe doppelt).
 */
export const transcriptionLaneHandlers: JobHandlerMap = {
  "transcription.run": async (payload, job, ctx) => {
    const outcome = await runTranscriptionJob(payload, { signal: ctx.signal, log: ctx.log, jobId: job.id });
    ctx.log(`Transkript ${payload.transcriptId}: ${outcome}`);
  },
};

/** Modell laden: Netz-Wartezeit, kein Rechenaufwand — allgemeine Bahn. */
export const transcriptionHandlers: JobHandlerMap = {
  "transcription.model.download": async (payload, job, ctx) => {
    const keepAlive = setInterval(() => {
      void prisma.job.updateMany({ where: { id: job.id, status: "RUNNING" }, data: { lockedAt: new Date() } }).catch(() => undefined);
    }, 60_000);
    try {
      await runModelDownload(payload, { signal: ctx.signal, log: ctx.log, jobId: job.id });
    } finally {
      clearInterval(keepAlive);
    }
  },
};
