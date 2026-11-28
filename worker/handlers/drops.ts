import { CLEANUP_JOB, runDropCleanup } from "@/lib/drops/service";

import type { JobHandlerMap } from "../types";

/**
 * Transfer: abgelaufene Einträge samt Dateien löschen. Der Job plant sich
 * selbst zum nächsten Ablauf neu; eingeplant wird er beim Anlegen eines
 * Eintrags (lib/drops/service.ts, `scheduleDropCleanup`).
 */
export const dropHandlers: JobHandlerMap = {
  [CLEANUP_JOB]: async (_payload, job, ctx) => {
    const { removed, nextRunAt } = await runDropCleanup({ jobId: job.id });
    ctx.log(`${removed} abgelaufene Einträge gelöscht${nextRunAt ? `, nächster Lauf ${nextRunAt.toISOString()}` : ""}`);
  },
};
