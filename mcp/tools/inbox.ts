/**
 * Eingang durchsehen über MCP (lib/inbox, docs/komponenten/schnelleingang.md
 * „Eingang durchsehen“): `list_inbox` (lesen) und `mark_inbox_reviewed`
 * (nur, wenn der Key irgendwo schreiben darf). Immer der Eingang der Person
 * des Keys; Rechte und Key-Scopes prüft der Dienst über lib/access. Titel und
 * Textanfänge sind Nutzerdaten (Daten-Markierung bzw. contentIsUntrustedData).
 * Dazu Bausteine für list_notes/list_links/list_files/list_diagrams (Merkmal `inbox`).
 */
import { z } from "zod";

import { bookmarkHref, diagramHref, fileHref, noteHref } from "@/lib/content/links";
import { INBOX_MARK_MAX, INBOX_TYPES, inboxStatesOf, inboxTotal, listInbox, markAllInboxReviewed, markInbox, type InboxStatus, type InboxType } from "@/lib/inbox/service";
import { ValidationError } from "@/lib/errors";

import { absoluteUrl, DATA_NOTE, dataBlock, formatSize, limitInput, offsetInput, READ_ONLY, tool, UPDATES, when } from "./common";
import { tagsData, tagsLine } from "./tags";
import type { ToolGroup } from "./types";

// ---------------------------------------------------------------------------
// Bausteine für list_notes, list_links, list_files, list_diagrams
// ---------------------------------------------------------------------------

export const inboxFilterInput = z
  .enum(["new", "reviewed"])
  .optional()
  .describe(
    "Only items lying in an inbox (a place someone uses as quick-capture inbox) with this status: new = not reviewed yet, " +
      "reviewed = marked as reviewed. For your own inbox prefer list_inbox.",
  );

/** Status je Id für Listen-Zeilen (nur Einträge in einem Eingang; sonst fehlt das Merkmal). */
export async function inboxStates(type: InboxType, ids: readonly string[]): Promise<Map<string, InboxStatus>> {
  return inboxStatesOf(type, ids);
}

export function inboxWord(s: InboxStatus | undefined): string {
  return s ? `, inbox: ${s}` : "";
}

const TYPE_WORD: Record<InboxType, string> = { note: "note", link: "link", file: "file", diagram: "diagram" };
const GET_TOOL: Record<InboxType, string> = { note: "get_note", link: "get_link", file: "get_file", diagram: "get_diagram" };

const NO_INBOX =
  "You have no inbox set. An inbox is a fixed place (project or topic, e.g. a topic \"Braindump\") where quick notes " +
  "(typed or dictated) and shared links land without asking. Set it in the web app under Einstellungen → Schnelleingang. [NO_INBOX]";
const INBOX_HIDDEN =
  "Your inbox is not visible with this API key (the key's scopes do not include it, or the place no longer exists). " +
  "Use a key that covers the inbox place, or check Einstellungen → Schnelleingang in the web app. [NOT_FOUND]";

