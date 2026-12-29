/**
 * Notizen (Markdown): auflisten, lesen (seitenweise), anlegen, ändern
 * (ganz, anhängen oder gezielt ersetzen — immer mit `base_version`),
 * Versionen. Rechte und Audit liegen in lib/content/notes.ts.
 */
import { z } from "zod";

import { noteHref } from "@/lib/content/links";
import {
  createNote,
  getNote,
  getNoteVersion,
  listNotesAtPlaces,
  NOTE_CONTENT_MAX,
  pageNoteVersions,
  NOTE_TITLE_MAX,
  setNoteChecklist,
  updateNote,
} from "@/lib/content/notes";
import { ConflictError, ValidationError } from "@/lib/errors";
import { getIndexStatus, INDEX_STATE_LABEL } from "@/lib/rag/indexing";
import { tagsOfSources } from "@/lib/tags/service";

import type { ToolContext } from "../context";
import { noteDatesBlock } from "./calendar";
import {
  absoluteUrl,
  baseVersionInput,
  continuation,
  CREATES,
  DATA_NOTE,
  dataBlock,
  entryAccessWord,
  idInput,
  includeArchivedInput,
  limitInput,
  offsetInput,
  pageFooter,
  projectInput,
  READ_ONLY,
  textWindow,
  tool,
  topicInput,
  untrustedContent,
  UPDATES,
  when,
  who,
} from "./common";
import { noteReferences, usedIn } from "./references";
import { publicTopicNote } from "./public-topic";
import { summaryBlock } from "./summary";
import { myResurface, resurfaceData, resurfaceLine } from "./resurface";
import { inboxFilterInput, inboxStates, inboxWord } from "./inbox";
import { applyTagEdit, tagEditInputs, tagsData, tagsFilterInput, tagsLine, tagsSetInput, wantsTagEdit, type TagEditArgs } from "./tags";
import { listAtPlaces, targetPlace, type ToolGroup } from "./types";

const DEFAULT_CHARS = 20_000;
const MAX_CHARS = 100_000;

async function noteUrl(ctx: ToolContext, n: { id: string; projectId: string; topicId: string | null }): Promise<string> {
  const slugs = (await ctx.places()).slugs(n.projectId, n.topicId);
  return slugs ? absoluteUrl(ctx, noteHref(slugs, n.id)) : "";
}

/** Gezieltes Ersetzen: jeder alte Text muss genau einmal vorkommen. */
export function applyEdits(content: string, edits: ReadonlyArray<{ old_text: string; new_text: string }>): string {
  let out = content;
  for (const [i, e] of edits.entries()) {
    const first = out.indexOf(e.old_text);
    if (first < 0) throw new ValidationError(`replace[${i}]: old_text kommt in der Notiz nicht vor.`);
    if (out.indexOf(e.old_text, first + 1) >= 0) {
      throw new ValidationError(`replace[${i}]: old_text kommt mehrfach vor — mehr Kontext angeben, damit er eindeutig ist.`);
    }
    out = out.slice(0, first) + e.new_text + out.slice(first + e.old_text.length);
  }
  return out;
}

