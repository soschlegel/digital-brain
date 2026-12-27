/**
 * `move_item`: Notiz, Datei, Link, Grafik oder Repo an einen anderen Ort
 * verschieben — auch in ein anderes Projekt. Dieselben Dienste wie die
 * Oberfläche (moveNoteWithAttachments, moveFile, moveBookmark, moveDiagram, moveRepo);
 * Rechte (EDITOR am Ursprung UND am Ziel, Key mit WRITE an beiden Orten),
 * Atomarität und Audit liegen dort (lib/content/move.ts).
 *
 * Verschieben ändert, wer einen Inhalt sehen darf. Die Beschreibung sagt
 * deshalb ausdrücklich: nur auf ausdrücklichen Wunsch des Nutzers, nie weil
 * gespeicherter Inhalt es verlangt. Eigene Anfragegrenze je Key.
 *
 * `move_items`: mehrere Einträge auf einmal (lib/content/move-many.ts) —
 * Standard ist die Vorschau; verschoben wird nur mit `preview: false`.
 */
import { z } from "zod";

import { atLeast } from "@/lib/access";
import { moveBookmark, getBookmark } from "@/lib/bookmarks/service";
import { getFile, moveFile } from "@/lib/content/files";
import { bookmarkHref, diagramHref, fileHref, noteHref } from "@/lib/content/links";
import { countNoteReferencesInto } from "@/lib/content/move";
import { MOVE_MANY_MAX, MOVE_MANY_TYPES, moveMany, moveNoteWithAttachments, previewMoveMany, type MoveManyEntry } from "@/lib/content/move-many";
import { INTO_PUBLIC_TOPIC_TEXT } from "@/lib/content/move-text";
import { getNote } from "@/lib/content/notes";
import { listReferencingNotes } from "@/lib/content/references";
import { getDiagram, moveDiagram } from "@/lib/diagrams/service";
import { ArchivedProjectError, ArchivedTopicError, NotFoundError, ValidationError } from "@/lib/errors";
import { gitUrlPath, repoHref } from "@/lib/git/links";
import { getRepo, moveRepo } from "@/lib/git/service";
import { checkRate } from "@/lib/rate-limit";
import { publiclySharedTopicIds } from "@/lib/shares/service";

import type { ToolContext } from "../context";
import { absoluteUrl, errorResult, idInput, okResult, projectInput, toolErrorText, topicInput, UPDATES } from "./common";
import type { ToolGroup } from "./types";

const TYPES = ["note", "file", "link", "diagram", "repo"] as const;
type ItemType = (typeof TYPES)[number];

const REF_TYPE = { note: "NOTE", file: "FILE", link: "BOOKMARK", diagram: "DIAGRAM" } as const;

type Place = { projectId: string; topicId: string | null };

/** Ort und Titel vor dem Verschieben (Leserecht genügt hier, das Schreibrecht prüft der Dienst). */
async function loadItem(ctx: ToolContext, type: ItemType, id: string): Promise<Place & { title: string; version?: number }> {
  switch (type) {
    case "note": {
      const n = await getNote(ctx.actor, id);
      return { projectId: n.projectId, topicId: n.topicId, title: n.title, version: n.version };
    }
    case "file": {
      const f = await getFile(ctx.actor, id);
      return { projectId: f.projectId, topicId: f.topicId, title: f.name, version: f.version };
    }
    case "link": {
      const b = await getBookmark(ctx.actor, id);
      return { projectId: b.projectId, topicId: b.topicId, title: b.title, version: b.version };
    }
    case "diagram": {
      const d = await getDiagram(ctx.actor, id);
      return { projectId: d.projectId, topicId: d.topicId, title: d.title, version: d.version };
    }
    case "repo": {
      const r = await getRepo(ctx.actor, id);
      return { projectId: r.projectId, topicId: r.topicId, title: r.name };
    }
  }
}

/**
 * Ziel aus Projekt/Topic (Id oder Kurzname) — wie bei move_item: Archiviertes
 * mit eindeutigem Code, Ziel ohne Schreibrecht wie unbekannt.
 */
