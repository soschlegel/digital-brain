import { BACKFILL_JOB, backfillNoteReferences, markReferencesUpToDate, REFERENCE_PARSER_VERSION } from "@/lib/content/references";

import type { JobHandlerMap } from "../types";

/**
 * Inhalte: Verweise aus Notizen für den vorhandenen Bestand nachziehen
 * (eingestellt beim Start des Workers, worker/index.ts → ensureReferenceBackfill).
 * Idempotent; erst nach vollständigem Lauf gilt der Bestand als aktuell.
 */
export const contentHandlers: JobHandlerMap = {
  [BACKFILL_JOB]: async (payload, _job, ctx) => {
    const r = await backfillNoteReferences({ log: ctx.log });
    // Ein älterer Job (frühere Parserversion) darf die neuere Kennung nicht setzen.
    if (payload.parserVersion === REFERENCE_PARSER_VERSION) await markReferencesUpToDate();
    ctx.log(`Verweise nachgezogen: ${r.notes} Notizen, ${r.references} Verweise (Parser ${payload.parserVersion})`);
  },
};