/**
 * Stichworte über MCP (lib/tags, docs/komponenten/stichworte.md):
 * `list_tags` (sichtbare Stichworte mit Anzahl) und `list_tagged` (alles mit
 * bestimmten Stichworten über alle lesbaren Orte), dazu Bausteine für die
 * Werkzeuge der Notizen, Links und Dateien. Stichwortnamen sind Nutzerdaten:
 * im Textteil als JSON-Strings bzw. in einer Daten-Markierung, nie als
 * Anweisung. Sichtbar ist nur, was der Key lesen darf (Filter im Dienst).
 */
import { z } from "zod";

import { TAG_NAME_MAX, TAGS_PER_SOURCE_MAX, tagHref } from "@/lib/tags/normalize";
import type { Actor } from "@/lib/access";
import { editSourceTags, listTaggedSources, listVisibleTags, type SourceTagView, type TagChange, type TagSourceType } from "@/lib/tags/service";

import { ValidationError } from "@/lib/errors";

import { absoluteUrl, DATA_NOTE, dataBlock, limitInput, offsetInput, READ_ONLY, tool, UPDATES, when } from "./common";
import type { ToolGroup } from "./types";

// ---------------------------------------------------------------------------
// Bausteine für andere Werkzeuge
// ---------------------------------------------------------------------------

const tagName = z.string().trim().min(1).max(TAG_NAME_MAX + 10);

/** Filter in list_* und search: alle genannten Stichworte (UND). */
export const tagsFilterInput = z
  .array(tagName)
  .min(1)
  .max(10)
  .optional()
  .describe("Only items that carry ALL of these tags (keywords; case-insensitive), e.g. [\"Beikost\"]. See list_tags.");

/** Stichworte beim Anlegen bzw. Ersetzen. */
export const tagsSetInput = (what: string) =>
  z
    .array(tagName)
    .max(TAGS_PER_SOURCE_MAX)
    .optional()
    .describe(
      `Tags (keywords) of the ${what}: at most ${TAGS_PER_SOURCE_MAX}, each 1–${TAG_NAME_MAX} characters without commas, semicolons or "#". ` +
        "Compared case-insensitively. Prefer tags that already exist (list_tags).",
    );

/** Eingaben der Änderungswerkzeuge (update_note, update_link, …). */
export const tagEditInputs = (what: string) => ({
  tags: z
    .array(tagName)
    .max(TAGS_PER_SOURCE_MAX)
    .optional()
    .describe(`Replace ALL tags of the ${what} with exactly this list ([] removes all). Not together with add_tags/remove_tags.`),
  add_tags: z.array(tagName).min(1).max(TAGS_PER_SOURCE_MAX).optional().describe(`Add these tags to the ${what} (keeps the others).`),
  remove_tags: z.array(tagName).min(1).max(50).optional().describe(`Remove these tags from the ${what}.`),
});
export type TagEditArgs = { tags?: string[]; add_tags?: string[]; remove_tags?: string[] };

export function wantsTagEdit(a: TagEditArgs): boolean {
  return a.tags !== undefined || a.add_tags !== undefined || a.remove_tags !== undefined;
}

/** Stichwort-Änderung ausführen (Rechte und Regeln im Dienst); null, wenn keine gewünscht ist. */
export async function applyTagEdit(actor: Actor, type: TagSourceType, id: string, a: TagEditArgs): Promise<TagChange | null> {
  if (!wantsTagEdit(a)) return null;
  return editSourceTags(actor, type, id, { set: a.tags, add: a.add_tags, remove: a.remove_tags });
}

/** Eine Zeile „tags: "a", "b"“ — Namen als JSON-Strings (Nutzerdaten, sauber begrenzt). */
export function tagsLine(tags: readonly { name: string }[]): string | null {
  return tags.length ? `tags: ${tags.map((t) => JSON.stringify(t.name)).join(", ")}` : null;
}

export function tagsData(tags: readonly SourceTagView[]): Array<{ name: string; fromText: boolean }> {
  return tags.map((t) => ({ name: t.name, fromText: t.fromText }));
}

// ---------------------------------------------------------------------------
// Werkzeuge
// ---------------------------------------------------------------------------

const TYPE_NAMES = { note: "NOTE", link: "BOOKMARK", file: "FILE" } as const satisfies Record<string, TagSourceType>;
const TYPE_LABEL: Record<TagSourceType, string> = { NOTE: "Note", BOOKMARK: "Link", FILE: "File" };
const ID_PARAM: Record<TagSourceType, string> = { NOTE: "note_id", BOOKMARK: "link_id", FILE: "file_id" };
const FOLLOW_UP: Record<TagSourceType, string> = { NOTE: "get_note", BOOKMARK: "get_link", FILE: "get_file" };

