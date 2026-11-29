/**
 * Gesammelte Links („Links“, Modell Bookmark): auflisten (mit Textfilter),
 * lesen, anlegen, ändern (mit `base_version`). Kein Löschen — wie bei den
 * anderen Inhalten. Rechte, Adressprüfung und Audit liegen in
 * lib/bookmarks/service.ts. Die App ruft die Zieladressen nie ab.
 */
import { z } from "zod";

import { BOOKMARK_DESCRIPTION_MAX, BOOKMARK_TITLE_MAX, createBookmark, DuplicateBookmarkError, getBookmark, listBookmarks, updateBookmark } from "@/lib/bookmarks/service";
import { BOOKMARK_URL_MAX, bookmarkHost } from "@/lib/bookmarks/url";
import { bookmarkHref } from "@/lib/content/links";
import { ValidationError } from "@/lib/errors";
import { getIndexStatus, INDEX_STATE_LABEL } from "@/lib/rag/indexing";

import type { ToolContext } from "../context";
import {
  absoluteUrl,
  accessWord,
  baseVersionInput,
  CREATES,
  DATA_NOTE,
  dataBlock,
  idInput,
  limitInput,
  offsetInput,
  page,
  pageFooter,
  projectInput,
  READ_ONLY,
  tool,
  topicInput,
  UPDATES,
  when,
  who,
} from "./common";
import { usedIn } from "./references";
import { listPlaces, targetPlace, type ToolGroup } from "./types";

async function entryUrl(ctx: ToolContext, b: { id: string; projectId: string; topicId: string | null }): Promise<string> {
  const slugs = (await ctx.places()).slugs(b.projectId, b.topicId);
  return slugs ? absoluteUrl(ctx, bookmarkHref(slugs, b.id)) : "";
}

/** Gespeicherte Felder eines Links als Daten (Titel, Adresse, Beschreibung stammen von Nutzern). */
function linkData(b: { title: string; url: string; description: string }): string {
  return [`title: ${b.title}`, `url: ${b.url}`, `description: ${b.description || "—"}`].join("\n");
}

