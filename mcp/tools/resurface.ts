/**
 * Wiedervorlage „Später wieder zeigen“ über MCP (lib/resurface,
 * docs/komponenten/wiedervorlage.md): `list_resurfacing` (lesen) und
 * `set_resurface` (nur, wenn der Key irgendwo schreiben darf — ein reiner
 * Lese-Key ändert nichts). Immer nur die eigenen Wiedervorlagen der Person
 * des Keys; Leserecht an der Quelle genügt und wird im Dienst über
 * lib/access geprüft (Key-Scopes inklusive). Titel sind Nutzerdaten.
 */
import { z } from "zod";

import type { Actor } from "@/lib/access";
import { ValidationError } from "@/lib/errors";
import { clearResurface, getMyResurface, listResurfacing, setResurface, type ResurfaceSourceType, type ResurfaceView } from "@/lib/resurface/service";
import { RESURFACE_INPUT_MAX } from "@/lib/resurface/when";

import { absoluteUrl, DATA_NOTE, dataBlock, idInput, limitInput, offsetInput, READ_ONLY, tool, UPDATES } from "./common";
import type { ToolGroup } from "./types";

const TYPES = { note: "NOTE", link: "BOOKMARK", file: "FILE" } as const satisfies Record<string, ResurfaceSourceType>;
const TYPE_NAME = { NOTE: "note", BOOKMARK: "link", FILE: "file" } as const satisfies Record<ResurfaceSourceType, keyof typeof TYPES>;

/** Zeile für get_note/get_link/get_file (null = keine eigene Wiedervorlage). */
export function resurfaceLine(v: ResurfaceView | null): string | null {
  if (!v) return null;
  return `resurface (yours only): ${v.due ? `due since ${v.iso} — shown under "Wieder da" on your overview` : `from ${v.iso}`}${v.notify ? " · with notification" : ""}`;
}

export function resurfaceData(v: ResurfaceView | null): { date: string; due: boolean; notify: boolean } | null {
  return v ? { date: v.iso, due: v.due, notify: v.notify } : null;
}

/** Für get_note/get_link/get_file: die eigene Wiedervorlage; Fehler (z. B. keine) blenden sie nur aus. */
export async function myResurface(actor: Actor, type: ResurfaceSourceType, id: string): Promise<ResurfaceView | null> {
  return getMyResurface(actor, type, id).catch(() => null);
}

export const resurfaceTools: ToolGroup = {
  name: "resurface",
  register(server, ctx) {
    server.registerTool(
      "list_resurfacing",
      {
        title: "Wiedervorlagen auflisten",
        description:
          "List YOUR resurface reminders (\"show me this again later\") on notes, links and files: personal dates from which an item " +
          "appears again on your overview under \"Wieder da\". They are no tasks and never overdue. `due` (default) lists the " +
          "ones whose date has come, newest first; `all` also the upcoming ones, next first. Only items this key may read.",
        inputSchema: {
          which: z.enum(["due", "all"]).optional().describe("due (default): date reached; all: also upcoming."),
          limit: limitInput(50, 200),
          offset: offsetInput,
        },
        annotations: { title: "Wiedervorlagen auflisten", ...READ_ONLY },
      },
      tool(ctx, async (a: { which?: "due" | "all"; limit?: number; offset?: number }) => {
        const due = (a.which ?? "due") === "due";
        const offset = Math.max(0, a.offset ?? 0);
        const { items, total } = await listResurfacing(ctx.actor, { due, limit: a.limit ?? 50, offset });
        if (total === 0) return { text: due ? "Nothing has resurfaced for you right now." : "You have no resurface reminders.", data: { total: 0, items: [] } };
        const places = await ctx.places();
        const lines = [`${total} resurface reminder(s)${due ? " due" : ""}. ${DATA_NOTE}`];
        const data = items.map((i) => {
          const type = TYPE_NAME[i.type];
          const url = absoluteUrl(ctx, i.href);
          lines.push(
            `- ${type} ${JSON.stringify(i.title)} (${type}_id ${i.id}) — ${places.label(i.projectId, i.topicId)}${i.archived ? " (archived)" : ""} — ` +
              `${i.due ? `due since ${i.iso}` : `from ${i.iso}`}${i.notify ? " · with notification" : ""} — load: get_${type} — ${url}`,
          );
          return { type, id: i.id, title: i.title, date: i.iso, due: i.due, notify: i.notify, projectId: i.projectId, topicId: i.topicId, url };
        });
        const more = offset + items.length < total ? `\nMore: offset ${offset + items.length}.` : "";
        return {
          text: `${lines[0]}\n${dataBlock(ctx, "resurface reminders", lines.slice(1).join("\n"))}${more}`,
          data: { total, offset, items: data, contentIsUntrustedData: true },
        };
      }),
    );

    if (!ctx.allowWrite) return;

    server.registerTool(
      "set_resurface",
      {
        title: "Später wieder zeigen",
        description:
          "Set, change or clear YOUR resurface reminder on a note, link or file (\"show me this again later\"): from that day the " +
          "item appears on your overview under \"Wieder da\" until you dismiss it — no task, no calendar entry, never overdue. " +
          "Personal: other members don't see it. Read access to the item is enough (also in archived projects). Give `date` " +
          "(YYYY-MM-DD) or `expression` in German as the user said it (\"in 3 Monaten\", \"ab Februar\" = 1st of the next " +
          "February, \"15.3.\", \"nächsten Sommer\"), or `clear: true`. Only on the user's request.",
        inputSchema: {
          type: z.enum(["note", "link", "file"]).describe("Kind of item."),
          id: idInput("Note, link or file"),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Day it should resurface (YYYY-MM-DD, Europe/Berlin). Today or later."),
          expression: z.string().trim().min(1).max(RESURFACE_INPUT_MAX).optional().describe("German date expression instead of `date`."),
          notify: z.boolean().optional().describe("Also send a push notification on that day (if the user enabled push). Default: unchanged (new: off)."),
          clear: z.boolean().optional().describe("Remove your resurface reminder from this item."),
        },
        annotations: { title: "Später wieder zeigen", ...UPDATES },
      },
      tool(
        ctx,
        async (a: { type: keyof typeof TYPES; id: string; date?: string; expression?: string; notify?: boolean; clear?: boolean }) => {
          const type = TYPES[a.type];
          const given = [a.date !== undefined, a.expression !== undefined, a.clear === true].filter(Boolean).length;
          if (given !== 1) throw new ValidationError("Give exactly one of `date`, `expression` or `clear: true`.");
          if (a.clear) {
            const had = await clearResurface(ctx.actor, type, a.id);
            return { text: had ? `Resurface reminder removed from ${a.type} ${a.id}.` : `There was no resurface reminder on ${a.type} ${a.id}.`, data: { id: a.id, resurface: null } };
          }
          const v = await setResurface(ctx.actor, { type, id: a.id, when: a.date !== undefined ? { date: a.date } : { text: a.expression ?? "" }, notify: a.notify });
          return {
            text: `${a.type} ${a.id} will resurface for you ${v.due ? "today (shown under \"Wieder da\" now)" : `on ${v.iso}`}${v.notify ? ", with a notification" : ""}.`,
            data: { id: a.id, resurface: resurfaceData(v) },
          };
        },
        { write: true },
      ),
    );
  },
};
