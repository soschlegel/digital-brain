import { runGithubBackup } from "@/lib/github-backup/run";
import { prisma } from "@/lib/prisma";

import type { JobHandlerMap } from "../types";

/**
 * Sicherung nach GitHub (lib/github-backup/run.ts). Der dedupeKey bleibt
 * während des Laufs stehen: Solange ein Lauf eingereiht ist oder läuft,
 * stellt „Jetzt sichern“ bzw. `backup_to_github` keinen zweiten ein.
 * Fehler landen am Ziel (`lastError`), nicht in der Warteschlange — ein Lauf
 * wird nie automatisch wiederholt (ein Versuch, kein Backoff gegen GitHub).
 *
 * Ein erster Lauf mit großen Dateien kann länger dauern als die Frist, nach
 * der der Runner RUNNING-Jobs für verwaist hält (30 min). Deshalb erneuert
 * der Handler die Sperre alle 5 Minuten — sonst liefe derselbe Lauf doppelt.
 */
export const githubBackupHandlers: JobHandlerMap = {
  "github.backup": async (payload, job, ctx) => {
    const keepAlive = setInterval(() => {
      void prisma.job.updateMany({ where: { id: job.id, status: "RUNNING" }, data: { lockedAt: new Date() } }).catch(() => undefined);
    }, 5 * 60_000);
    try {
      await runGithubBackup(payload.targetId, { signal: ctx.signal, log: ctx.log });
    } finally {
      clearInterval(keepAlive);
    }
  },
};