export const linkTools: ToolGroup = {
  name: "links",
  register(server, ctx) {
    server.registerTool(
      "list_links",
      {
        title: "Links auflisten",
        description:
          "List saved web links (bookmarks) of a project (directly at the project and in all visible topics) or of one " +
          "topic, newest change first. Optional `query` filters by title, description and address. Returns ids, titles, " +
          "addresses and links to the entry in the app. The app never fetches the target pages — only what users wrote is stored.",
        inputSchema: {
          project: projectInput,
          topic: topicInput.optional(),
          query: z.string().trim().max(200).optional().describe("Only links whose title, description or address contains this text."),
          limit: limitInput(50, 200),
          offset: offsetInput,
        },
        annotations: { title: "Links auflisten", ...READ_ONLY },
      },
      tool(ctx, async (a: { project: string; topic?: string; query?: string; limit?: number; offset?: number }) => {
        const { places } = await listPlaces(ctx, a.project, a.topic);
        const all = [];
        for (const pl of places) {
          for (const b of await listBookmarks(ctx.actor, { projectId: pl.projectId, topicId: pl.topicId }, { query: a.query ?? "" })) all.push({ ...b, place: pl.label });
        }
        all.sort((x, y) => y.updatedAt.getTime() - x.updatedAt.getTime());
        const p = page(all, a.offset ?? 0, a.limit ?? 50);
        if (p.total === 0) return { text: a.query ? `No links matching "${a.query}" here.` : "No links here.", data: { total: 0, links: [] } };
        const rows = await Promise.all(p.items.map(async (b) => ({ ...b, entry: await entryUrl(ctx, b) })));
        const lines = [`${p.total} link(s). ${DATA_NOTE}`];
        for (const b of rows) {
          lines.push(`- id ${b.id} (v${b.version}, ${when(b.updatedAt)}) — ${b.place} — host ${bookmarkHost(b.url)} — entry: ${b.entry}`);
          lines.push(dataBlock(ctx, `link ${b.id}`, linkData(b)));
        }
        return {
          text: lines.join("\n") + pageFooter(p),
          data: {
            total: p.total,
            offset: p.offset,
            hasMore: p.hasMore,
            links: rows.map((b) => ({
              id: b.id,
              title: b.title,
              url: b.url,
              host: bookmarkHost(b.url),
              version: b.version,
              updatedAt: b.updatedAt.toISOString(),
              place: b.place,
              projectId: b.projectId,
              topicId: b.topicId,
              entryUrl: b.entry,
            })),
          },
        };
      }),
    );

    server.registerTool(
      "get_link",
      {
        title: "Link lesen",
        description:
          "Read a saved link: title, address, host, description, place, version, authors and index status. Pass its " +
          "version as base_version to update_link. The target page itself is not stored or fetched.",
        inputSchema: { link_id: idInput("Link") },
        annotations: { title: "Link lesen", ...READ_ONLY },
      },
      tool(ctx, async (a: { link_id: string }) => {
        const b = await getBookmark(ctx.actor, a.link_id);
        const places = await ctx.places();
        const entry = await entryUrl(ctx, b);
        const status = await getIndexStatus(ctx.actor, "BOOKMARK", b.id).catch(() => null);
        const used = await usedIn(ctx, { type: "BOOKMARK", id: b.id });
        const head = [
          `Link (id ${b.id})`,
          `place: ${places.label(b.projectId, b.topicId)} · access: ${accessWord(b.role)}`,
          `version: ${b.version} (current — use as base_version) · updated ${when(b.updatedAt)} by ${who(b.updatedBy)} · created by ${who(b.createdBy)}`,
          `host: ${bookmarkHost(b.url)}`,
          status ? `search index: ${INDEX_STATE_LABEL[status.state]}` : null,
          `entry in the app: ${entry}`,
          used.line,
          DATA_NOTE,
        ].filter(Boolean);
        return {
          text: `${head.join("\n")}\n${dataBlock(ctx, `link ${b.id}`, linkData(b))}`,
          data: {
            id: b.id,
            title: b.title,
            url: b.url,
            host: bookmarkHost(b.url),
            description: b.description,
            version: b.version,
            projectId: b.projectId,
            topicId: b.topicId,
            place: places.label(b.projectId, b.topicId),
            access: accessWord(b.role),
            entryUrl: entry,
            updatedAt: b.updatedAt.toISOString(),
            usedIn: used.data,
          },
        };
      }),
    );

    if (!ctx.allowWrite) return;

    server.registerTool(
      "create_link",
      {
        title: "Link speichern",
        description:
          "Save a web link (http/https only, no credentials in the address) directly at a project or in a topic (needs " +
          "write access there). Title is optional — without one it is derived from host and path. If the same address " +
          "is already saved at that place, nothing is created and the existing link is returned; pass allow_duplicate=true " +
          "to save it anyway. The app does not fetch the page.",
        inputSchema: {
          project: projectInput,
          topic: topicInput.optional().describe("Topic id or slug. Omit to attach the link directly to the project."),
          url: z.string().trim().min(1).max(BOOKMARK_URL_MAX).describe("Address (http:// or https://)."),
          title: z.string().trim().max(BOOKMARK_TITLE_MAX).optional(),
          description: z.string().max(BOOKMARK_DESCRIPTION_MAX).optional().describe("Plain text (no Markdown)."),
          allow_duplicate: z.boolean().optional().describe("Save even if the address already exists at this place. Default false."),
        },
        annotations: { title: "Link speichern", ...CREATES },
      },
      tool(
        ctx,
        async (a: { project: string; topic?: string; url: string; title?: string; description?: string; allow_duplicate?: boolean }) => {
          const target = await targetPlace(ctx, a.project, a.topic);
          try {
            const b = await createBookmark(ctx.actor, {
              projectId: target.projectId,
              topicId: target.topicId,
              url: a.url,
              title: a.title ?? "",
              description: a.description ?? "",
              allowDuplicate: a.allow_duplicate ?? false,
            });
            const entry = await entryUrl(ctx, b);
            return {
              text: `Saved link (id ${b.id}, version ${b.version}) in ${target.label}.\nentry in the app: ${entry}\n${DATA_NOTE}\n${dataBlock(ctx, `link ${b.id}`, linkData(b))}`,
              data: { id: b.id, title: b.title, url: b.url, version: b.version, projectId: b.projectId, topicId: b.topicId, entryUrl: entry, duplicate: false },
            };
          } catch (err) {
            if (!(err instanceof DuplicateBookmarkError)) throw err;
            const existing = await getBookmark(ctx.actor, err.existing.id);
            const entry = await entryUrl(ctx, existing);
            return {
              text: `Not created: this address is already saved in ${target.label} as link id ${existing.id} (version ${existing.version}). Use it, update it with update_link, or call again with allow_duplicate=true.\nentry in the app: ${entry}`,
              data: { id: existing.id, title: existing.title, url: existing.url, version: existing.version, entryUrl: entry, duplicate: true },
            };
          }
        },
        { write: true },
      ),
    );

    server.registerTool(
      "update_link",
      {
        title: "Link ändern",
        description:
          "Change a saved link's address, title or description. Read it first (get_link) and pass its version as " +
          "base_version — if it changed meanwhile the call fails with a conflict instead of overwriting. An empty title " +
          "is derived from the address. Links have no version history; changes are recorded in the audit log.",
        inputSchema: {
          link_id: idInput("Link"),
          base_version: baseVersionInput,
          url: z.string().trim().min(1).max(BOOKMARK_URL_MAX).optional(),
          title: z.string().trim().max(BOOKMARK_TITLE_MAX).optional(),
          description: z.string().max(BOOKMARK_DESCRIPTION_MAX).optional().describe("New plain-text description (replaces the old one)."),
        },
        annotations: { title: "Link ändern", ...UPDATES },
      },
      tool(
        ctx,
        async (a: { link_id: string; base_version: number; url?: string; title?: string; description?: string }) => {
          if (a.url === undefined && a.title === undefined && a.description === undefined) throw new ValidationError("Nichts zu ändern: url, title oder description angeben.");
          const r = await updateBookmark(ctx.actor, a.link_id, { url: a.url, title: a.title, description: a.description, baseVersion: a.base_version });
          const entry = await entryUrl(ctx, r.bookmark);
          return {
            text: r.changed
              ? `Updated link id ${r.bookmark.id} to version ${r.bookmark.version}.\nentry in the app: ${entry}`
              : `No change: link id ${r.bookmark.id} already had these values (version ${r.bookmark.version}).`,
            data: { id: r.bookmark.id, title: r.bookmark.title, url: r.bookmark.url, version: r.bookmark.version, changed: r.changed, entryUrl: entry },
          };
        },
        { write: true },
      ),
    );
  },
};