export const inboxTools: ToolGroup = {
  name: "inbox",
  register(server, ctx) {
    server.registerTool(
      "list_inbox",
      {
        title: "Eingang durchsehen",
        description:
          "List the items (notes, links, files, diagrams) in YOUR inbox — the place you set as quick-capture inbox (Einstellungen → " +
          "Schnelleingang). `status` new (default) lists only items nobody has reviewed yet, so you don't have to read " +
          "everything each time; reviewed or all on request. Oldest first. Returns per item type, id, title, place, " +
          "createdAt, tags and a short excerpt (stored data). Attachments of notes and older voice recordings (folder " +
          "Sprachnotizen) that already have their note are left out. Load full items with get_note/get_link/get_file/get_diagram.",
        inputSchema: {
          status: z.enum(["new", "reviewed", "all"]).optional().describe("new (default): not reviewed yet; reviewed; all."),
          types: z.array(z.enum(INBOX_TYPES)).min(1).max(INBOX_TYPES.length).optional().describe("Only these kinds. Default: all."),
          limit: limitInput(30, 100),
          offset: offsetInput,
        },
        annotations: { title: "Eingang durchsehen", ...READ_ONLY },
      },
      tool(ctx, async (a: { status?: "new" | "reviewed" | "all"; types?: InboxType[]; limit?: number; offset?: number }) => {
        const r = await listInbox(ctx.actor, { status: a.status, types: a.types, limit: a.limit, offset: a.offset });
        if (r.inbox.state === "none") return { text: NO_INBOX, data: { inbox: null, total: 0, items: [] } };
        if (r.inbox.state !== "ok") return { text: INBOX_HIDDEN, data: { inbox: null, total: 0, items: [] } };
        const status = a.status ?? "new";
        const inbox = { place: r.inbox.label, projectId: r.inbox.place.projectId, topicId: r.inbox.place.topicId, archived: r.inbox.archived };
        const head =
          `Inbox "${r.inbox.label}"${r.inbox.archived ? " (archived: read-only)" : ""}: ${r.total} ${status === "all" ? "item(s)" : `${status} item(s)`} ` +
          `(${r.totals.note} notes, ${r.totals.link} links, ${r.totals.file} files, ${r.totals.diagram} diagrams).`;
        if (r.total === 0) {
          return { text: status === "new" ? `${head} Nothing new — everything has been reviewed or sorted away.` : head, data: { inbox, total: 0, items: [] } };
        }
        const base = { projectSlug: r.inbox.projectSlug, topicSlug: r.inbox.topicSlug };
        const href = (t: InboxType, id: string) => (t === "note" ? noteHref(base, id) : t === "link" ? bookmarkHref(base, id) : t === "file" ? fileHref(base, id) : diagramHref(base, id));
        const lines: string[] = [];
        const items = r.items.map((i) => {
          const url = absoluteUrl(ctx, href(i.type, i.id));
          const t = tagsLine(i.tags);
          const extra = i.type === "file" ? ` — ${i.mimeType}, ${formatSize(i.size ?? 0)}${i.folder ? `, folder ${JSON.stringify(i.folder)}` : ""}` : i.type === "link" ? ` — ${i.url}` : i.type === "diagram" ? ` — ${i.kind}` : "";
          lines.push(
            `- ${TYPE_WORD[i.type]} ${JSON.stringify(i.title)} (id ${i.id}, ${i.status}, created ${when(i.createdAt)})${extra}${t ? ` — ${t}` : ""} — load: ${GET_TOOL[i.type]} — ${url}`,
          );
          if (i.excerpt) lines.push(`  excerpt: ${JSON.stringify(i.excerpt)}`);
          return {
            type: i.type,
            id: i.id,
            title: i.title,
            status: i.status,
            place: r.inbox.state === "ok" ? r.inbox.label : "",
            createdAt: i.createdAt.toISOString(),
            reviewedAt: i.reviewedAt?.toISOString() ?? null,
            tags: tagsData(i.tags),
            excerpt: i.excerpt,
            ...(i.url ? { linkUrl: i.url } : {}),
            ...(i.type === "file" ? { folder: i.folder, mimeType: i.mimeType, size: i.size } : {}),
            ...(i.type === "diagram" ? { kind: i.kind } : {}),
            url,
          };
        });
        const shown = r.offset + items.length;
        const more = shown < r.total ? `\n[Entries ${r.offset + 1}–${shown} of ${r.total}. Call again with offset=${shown} for more.]` : "";
        return {
          text: `${head} ${DATA_NOTE}\n${dataBlock(ctx, "inbox items", lines.join("\n"))}${more}`,
          data: { inbox, total: r.total, totals: r.totals, offset: r.offset, hasMore: shown < r.total, items, contentIsUntrustedData: true },
        };
      }),
    );

    if (!ctx.allowWrite) return;

    server.registerTool(
      "mark_inbox_reviewed",
      {
        title: "Im Eingang als gesichtet markieren",
        description:
          `Mark items in an inbox as reviewed (reviewed: true, default) or as new again (reviewed: false) — at most ${INBOX_MARK_MAX} ` +
          "per call, each {type, id} from list_inbox. Reviewed items stay where they are; they just no longer show up as new. " +
          "Items moved out of the inbox (move_items) count as sorted away and need no mark. Or `all_before` (ISO time, e.g. now): " +
          "mark everything new in YOUR inbox created before that time as reviewed. Needs write access at the place; nothing " +
          "changes in archived projects. No new version. Only on the user's request.",
        inputSchema: {
          items: z
            .array(z.object({ type: z.enum(INBOX_TYPES), id: z.string().min(1).max(100) }))
            .min(1)
            .max(INBOX_MARK_MAX)
            .optional()
            .describe("Items to mark (type and id from list_inbox)."),
          reviewed: z.boolean().optional().describe("true (default): reviewed; false: new again. Not with all_before."),
          all_before: z.string().datetime({ offset: true }).optional().describe("Instead of items: mark all new items of your inbox created before this ISO time."),
        },
        annotations: { title: "Im Eingang als gesichtet markieren", ...UPDATES },
      },
      tool(
        ctx,
        async (a: { items?: Array<{ type: InboxType; id: string }>; reviewed?: boolean; all_before?: string }) => {
          if ((a.items === undefined) === (a.all_before === undefined)) throw new ValidationError("Give exactly one of `items` or `all_before`.");
          if (a.all_before !== undefined) {
            if (a.reviewed === false) throw new ValidationError("`all_before` only marks as reviewed.");
            const r = await markAllInboxReviewed(ctx.actor, new Date(a.all_before));
            const n = inboxTotal(r.counts);
            return {
              text: `Marked ${n} item(s) in inbox "${r.label}" as reviewed (${r.counts.note} notes, ${r.counts.link} links, ${r.counts.file} files, ${r.counts.diagram} diagrams).`,
              data: { marked: n, counts: r.counts },
            };
          }
          const reviewed = a.reviewed ?? true;
          const r = await markInbox(ctx.actor, { items: a.items ?? [], reviewed });
          const word = reviewed ? "reviewed" : "new";
          const lines = [`Marked as ${word}: ${r.changed.length}; already ${word}: ${r.unchanged.length}; not possible: ${r.rejected.length}.`];
          for (const x of r.rejected) lines.push(`- ${x.type} ${x.id}: [${x.code}]`);
          return {
            text: lines.join("\n"),
            data: { changed: r.changed, unchanged: r.unchanged, rejected: r.rejected.map(({ type, id, code }) => ({ type, id, code })) },
          };
        },
        { write: true },
      ),
    );
  },
};
