import { purgeAuditLog } from "@/lib/maintenance/audit-retention";
import { CLEANUP_JOB, runOrphanCleanup } from "@/lib/maintenance/cleanup";
import { PURGE_JOBS_JOB, runPurgeJobs } from "@/lib/maintenance/periodic";

import type { JobHandlerMap } from "../types";

/**
 * Betrieb: verwaiste Dateien, Repos und Indexzeilen entfernen (nach dem
 * Löschen eines Projekts/Topics und regelmäßig), abgelaufene Einträge des
 * AuditLog und alte Jobs löschen.
 * Eingeplant von lib/maintenance/periodic.ts.
 */
export const maintenanceHandlers: JobHandlerMap = {
  [CLEANUP_JOB]: async (payload, _job, ctx) => {
    // Zuerst und unabhängig vom Datenordner: betrifft nur die Datenbank.
    const audit = await purgeAuditLog({ log: ctx.log, signal: ctx.signal });
    ctx.log(audit.days === 0 ? "AuditLog: Löschen ausgeschaltet (AUDIT_RETENTION_DAYS=0)" : `AuditLog: ${audit.deleted} Einträge älter als ${audit.days} Tage gelöscht`);
    const r = await runOrphanCleanup({ log: ctx.log });
    if (r.skipped) {
      ctx.log(`übersprungen: ${r.reason}`);
      return;
    }
    ctx.log(
      `Anlass ${payload.reason ?? "regelmäßig"}: ${r.blobs} Inhalte, ${r.tmpFiles} temporäre Dateien, ${r.indexStatus} Indexstatus, ` +
        `${r.chunks} Chunks, ${r.repoDirs} Repo-Verzeichnisse, ${r.dropFiles} Transfer-Dateien, ${r.workDirs} Arbeitsordner, ${r.shares} Teilen-Ablagen, ${r.references} verwaiste Verweise, ${r.uploadTickets} abgelaufene Upload-Tickets, ${r.repoTokens} alte Repo-Zugriffstokens, ${r.tags} verwaiste Stichwort-Zuordnungen, ${r.resurface} verwaiste Wiedervorlagen entfernt`,
    );
  },
  [PURGE_JOBS_JOB]: async (_payload, _job, ctx) => {
    const r = await runPurgeJobs();
    ctx.log(`${r.done} erledigte und ${r.failed} alte gescheiterte Jobs gelöscht`);
  },
};
