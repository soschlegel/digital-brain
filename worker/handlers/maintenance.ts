import { CLEANUP_JOB, runOrphanCleanup } from "@/lib/maintenance/cleanup";

import type { JobHandlerMap } from "../types";

/**
 * Betrieb: verwaiste Dateien, Repos und Indexzeilen entfernen. Eingestellt
 * nach dem Löschen eines Projekts/Topics (lib/projects/service.ts) und
 * regelmäßig.
 */
export const maintenanceHandlers: JobHandlerMap = {
  [CLEANUP_JOB]: async (payload, _job, ctx) => {
    const r = await runOrphanCleanup({ log: ctx.log });
    if (r.skipped) {
      ctx.log(`übersprungen: ${r.reason}`);
      return;
    }
    ctx.log(
      `Anlass ${payload.reason ?? "regelmäßig"}: ${r.blobs} Inhalte, ${r.tmpFiles} temporäre Dateien, ${r.indexStatus} Indexstatus, ` +
        `${r.chunks} Chunks, ${r.repoDirs} Repo-Verzeichnisse, ${r.dropFiles} Transfer-Dateien entfernt`,
    );
  },
};
