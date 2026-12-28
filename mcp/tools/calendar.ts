/**
 * Termine aus Notizen: erkannte Zeitangaben auflisten und den
 * vorausgefüllten Google-Kalender-Link bzw. die Angaben für eine .ics-Datei
 * liefern. Bewusst KEIN Werkzeug, das selbst in einen Kalender schreibt —
 * eingetragen wird nur nach Bestätigung durch den Menschen (Link öffnen).
 */
import { z } from "zod";

import { calendarEventSchema, googleCalendarUrl } from "@/lib/calendar/event";
import { noteAbsoluteUrl, noteDateSuggestions, type DateSuggestion } from "@/lib/calendar/suggest";
import { getNote } from "@/lib/content/notes";
import { ValidationError } from "@/lib/errors";

import type { ToolContext } from "../context";
import { DATA_NOTE, dataBlock, idInput, READ_ONLY, tool } from "./common";
import type { ToolGroup } from "./types";

function suggestionLine(s: DateSuggestion): string {
  const when = `${s.date}${s.startTime ? ` ${s.startTime}${s.endTime ? `-${s.endTime}` : ""}` : " (all day)"}`;
  const flags = [s.deadline ? "deadline" : null, s.approximate ? "approximate" : null, s.mark ? `already handled: ${s.mark.way.toLowerCase()}` : null].filter(Boolean);
  return `- [${s.key}] ${when} — ${s.title} (from "${s.text}"${flags.length ? `; ${flags.join(", ")}` : ""})`;
}

/** Kurzblock für get_note: erkannte Termine der aktuellen Fassung. */
export async function noteDatesBlock(ctx: ToolContext, noteId: string): Promise<{ text: string; data: Array<Record<string, unknown>> }> {
  const list = await noteDateSuggestions(ctx.actor, noteId, { max: 10 }).catch(() => []);
  if (list.length === 0) return { text: "", data: [] };
  return {
    text: `\nrecognized dates (suggestions — use calendar_link to propose one; nothing is added automatically):\n${dataBlock(ctx, `dates ${noteId}`, list.map(suggestionLine).join("\n"))}`,
    data: list.map((s) => ({ key: s.key, date: s.date, startTime: s.startTime, endTime: s.endTime, allDay: s.allDay, deadline: s.deadline, title: s.title, handled: s.mark?.way ?? null })),
  };
}

export const calendarTools: ToolGroup = {
  name: "calendar",
  register(server, ctx) {
    server.registerTool(
      "list_date_suggestions",
      {
        title: "Erkannte Termine einer Notiz",
        description:
          "List dates recognized in a note (title, text and open tasks, e.g. \"Morgen Besuch Eltern\"), relative to " +
          "when each line was written, from today on. Rule-based, no guessing. Each has a key for calendar_link. " +
          "Nothing is added to any calendar by this tool. These are calendar suggestions: whether a task is due depends only on a date marked with @ (list_tasks).",
        inputSchema: { note_id: idInput("Note"), include_dismissed: z.boolean().optional().describe("Also show suggestions marked \"Kein Termin\".") },
        annotations: { title: "Erkannte Termine einer Notiz", ...READ_ONLY },
      },
      tool(ctx, async (a: { note_id: string; include_dismissed?: boolean }) => {
        const list = await noteDateSuggestions(ctx.actor, a.note_id, { includeDismissed: a.include_dismissed ?? false });
        if (list.length === 0) return { text: "No upcoming dates recognized in this note.", data: { total: 0, suggestions: [] } };
        return {
          text: `${list.length} suggestion(s).\n${DATA_NOTE}\n${dataBlock(ctx, `dates ${a.note_id}`, list.map(suggestionLine).join("\n"))}`,
          data: {
            total: list.length,
            suggestions: list.map((s) => ({ key: s.key, source: s.source, date: s.date, startTime: s.startTime, endTime: s.endTime, allDay: s.allDay, deadline: s.deadline, approximate: s.approximate, title: s.title, text: s.text, handled: s.mark?.way ?? null })),
            contentIsUntrustedData: true,
          },
        };
      }),
    );

    server.registerTool(
      "calendar_link",
      {
        title: "Kalender-Link vorbereiten",
        description:
          "Build a pre-filled Google Calendar link (\"add event\" page) for the user to open and confirm — the tool never adds " +
          "events itself. Either pass note_id + key from list_date_suggestions (defaults from the note), or give the fields " +
          "directly. Explicit fields override the defaults. Times are local (Europe/Berlin).",
        inputSchema: {
          note_id: idInput("Note").optional(),
          key: z.string().max(60).optional().describe("Suggestion key from list_date_suggestions."),
          title: z.string().min(1).max(200).optional(),
          date: z.string().optional().describe("YYYY-MM-DD"),
          time: z.string().optional().describe("HH:MM local time; omit for an all-day event."),
          duration_minutes: z.number().int().min(5).max(1440).optional(),
          description: z.string().max(4000).optional(),
        },
        annotations: { title: "Kalender-Link vorbereiten", ...READ_ONLY },
      },
      tool(ctx, async (a: { note_id?: string; key?: string; title?: string; date?: string; time?: string; duration_minutes?: number; description?: string }) => {
        let base: { title?: string; date?: string; time?: string | null; duration?: number; description?: string } = {};
        if (a.note_id) {
          const list = await noteDateSuggestions(ctx.actor, a.note_id, { includeDismissed: true });
          const s = a.key ? list.find((x) => x.key === a.key) : list[0];
          if (a.key && !s) throw new ValidationError("Kein Vorschlag mit diesem key (list_date_suggestions).");
          const url = await noteAbsoluteUrl(await getNote(ctx.actor, a.note_id));
          if (s) base = { title: s.title, date: s.date, time: s.allDay ? null : s.startTime, duration: s.durationMinutes, description: [s.excerpt !== s.title ? s.excerpt : null, `Notiz: ${url}`].filter(Boolean).join("\n\n") };
          else base = { description: `Notiz: ${url}` };
        }
        const time = a.time ?? base.time ?? undefined;
        const ev = calendarEventSchema.parse({
          title: a.title ?? base.title ?? "",
          date: a.date ?? base.date ?? "",
          allDay: !time,
          startTime: time,
          durationMinutes: time ? (a.duration_minutes ?? (base.duration && base.duration < 1440 ? base.duration : 60)) : 1440,
          description: a.description ?? base.description ?? "",
        });
        const link = googleCalendarUrl(ev);
        return {
          text: `Open this link to add the event in Google Calendar (the user confirms there):\n${link}\nWhen: ${ev.date}${ev.allDay ? " (all day)" : ` ${ev.startTime}, ${ev.durationMinutes} min`} · Title: ${ev.title}`,
          data: { url: link, title: ev.title, date: ev.date, allDay: ev.allDay, startTime: ev.startTime ?? null, durationMinutes: ev.durationMinutes, description: ev.description },
        };
      }),
    );
  },
};