export const tagTools: ToolGroup = {
  name: "tags",
  register(server, ctx) {
    server.registerTool(
      "list_tags",
      {
        title: "Stichworte auflisten",
        description:
          "List the tags (keywords) on notes, links and files that this key may read, with the number of readable items " +
          "per tag, most used first. Tags are shared across all projects (\"Beikost\" is the same tag everywhere). Use " +
          "list_tagged to get everything with a tag, or the `tags` filter of search, list_notes, list_links and list_files.",
        inputSchema: {
          query: z.string().trim().max(100).optional().describe("Only tags containing this text (case-insensitive)."),
          project: z.string().min(1).max(200).optional().describe("Only tags used in this project (id or slug)."),
          limit: limitInput(100, 1000),
        },
        annotations: { title: "Stichworte auflisten", ...READ_ONLY },
      },
      tool(ctx, async (a: { query?: string; project?: string; limit?: number }) => {
        const projectId = a.project ? (await ctx.places()).project(a.project).id : undefined;
        const tags = await listVisibleTags(ctx.actor, { query: a.query || undefined, projectId, limit: a.limit ?? 100 });
        if (tags.length === 0) return { text: a.query ? `No tags containing "${a.query}".` : "No tags yet.", data: { tags: [] } };
        const body = tags.map((t) => `- ${JSON.stringify(t.name)} (${t.count})`).join("\n");
        return {
          text: `${tags.length} tag(s), most used first. ${DATA_NOTE}\n${dataBlock(ctx, "tag names", body)}`,
          data: { tags: tags.map((t) => ({ name: t.name, key: t.key, count: t.count, url: absoluteUrl(ctx, tagHref(t.key)) })), contentIsUntrustedData: true },
        };
      }),
    );

    server.registerTool(
      "list_tagged",
      {
        title: "Alles zu einem Stichwort",
        description:
          "List all notes, links and files that carry ALL given tags, across every project and topic this key may read, " +
          "newest change first. Returns titles, places, ids and links — load the content with get_note / get_link / get_file. " +
          "To search by content within tagged items, use search with `tags`.",
        inputSchema: {
          tags: z.array(tagName).min(1).max(10).describe("Tag names (case-insensitive), e.g. [\"Beikost\"]."),
          types: z.array(z.enum(["note", "link", "file"])).optional().describe("Only these kinds. Default: all three."),
          limit: limitInput(50, 200),
          offset: offsetInput,
        },
        annotations: { title: "Alles zu einem Stichwort", ...READ_ONLY },
      },
      tool(ctx, async (a: { tags: string[]; types?: Array<keyof typeof TYPE_NAMES>; limit?: number; offset?: number }) => {
        const offset = Math.max(0, a.offset ?? 0);
        const limit = a.limit ?? 50;
        const { items, total } = await listTaggedSources(ctx.actor, {
          tags: a.tags,
          types: a.types?.length ? a.types.map((t) => TYPE_NAMES[t]) : undefined,
          limit,
          offset,
        });
        const places = await ctx.places();
        if (total === 0) return { text: `Nothing readable carries ${a.tags.map((t) => JSON.stringify(t)).join(" + ")}. See list_tags.`, data: { total: 0, items: [] } };
        const lines = [`${total} item(s) with ${a.tags.map((t) => JSON.stringify(t)).join(" + ")}, newest first. ${DATA_NOTE}`];
        const data = items.map((i) => {
          const url = absoluteUrl(ctx, i.href);
          lines.push(
            `- ${TYPE_LABEL[i.type]} ${JSON.stringify(i.title)} (${ID_PARAM[i.type]} ${i.id}, ${when(i.updatedAt)}) — ${places.label(i.projectId, i.topicId)}` +
              `${i.archived ? " (archived)" : ""} — ${tagsLine(i.tags) ?? ""} — load: ${FOLLOW_UP[i.type]} — ${url}`,
          );
          return {
            type: i.type === "BOOKMARK" ? "link" : i.type.toLowerCase(),
            id: i.id,
            title: i.title,
            projectId: i.projectId,
            topicId: i.topicId,
            place: places.label(i.projectId, i.topicId),
            archived: i.archived,
            updatedAt: i.updatedAt.toISOString(),
            tags: tagsData(i.tags),
            url,
          };
        });
        const hasMore = offset + items.length < total;
        if (hasMore) lines.push(`[Entries ${offset + 1}–${offset + items.length} of ${total}. Call again with offset=${offset + items.length} for more.]`);
        return { text: lines.join("\n"), data: { total, offset, hasMore, items: data, contentIsUntrustedData: true } };
      }),
    );

    if (!ctx.allowWrite) return;

    server.registerTool(
      "update_tags",
      {
        title: "Stichworte ändern",
        description:
          "Change the tags of a note, link or file (needs write access there) — the way to tag files; notes and links " +
          "also accept tags in update_note / update_link. `tags` replaces the whole list ([] removes all), or use " +
          "`add_tags` / `remove_tags`. Tags are no new version of the item and need no base_version. A removed tag that " +
          "is still written as #word in a note's text (or a link's description) comes back with the next text change. " +
          "Only on the user's request.",
        inputSchema: {
          type: z.enum(["note", "link", "file"]).describe("Kind of item."),
          id: z.string().min(1).max(100).describe("Id of the note, link or file."),
          ...tagEditInputs("item"),
        },
        annotations: { title: "Stichworte ändern", ...UPDATES },
      },
      tool(
        ctx,
        async (a: { type: keyof typeof TYPE_NAMES; id: string } & TagEditArgs) => {
          if (!wantsTagEdit(a)) throw new ValidationError("Nichts zu ändern: tags, add_tags oder remove_tags angeben.");
          const r = (await applyTagEdit(ctx.actor, TYPE_NAMES[a.type], a.id, a))!;
          const t = tagsLine(r.tags) ?? "tags: (none)";
          return {
            text: `${r.changed ? "Tags changed" : "No change"} for ${a.type} ${a.id}.\n${t}`,
            data: { type: a.type, id: a.id, changed: r.changed, tags: tagsData(r.tags), contentIsUntrustedData: true },
          };
        },
        { write: true },
      ),
    );
  },
};
