import { runTaskBackfill, TASK_BACKFILL_JOB } from "@/lib/tasks/backfill";

import type { JobHandlerMap } from "../types";

/** Inhalte: Aufgaben-Index des Bestands nachziehen (eingeplant von lib/maintenance/periodic.ts). */
export const contentHandlers: JobHandlerMap = {
  [TASK_BACKFILL_JOB]: async (_payload, _job, ctx) => {
    const r = await runTaskBackfill({ log: ctx.log });
    ctx.log(`${r.notes} Notizen abgeglichen, ${r.tasks} Aufgaben neu im Index`);
  },
};
