import { ensureMirrorSchedules, runMirrorSync, scheduleNextMirrorSync } from "@/lib/git/mirror";
import { runPushMirror, schedulePushMirrorRetry } from "@/lib/git/push-mirror";
import { prisma } from "@/lib/prisma";

import type { JobHandlerMap } from "../types";

/**
 * Git: Spiegel abholen. (Repos indexiert der allgemeine Job "rag.index" —
 * die Quellart REPO bringt ihren eigenen Lauf mit, lib/git/index-source.ts.)
 *
 * Der Job löst zuerst seinen dedupeKey, damit „Jetzt abholen“ während des
 * Laufs einen neuen Lauf einstellen kann und der nächste Intervall-Lauf
 * eingeplant werden kann. Fehler landen am Repo (`lastSyncError`), nicht in
 * der Warteschlange: der Job gilt als erledigt, der nächste Lauf folgt im
 * Intervall.
 */
export const gitHandlers: JobHandlerMap = {
  "git.mirror.sync": async (payload, job, ctx) => {
    await prisma.job.update({ where: { id: job.id }, data: { dedupeKey: null } }).catch(() => undefined);
    try {
      await runMirrorSync(payload.repoId, { signal: ctx.signal, log: ctx.log });
    } finally {
      await scheduleNextMirrorSync(payload.repoId).catch((err) => ctx.log(`Nächsten Abruf nicht eingeplant: ${String(err)}`));
    }
  },
  // Regelmäßig (lib/maintenance/periodic.ts): Spiegel, deren Abruf-Job
  // verloren ging, bekommen wieder einen.
  "git.mirror.ensure": async () => {
    await ensureMirrorSchedules();
  },
  // Push-Ziel eines eigenen Repos bedienen (lib/git/push-mirror.ts). Wie beim
  // Spiegel zuerst den dedupeKey lösen: Ein Push während des Laufs stellt so
  // einen neuen Lauf ein. Netzfehler → neuer Versuch mit wachsendem Abstand;
  // Abweichung oder Ablehnung → nur Status am Ziel, keine Wiederholung.
  "git.push-mirror": async (payload, job, ctx) => {
    await prisma.job.update({ where: { id: job.id }, data: { dedupeKey: null } }).catch(() => undefined);
    const out = await runPushMirror(payload.repoId, { signal: ctx.signal, log: ctx.log, manual: payload.manual });
    if (out.result === "failed" && out.retry && !ctx.signal.aborted) {
      const attempt = (payload.attempt ?? 0) + 1;
      if (await schedulePushMirrorRetry(payload.repoId, attempt).catch(() => false)) ctx.log(`Push-Ziel ${payload.repoId}: neuer Versuch ${attempt} eingeplant.`);
    }
  },
};