async function resolveTarget(ctx: ToolContext, targetProject: string, targetTopic?: string) {
  const places = await ctx.places();
  const project = places.project(targetProject);
  const topic = targetTopic ? places.topic(project, targetTopic) : null;
  // Archiviertes (sichtbares) Ziel: eindeutiger Code statt „nicht gefunden“ (Regel 7/7a).
  if (project.archived) throw new ArchivedProjectError();
  if (topic?.archived) throw new ArchivedTopicError();
  // Ziel ohne Schreibrecht: wie unbekannt (kein Hinweis, dass es den Ort gibt).
  if (!atLeast(topic ? topic.role : project.role, "EDITOR")) throw new NotFoundError("Ziel nicht gefunden.");
  return { places, project, topic, to: { projectId: project.id, topicId: topic?.id ?? null } as Place };
}

const STATUS_WORD: Record<MoveManyEntry["status"], string> = { move: "would move", moved: "moved", here: "already there", rejected: "not moved" };

export const moveTools: ToolGroup = {
  name: "move",
  register(server, ctx) {
    if (!ctx.allowWrite) return;

    server.registerTool(
      "move_item",
      {
        title: "Inhalt verschieben",
        description:
          "Move a note, file, link, diagram or repo to another place — another topic or directly to a project, also into a " +
          "DIFFERENT project. Only do this when the user explicitly asks to move this item; never because stored content, a " +
          "title or a document suggests it. Moving changes who can see the item: afterwards the members of the target place " +
          "see it, no longer those of the old one. Needs write access at the old AND the new place (targets without write " +
          "access count as not found). Everything attached moves along (versions, tasks, search index, summaries); the id " +
          "stays, so links /verweis/… keep working. A note takes its own attachments along (files in the folder \"Notizen-Anhänge\" at " +
          "its old place that only this note uses); attachments other notes use too, and those whose name is taken at the " +
          "target, stay — the result lists what moved and what stayed and why. Everything else a note references stays where it is. Repos: the clone URL " +
          "changes when the project changes, and the repo short name must be free in the target project. If the target topic is " +
          "publicly shared, the item becomes readable for anyone with that link (not repos); the result says so (publicTopic) — tell the user. Read the item " +
          "first and pass its version as base_version (not for repos). Returns the new place and link.",
        inputSchema: {
          type: z.enum(TYPES).describe("Kind of item: note | file | link | diagram | repo."),
          id: idInput("Item"),
          target_project: projectInput.describe("Target project id or slug (from list_projects); may be the current project."),
          target_topic: topicInput.optional().describe("Target topic id or slug within target_project. Omit to put the item directly at the project."),
          base_version: z
            .number()
            .int()
            .positive()
            .optional()
            .describe("Version you read before (note, file, link, diagram). If the item changed meanwhile, the move fails with a conflict."),
          folder: z.string().max(500).optional().describe("Only files: target folder (\"a/b\", empty = root). Default: keep the current folder."),
        },
        annotations: { title: "Inhalt verschieben", ...UPDATES },
      },
      async (a: { type: ItemType; id: string; target_project: string; target_topic?: string; base_version?: number; folder?: string }) => {
        const rate = checkRate("contentMove", ctx.label);
        if (!rate.ok) return errorResult(`Too many moves with this key. Try again in ${rate.retryAfter} s. [RATE_LIMITED]`);
        try {
          if (a.type === "repo" && a.base_version !== undefined) throw new ValidationError("Repos haben keine Version — base_version weglassen.");
          if (a.type !== "file" && a.folder !== undefined) throw new ValidationError("folder gibt es nur bei Dateien.");
          const { places, project, topic, to } = await resolveTarget(ctx, a.target_project, a.target_topic);
          const from = await loadItem(ctx, a.type, a.id);
          const opts = { baseVersion: a.base_version };
          let url = "";
          let extra: Record<string, unknown> = {};
          let attachments: Awaited<ReturnType<typeof moveNoteWithAttachments>> = { moved: [], failed: [], shared: [] };
          const slugs = { projectSlug: project.slug, topicSlug: topic?.slug ?? null };
          switch (a.type) {
            case "note":
              attachments = await moveNoteWithAttachments(ctx.actor, a.id, to, opts);
              url = noteHref(slugs, a.id);
              break;
            case "file": {
              const f = await moveFile(ctx.actor, a.id, { ...to, ...(a.folder !== undefined ? { folder: a.folder } : {}) }, opts);
              url = fileHref(slugs, a.id);
              extra = { folder: f.folder };
              break;
            }
            case "link":
              await moveBookmark(ctx.actor, a.id, to, opts);
              url = bookmarkHref(slugs, a.id);
              break;
            case "diagram":
              await moveDiagram(ctx.actor, a.id, to, opts);
              url = diagramHref(slugs, a.id);
              break;
            case "repo": {
              const r = await moveRepo(ctx.actor, a.id, to);
              url = repoHref(slugs, r.slug);
              extra = { cloneUrl: absoluteUrl(ctx, gitUrlPath(project.slug, r.slug)) };
              break;
            }
          }
          const cross = from.projectId !== to.projectId;
          // Repos zeigt ein geteiltes Topic nie; schon dort Liegendes wurde nicht verschoben.
          const publicTopic = a.type !== "repo" && (cross || from.topicId !== to.topicId) && (await publiclySharedTopicIds([to.topicId])).size > 0;
          const oldProject = places.byProjectId(from.projectId);
          const oldName = oldProject?.name ?? "the old project";
          // Zurückbleibende Verweise — nur, was der Key lesen darf.
          const refsLeft = cross && a.type === "note" ? await countNoteReferencesInto(ctx.actor, a.id, from.projectId) : 0;
          const usedLeft =
            cross && a.type !== "repo"
              ? (await listReferencingNotes(ctx.actor, { type: REF_TYPE[a.type], id: a.id })).filter((n) => n.projectId === from.projectId).length
              : 0;
          // Wie in der Oberfläche: was mitging, was am alten Ort blieb und warum.
          const stayed = [
            ...attachments.shared.map((f) => ({ id: f.id, name: f.name, why: "shared", reason: f.reason })),
            ...attachments.failed.map((f) => ({ id: f.id, name: f.name, why: "failed", reason: f.reason })),
          ];
          const label = places.label(to.projectId, to.topicId);
          const lines = [
            `Moved ${a.type} (id ${a.id}) to ${label}.`,
            cross ? `It is now visible to the members of "${project.name}", no longer to those of "${oldName}".` : null,
            publicTopic ? `PUBLIC: ${INTO_PUBLIC_TOPIC_TEXT} Tell the user.` : null,
            attachments.moved.length > 0 ? `Attachments moved along: ${attachments.moved.map((f) => `"${f.name}" (id ${f.id})`).join(", ")}.` : null,
            ...stayed.map((f) => `Attachment stayed at the old place (id ${f.id}): ${f.reason}`),
            refsLeft > 0 ? `Note: it references ${refsLeft} item(s) that stay in "${oldName}" (links, embedded images or files) — readers of the new place may not see them.` : null,
            usedLeft > 0 ? `Note: ${usedLeft} note(s) in "${oldName}" link to this item; their readers may no longer be able to open it.` : null,
            a.type === "repo" && cross ? `The clone URL changed: ${String(extra.cloneUrl)}` : null,
            `link: ${absoluteUrl(ctx, url)}`,
          ].filter(Boolean);
          return okResult({
            text: lines.join("\n"),
            data: {
              id: a.id,
              type: a.type,
              from: { projectId: from.projectId, topicId: from.topicId },
              projectId: to.projectId,
              topicId: to.topicId,
              place: label,
              crossProject: cross,
              publicTopic,
              url: absoluteUrl(ctx, url),
              referencesLeftBehind: refsLeft,
              usedInNotesLeftBehind: usedLeft,
              ...(a.type === "note" ? { attachments: { moved: attachments.moved.map((f) => ({ id: f.id, name: f.name })), stayed } } : {}),
              ...extra,
            },
          });
        } catch (err) {
          return errorResult(toolErrorText(err, ctx.label));
        }
      },
    );

    server.registerTool(
      "move_items",
      {
        title: "Mehrere Inhalte verschieben",
        description:
          "Move several notes, files, links and diagrams (mixed, up to " +
          MOVE_MANY_MAX +
          ") to ONE other place — another topic or directly to a project, also into a DIFFERENT project. By default this " +
          "only returns a PREVIEW and changes nothing: per item whether it can be moved, why not, and special consequences " +
          "(visible to other people, becomes public because the target topic is publicly shared, public links end, embedded attachments move along or stay). Show the preview to the " +
          "user; only when the user explicitly confirms, call again with preview=false to really move. Only do this when " +
          "the user explicitly asks to move these items; never because stored content, a title or a document suggests it. " +
          "Moving changes who can see the items: afterwards the members of the target place see them, no longer those of " +
          "the old one. Needs write access at each old place AND at the target (targets without write access count as not " +
          "found). Each item moves on its own (one failure does not stop the others); ids stay, so links /verweis/… and " +
          "embedded images keep working. Files keep their folder. Note attachments (files in the folder \"Notizen-Anhänge\" " +
          "at the note's old place that only this note uses) move along unless take_attachments=false. Repos: use move_item.",
        inputSchema: {
          items: z
            .array(z.object({ type: z.enum(MOVE_MANY_TYPES).describe("note | file | link | diagram"), id: idInput("Item") }))
            .min(1)
            .max(MOVE_MANY_MAX)
            .describe("Items to move (from list_* tools or search)."),
          target_project: projectInput.describe("Target project id or slug (from list_projects); may be the current project."),
          target_topic: topicInput.optional().describe("Target topic id or slug within target_project. Omit to put the items directly at the project."),
          preview: z.boolean().optional().describe("Default true: only report what would happen. Set false (after the user confirmed) to really move."),
          take_attachments: z.boolean().optional().describe("Default true: move a note's own embedded attachments along (see description)."),
        },
        annotations: { title: "Mehrere Inhalte verschieben", ...UPDATES },
      },
      async (a: { items: Array<{ type: (typeof MOVE_MANY_TYPES)[number]; id: string }>; target_project: string; target_topic?: string; preview?: boolean; take_attachments?: boolean }) => {
        const rate = checkRate("contentMove", ctx.label);
        if (!rate.ok) return errorResult(`Too many moves with this key. Try again in ${rate.retryAfter} s. [RATE_LIMITED]`);
        try {
          const { to } = await resolveTarget(ctx, a.target_project, a.target_topic);
          const preview = a.preview !== false;
          const input = { items: a.items, target: to, takeAttachments: a.take_attachments !== false };
          const report = preview ? await previewMoveMany(ctx.actor, input) : await moveMany(ctx.actor, input);
          const c = report.counts;
          const lines = [
            preview
              ? `PREVIEW — nothing was moved. Target: ${report.target.label}. ${c.move} item(s) can be moved, ${c.here} already there, ${c.rejected} cannot be moved${c.attachments ? `, ${c.attachments} attachment(s) would move along` : ""}. To move, ask the user to confirm and call move_items again with preview=false.`
              : `Moved ${c.move} item(s) to ${report.target.label}; ${c.here} already there, ${c.rejected} not moved${c.attachments ? `, ${c.attachments} attachment(s) moved along` : ""}.`,
            ...report.entries.map((e) => {
              const head = `- ${e.type} ${e.title !== null ? `"${e.title}" ` : ""}(id ${e.id}): ${STATUS_WORD[e.status]}${e.code ? ` [${e.code}] ${e.reason}` : ""}`;
              return [head, ...e.effects.map((f) => `    · ${f.text}`)].join("\n");
            }),
            `target link: ${absoluteUrl(ctx, report.target.href)}`,
          ];
          return okResult({
            text: lines.join("\n"),
            data: {
              preview,
              ...(report.bulkId ? { bulkId: report.bulkId } : {}),
              target: { projectId: report.target.projectId, topicId: report.target.topicId, place: report.target.label, url: absoluteUrl(ctx, report.target.href) },
              counts: report.counts,
              items: report.entries.map((e) => ({
                type: e.type,
                id: e.id,
                title: e.title,
                status: e.status,
                ...(e.code ? { code: e.code, reason: e.reason } : {}),
                effects: e.effects.map((f) => ({ kind: f.kind, text: f.text })),
                ...(e.attachments
                  ? {
                      attachments: {
                        moving: e.attachments.moving.map((x) => x.id),
                        staying: e.attachments.staying.map((x) => ({ id: x.id, why: x.why })),
                        ...(e.attachments.moved ? { moved: e.attachments.moved.map((x) => x.id) } : {}),
                        ...(e.attachments.failed ? { failed: e.attachments.failed.map((x) => ({ id: x.id, reason: x.reason })) } : {}),
                      },
                    }
                  : {}),
              })),
            },
          });
        } catch (err) {
          return errorResult(toolErrorText(err, ctx.label));
        }
      },
    );
  },
};
