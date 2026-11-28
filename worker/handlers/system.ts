import type { JobHandlerMap } from "../types";

/** Betriebs-Jobs (Aufräumen u. Ä.). */
export const systemHandlers: JobHandlerMap = {
  "system.noop": async (_payload, _job, ctx) => {
    ctx.log("noop");
  },
};
