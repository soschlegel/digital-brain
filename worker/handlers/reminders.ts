import { REMINDERS_JOB, runReminders } from "@/lib/reminders/run";

import type { JobHandlerMap } from "../types";

/**
 * Erinnerungen an Aufgaben als Web-Push (docs/komponenten/erinnerungen.md).
 * Eingeplant alle 5 Minuten von lib/maintenance/periodic.ts; der einzige
 * Job, der Push-Dienste der Browser anspricht.
 */
export const reminderHandlers: JobHandlerMap = {
  [REMINDERS_JOB]: async (_payload, _job, ctx) => {
    const r = await runReminders({ log: ctx.log });
    if (r.notified || r.failed || r.resurfaced)
      ctx.log(`${r.users} Personen mit Push: ${r.notified} benachrichtigt, ${r.resurfaced} mit Wiedervorlage, ${r.quiet} in Ruhezeit, ${r.failed} fehlgeschlagen`);
  },
};
