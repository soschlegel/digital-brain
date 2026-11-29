/**
 * Termin-Eingaben an den Server-Grenzen (zod) — dieselben Regeln wie
 * `checkEvent` in ./links.ts, dort auch Link und .ics (ohne zod, für den
 * Browser).
 */
import { z } from "zod";

import { parseIsoDate, parseTime } from "@/lib/dates/zone";

import { DEFAULT_DURATION_MINUTES, DURATION_MAX_MINUTES, EVENT_DESCRIPTION_MAX, EVENT_TITLE_MAX, type CalendarEvent } from "./links";

export * from "./links";

export const calendarEventSchema = z
  .object({
    title: z.string().trim().min(1, "Titel fehlt.").max(EVENT_TITLE_MAX),
    date: z.string().refine((s) => parseIsoDate(s) !== null, "Datum fehlt oder ist ungültig."),
    allDay: z.boolean(),
    /** „HH:MM“, nur ohne `allDay`. */
    startTime: z
      .string()
      .refine((s) => parseTime(s) !== null, "Uhrzeit als HH:MM.")
      .optional(),
    durationMinutes: z.number().int().min(5).max(DURATION_MAX_MINUTES).default(DEFAULT_DURATION_MINUTES),
    description: z.string().max(EVENT_DESCRIPTION_MAX).default(""),
  })
  .refine((e) => e.allDay || e.startTime !== undefined, { message: "Uhrzeit fehlt (oder ganztägig wählen).", path: ["startTime"] });

export type CalendarEventInput = z.input<typeof calendarEventSchema>;


// Gleiche Form wie der Typ in ./links.ts.
const _sameShape: (e: z.output<typeof calendarEventSchema>) => CalendarEvent = (e) => e;
void _sameShape;
