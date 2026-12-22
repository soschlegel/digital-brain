import { BACKFILL_JOB, backfillNoteReferences, markReferencesUpToDate, REFERENCE_PARSER_VERSION } from "@/lib/content/references";
import { runTaskBackfill, TASK_BACKFILL_JOB } from "@/lib/tasks/backfill";

import type { JobHandlerMap } from "../types";

/**
 * Inhalte: Bestand nachziehen — Verweise aus Notizen (eingestellt beim Start
 * des Workers, worker/index.ts → ensureReferenceBackfill) und der
 * Aufgaben-Index (eingeplant von lib/maintenance/periodic.ts). Beide
 * idempotent.
 */
export const contentHandlers: JobHandlerMap = {
  [BACKFILL_JOB]: async (payload, _job, ctx) => {
    const r = await backfillNoteReferences({ log: ctx.log });
    // Ein älterer Job (frühere Parserversion) darf die neuere Kennung nicht setzen.
    if (payload.parserVersion === REFERENCE_PARSER_VERSION) await markReferencesUpToDate();
    ctx.log(`Verweise nachgezogen: ${r.notes} Notizen, ${r.references} Verweise (Parser ${payload.parserVersion})`);
  },
  [TASK_BACKFILL_JOB]: async (_payload, _job, ctx) => {
    const r = await runTaskBackfill({ log: ctx.log });
    ctx.log(`${r.notes} Notizen abgeglichen, ${r.tasks} Aufgaben neu im Index, ${r.dueFixed} Fälligkeiten angepasst`);
  },
};