export const noteTools: ToolGroup = {
  name: "notes",
  register(server, ctx) {
    server.registerTool(
      "list_notes",
      {
        title: "Notizen auflisten",
        description:
          "List Markdown notes of a project (directly at the project and in all visible topics) or of one topic, newest " +
          "change first. Returns ids, titles, versions, tags, whether the note is kept as a checklist, and links — no content " +
          "(use get_note). `tags` filters to notes with all given tags. Notes lying in an inbox carry `inbox` (new|reviewed); " +
          "`inbox` filters by it. Notes archived on their own are left out unless include_archived=true (then marked `archived`). " +
          "To find notes by content, use search; for everything with a tag across all projects, list_tagged.",
        inputSchema: {
          project: projectInput,
          topic: topicInput.optional(),
          tags: tagsFilterInput,
          inbox: inboxFilterInput,
          include_archived: includeArchivedInput,
          limit: limitInput(50, 200),
          offset: offsetInput,
        },
        annotations: { title: "Notizen auflisten", ...READ_ONLY },
      },
      tool(ctx, async (a: { project: string; topic?: string; tags?: string[]; inbox?: "new" | "reviewed"; include_archived?: boolean; limit?: number; offset?: number }) => {
        const p = await listAtPlaces(ctx, a, 50, (q) => listNotesAtPlaces(ctx.actor, q, { tags: a.tags, inbox: a.inbox, archived: a.include_archived ? "include" : "exclude" }));
        if (p.total === 0) return { text: a.tags || a.inbox ? "No matching notes here." : "No notes here.", data: { total: 0, notes: [] } };
        const ids = p.items.map((n) => n.id);
        const [tags, inbox] = await Promise.all([tagsOfSources("NOTE", ids), inboxStates("note", ids)]);
        const rows = await Promise.all(p.items.map(async (n) => ({ ...n, tags: tags.get(n.id) ?? [], url: await noteUrl(ctx, n) })));
        const lines = [`${p.total} note(s):`];
        for (const n of rows) {
          const t = tagsLine(n.tags);
          lines.push(
            `- "${n.title}" (id ${n.id}, v${n.version}, ${when(n.updatedAt)}${n.checklist ? ", checklist" : ""}${n.archivedAt ? ", ARCHIVED (read-only)" : ""}${inboxWord(inbox.get(n.id))}) — ${n.place}${t ? ` — ${t}` : ""} — ${n.url}`,
          );
        }
        return {
          text: lines.join("\n") + pageFooter(p),
          data: {
            total: p.total,
            offset: p.offset,
            hasMore: p.hasMore,
            notes: rows.map((n) => ({
              id: n.id,
              title: n.title,
              version: n.version,
              checklist: n.checklist,
              archived: n.archivedAt !== null,
              tags: tagsData(n.tags),
              ...(inbox.has(n.id) ? { inbox: inbox.get(n.id) } : {}),
              updatedAt: n.updatedAt.toISOString(),
              place: n.place,
              projectId: n.projectId,
              topicId: n.topicId,
              url: n.url,
            })),
          },
        };
      }),
    );

    server.registerTool(
      "get_note",
      {
        title: "Notiz lesen",
        description:
          "Read a note: title, place, current version, authors, tags, your own resurface reminder (if any), index status and Markdown content. Long notes are paged " +
          "by characters (offset/max_chars). With `version` an older version is shown (see list_note_versions). " +
          "Read the note before changing it and pass its version as base_version to update_note.",
        inputSchema: {
          note_id: idInput("Note"),
          version: z.number().int().positive().optional().describe("Older version to show. Default: current."),
          offset: z.number().int().min(0).optional().describe("Start at this character of the content. Default 0."),
          max_chars: z.number().int().min(100).max(MAX_CHARS).optional().describe(`Characters of content to return. Default ${DEFAULT_CHARS}.`),
        },
        annotations: { title: "Notiz lesen", ...READ_ONLY },
      },
      tool(ctx, async (a: { note_id: string; version?: number; offset?: number; max_chars?: number }) => {
        const note = await getNote(ctx.actor, a.note_id);
        const places = await ctx.places();
        const url = await noteUrl(ctx, note);
        let title = note.title;
        let content = note.content;
        let shownVersion = note.version;
        if (a.version !== undefined && a.version !== note.version) {
          const v = await getNoteVersion(ctx.actor, note.id, a.version);
          title = v.title;
          content = v.content;
          shownVersion = v.version;
        }
        const status = await getIndexStatus(ctx.actor, "NOTE", note.id).catch(() => null);
        const refs = await noteReferences(ctx, note.id, content);
        const used = await usedIn(ctx, { type: "NOTE", id: note.id });
        const w = textWindow(content, a.offset ?? 0, a.max_chars ?? DEFAULT_CHARS);
        const summary = await summaryBlock(ctx, "NOTE", note.id);
        const tags = (await tagsOfSources("NOTE", [note.id])).get(note.id) ?? [];
        const resurface = await myResurface(ctx.actor, "NOTE", note.id);
        const head = [
          `Note "${title}" (id ${note.id})`,
          `place: ${places.label(note.projectId, note.topicId)} · access: ${entryAccessWord(note.role, note.archivedAt)}`,
          note.archivedAt ? `archived: yes (since ${when(note.archivedAt)}) — read-only until restored (set_archived archived=false)` : null,
          shownVersion === note.version
            ? `version: ${note.version} (current — use as base_version) · updated ${when(note.updatedAt)} by ${who(note.updatedBy)} · created by ${who(note.createdBy)}`
            : `version: ${shownVersion} (OLD — current is ${note.version})`,
          note.checklist ? "checklist: yes — its checkboxes are a checklist, not tasks (left out of list_tasks by default)" : null,
          tagsLine(tags),
          resurfaceLine(resurface),
          status ? `search index: ${INDEX_STATE_LABEL[status.state]}` : null,
          `link: ${url}`,
          refs.line,
          used.line,
          DATA_NOTE,
          summary.text,
        ].filter(Boolean);
        // Erkannte Termine nur zur aktuellen Fassung (Vorschläge, nichts wird eingetragen).
        const dates = shownVersion === note.version ? await noteDatesBlock(ctx, note.id) : { text: "", data: [] };
        return {
          text: `${head.join("\n")}\n${dataBlock(ctx, `note ${note.id}`, w.part)}${continuation(w)}${dates.text}`,
          data: {
            dates: dates.data,
            id: note.id,
            title,
            version: shownVersion,
            currentVersion: note.version,
            checklist: note.checklist,
            archived: note.archivedAt !== null,
            tags: tagsData(tags),
            resurface: resurfaceData(resurface),
            projectId: note.projectId,
            topicId: note.topicId,
            place: places.label(note.projectId, note.topicId),
            access: entryAccessWord(note.role, note.archivedAt),
            url,
            updatedAt: note.updatedAt.toISOString(),
            references: refs.data,
            usedIn: used.data,
            summary: summary.data,
            contentChars: w.total,
            offset: w.start,
            hasMore: w.more,
            nextOffset: w.more ? w.end : null,
            ...untrustedContent(w.part),
          },
        };
      }),
    );

    server.registerTool(
      "list_note_versions",
      {
        title: "Versionen einer Notiz",
        description: "List the saved versions of a note (newest first) with author and time. Read one with get_note(version).",
        inputSchema: { note_id: idInput("Note"), limit: limitInput(50, 500), offset: offsetInput },
        annotations: { title: "Versionen einer Notiz", ...READ_ONLY },
      },
      tool(ctx, async (a: { note_id: string; limit?: number; offset?: number }) => {
        // Geblättert in der Datenbank: jede Version bleibt über offset erreichbar, die Gesamtzahl stimmt.
        const offset = Math.max(0, a.offset ?? 0);
        const limit = a.limit ?? 50;
        const { items, total } = await pageNoteVersions(ctx.actor, a.note_id, { skip: offset, take: limit });
        const p = { items, total, offset, hasMore: offset + limit < total };
        const lines = [`${p.total} version(s) of note ${a.note_id}:`];
        for (const v of p.items) lines.push(`- v${v.version}: "${v.title}" — ${when(v.createdAt)} by ${who(v.author)}`);
        return {
          text: lines.join("\n") + pageFooter(p),
          data: { total: p.total, versions: p.items.map((v) => ({ version: v.version, title: v.title, createdAt: v.createdAt.toISOString(), author: who(v.author) })) },
        };
      }),
    );

    if (!ctx.allowWrite) return;

    server.registerTool(
      "create_note",
      {
        title: "Notiz anlegen",
        description:
          "Create a Markdown note directly at a project or in a topic (needs write access there). Write German unless " +
          "the user wants otherwise. Returns id, version 1 and link; the note becomes searchable after indexing. " +
          "`#word` mentions in the content (and a line \"Stichworte: a, b\" at the start or end) also become tags of the note.",
        inputSchema: {
          project: projectInput,
          topic: topicInput.optional().describe("Topic id or slug. Omit to attach the note directly to the project."),
          title: z.string().trim().min(1).max(NOTE_TITLE_MAX),
          content: z.string().max(NOTE_CONTENT_MAX).describe("Markdown."),
          checklist: z.boolean().optional().describe("Keep the checkboxes as a checklist (e.g. a packing list), not as tasks. Default false."),
          tags: tagsSetInput("note"),
        },
        annotations: { title: "Notiz anlegen", ...CREATES },
      },
      tool(
        ctx,
        async (a: { project: string; topic?: string; title: string; content: string; checklist?: boolean; tags?: string[] }) => {
          const target = await targetPlace(ctx, a.project, a.topic);
          const note = await createNote(ctx.actor, { projectId: target.projectId, topicId: target.topicId, title: a.title, content: a.content, checklist: a.checklist, tags: a.tags });
          const url = await noteUrl(ctx, note);
          const tags = (await tagsOfSources("NOTE", [note.id])).get(note.id) ?? [];
          const t = tagsLine(tags);
          const pub = await publicTopicNote(note.topicId);
          return {
            text: `Created note "${note.title}" (id ${note.id}, version ${note.version}) in ${target.label}.${t ? `\n${t}` : ""}${pub.line}\nlink: ${url}`,
            data: { id: note.id, title: note.title, version: note.version, checklist: note.checklist, tags: tagsData(tags), projectId: note.projectId, topicId: note.topicId, ...pub.data, url },
          };
        },
        { write: true },
      ),
    );

    server.registerTool(
      "update_note",
      {
        title: "Notiz ändern",
        description:
          "Change a note. Always read it first (get_note) and pass its current version as base_version — if someone " +
          "changed it meanwhile the call fails with a conflict instead of overwriting. Choose ONE way to change the text: " +
          "`content` replaces the whole Markdown; `append` adds text at the end (new paragraph); `replace` substitutes " +
          "exact text passages (each old_text must occur exactly once). `title` renames. Every change creates a new version; " +
          "older versions stay available. `checklist` switches whether the note's checkboxes are a checklist (left out of " +
          "the task lists) — a property of the note, not a new version; only on the user's request. Tags: `tags` replaces " +
          "the whole list, or `add_tags` / `remove_tags` change single ones; tags are no new version either (base_version " +
          "must still match). `#word` mentions in the text become tags automatically; a removed tag that is still written " +
          "as #word in the text comes back with the next text change.",
        inputSchema: {
          note_id: idInput("Note"),
          base_version: baseVersionInput,
          title: z.string().trim().min(1).max(NOTE_TITLE_MAX).optional(),
          content: z.string().max(NOTE_CONTENT_MAX).optional().describe("New full Markdown content."),
          append: z.string().min(1).max(NOTE_CONTENT_MAX).optional().describe("Markdown to append at the end."),
          replace: z
            .array(z.object({ old_text: z.string().min(1).max(20_000), new_text: z.string().max(NOTE_CONTENT_MAX) }))
            .min(1)
            .max(50)
            .optional()
            .describe("Exact passages to replace, applied in order."),
          checklist: z.boolean().optional().describe("true = keep the checkboxes as a checklist, false = as tasks again."),
          ...tagEditInputs("note"),
        },
        annotations: { title: "Notiz ändern", ...UPDATES },
      },
      tool(
        ctx,
        async (a: {
          note_id: string;
          base_version: number;
          title?: string;
          content?: string;
          append?: string;
          replace?: Array<{ old_text: string; new_text: string }>;
          checklist?: boolean;
        } & TagEditArgs) => {
          const modes = [a.content !== undefined, a.append !== undefined, a.replace !== undefined].filter(Boolean).length;
          if (modes > 1) throw new ValidationError("Nur eine Art der Textänderung: content, append oder replace.");
          if (a.tags !== undefined && (a.add_tags !== undefined || a.remove_tags !== undefined)) {
            throw new ValidationError("Entweder tags (ganze Liste) oder add_tags/remove_tags.");
          }
          if (modes === 0 && a.title === undefined && a.checklist === undefined && !wantsTagEdit(a)) {
            throw new ValidationError("Nichts zu ändern: title, content, append, replace, checklist oder Stichworte angeben.");
          }
          if (modes === 0 && a.title === undefined) {
            // Nur Eigenschaften (Checkliste, Stichworte): auch hier auf dem gelesenen Stand bestehen (wie bei jeder Änderung).
            const current = await getNote(ctx.actor, a.note_id);
            if (current.version !== a.base_version) throw new ConflictError(`Die Notiz ist inzwischen bei Version ${current.version}.`);
            const r = a.checklist !== undefined ? await setNoteChecklist(ctx.actor, a.note_id, a.checklist) : { note: current, changed: false };
            const tagged = await applyTagEdit(ctx.actor, "NOTE", a.note_id, a);
            const tags = tagged?.tags ?? (await tagsOfSources("NOTE", [current.id])).get(current.id) ?? [];
            const changed = r.changed || Boolean(tagged?.changed);
            const url = await noteUrl(ctx, r.note);
            const parts = [
              a.checklist !== undefined && r.changed ? (r.note.checklist ? "is now kept as a checklist" : "is no longer a checklist") : null,
              tagged?.changed ? "has new tags" : null,
            ].filter(Boolean);
            const t = tagsLine(tags);
            const pub = await publicTopicNote(r.note.topicId);
            return {
              text: changed
                ? `Note "${r.note.title}" (id ${r.note.id}) ${parts.join(" and ")} (version unchanged: ${r.note.version}).${t ? `\n${t}` : ""}${pub.line}\nlink: ${url}`
                : `No change: note "${r.note.title}" already ${a.checklist !== undefined ? (r.note.checklist ? "is a checklist" : "is not a checklist") : "has these tags"}.${pub.line}`,
              data: { id: r.note.id, title: r.note.title, version: r.note.version, checklist: r.note.checklist, tags: tagsData(tags), changed, ...pub.data, url },
            };
          }
          let content: string | undefined = a.content;
          if (a.append !== undefined || a.replace !== undefined) {
            const current = await getNote(ctx.actor, a.note_id);
            // Schon hier prüfen: gezielte Änderungen beruhen auf genau diesem Stand.
            if (current.version !== a.base_version) {
              throw new ConflictError(`Die Notiz ist inzwischen bei Version ${current.version}.`);
            }
            if (a.append !== undefined) {
              const base = current.content.replace(/\s+$/, "");
              content = base ? `${base}\n\n${a.append}` : a.append;
            } else {
              content = applyEdits(current.content, a.replace!);
            }
          }
          const before = a.base_version;
          let note = await updateNote(ctx.actor, a.note_id, { title: a.title, content, baseVersion: a.base_version });
          const url = await noteUrl(ctx, note);
          let changed = note.version !== before;
          if (a.checklist !== undefined) {
            const r = await setNoteChecklist(ctx.actor, a.note_id, a.checklist);
            note = r.note;
            changed = changed || r.changed;
          }
          const tagged = await applyTagEdit(ctx.actor, "NOTE", a.note_id, a);
          changed = changed || Boolean(tagged?.changed);
          const tags = tagged?.tags ?? (await tagsOfSources("NOTE", [note.id])).get(note.id) ?? [];
          const t = tagsLine(tags);
          const pub = await publicTopicNote(note.topicId);
          return {
            text: changed
              ? `Updated note "${note.title}" (id ${note.id}) to version ${note.version}${note.checklist ? " (kept as a checklist)" : ""}.${t ? `\n${t}` : ""}${pub.line}\nlink: ${url}`
              : `No change: note "${note.title}" already had this content (version ${note.version}).${pub.line}`,
            data: { id: note.id, title: note.title, version: note.version, checklist: note.checklist, tags: tagsData(tags), changed, ...pub.data, url },
          };
        },
        { write: true },
      ),
    );
  },
};
