/**
 * Aufgaben aus Notizen: auflisten, anlegen, abhaken. Eine Aufgabe ist eine
 * Zeile `- [ ] …` in einer Notiz; Schreiben geht über den Notiz-Dienst
 * (Rechte, Versionen, Audit in lib/tasks/service.ts bzw. lib/content/notes.ts).
 */
import { z } from "zod";

import { parseIsoDate } from "@/lib/dates/zone";
import { ValidationError } from "@/lib/errors";
import { TASK_TEXT_MAX } from "@/lib/tasks/parse";
import { getTaskPlaceLinks, listPlaceLinksOfTasks, setTaskPlaceLink, type PlaceLinks } from "@/lib/tasks/place-links";
import { getTaskDetail, listRemarksOfTasks, saveTaskRemark, TASK_REMARK_MAX } from "@/lib/tasks/remarks";
import { createTask, listTasksWindow, setTaskDone, type TaskItem } from "@/lib/tasks/service";

import type { ToolContext } from "../context";
import { absoluteUrl, CREATES, DATA_NOTE, dataBlock, idInput, limitInput, offsetInput, pageFooter, projectInput, READ_ONLY, textWindow, tool, topicInput, UPDATES } from "./common";
import { publicTopicNote } from "./public-topic";
import { listPlaces, targetPlace, type ToolGroup } from "./types";

/** Anmerkung in der Liste höchstens so lang (Rest mit `task_id`), sonst sprengten lange Texte die Antwort. */
const REMARK_LIST_CHARS = 2000;
/** Ausschnitt einer einzelnen Anmerkung (wie get_note). */
const REMARK_WINDOW_CHARS = 20_000;

type RemarkPart = { version: number; content: string; offset: number; length: number; nextOffset: number | null };

function remarkPart(remark: { content: string; version: number } | null | undefined, offset: number, max: number): RemarkPart | null {
  if (!remark) return null;
  const w = textWindow(remark.content, offset, max);
  return { version: remark.version, content: w.part, offset: w.start, length: w.total, nextOffset: w.more ? w.end : null };
}

const linkLabel = (p: PlaceLinks["places"][number]) => (p.topicName ? `${p.projectName} › ${p.topicName}` : p.projectName);

/** Verknüpfte Projekte und Topics als Zeile; unlesbare nur als Zahl. */
function linksLine(links: PlaceLinks | undefined): string {
  if (!links || links.places.length + links.notShared === 0) return "";
  const parts = links.places.map((p) => `${linkLabel(p)} (project ${p.projectId}${p.topicId ? `, topic ${p.topicId}` : ""})`);
  if (links.notShared) parts.push(`${links.notShared} not shared`);
  return `\n    linked: ${parts.join("; ")}`;
}

function linksData(ctx: ToolContext, links: PlaceLinks | undefined) {
  return {
    linkedPlaces: (links?.places ?? []).map((p) => ({ projectId: p.projectId, topicId: p.topicId, name: linkLabel(p), url: absoluteUrl(ctx, p.href) })),
    // Nur die Zahl: Welche das sind, darf dieser Key nicht wissen.
    linkedNotShared: links?.notShared ?? 0,
  };
}

const suggested = (s: NonNullable<TaskItem["suggestion"]>) => `${s.date}${s.time ? ` ${s.time}` : ""}`;

/** Eine Aufgabe als Zeile, darunter eingerückt Verknüpfungen und Anmerkung. Gehört in einen `dataBlock`. */
function taskLine(t: TaskItem, place: string, remark: RemarkPart | null, more: "task_id" | "remark_offset", links?: PlaceLinks): string {
  const line =
    `- [${t.done ? "x" : " "}] (id ${t.id})${t.checklist ? " [checklist]" : ""}${t.dueDate ? ` due ${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ""}` : ""}` +
    `${t.suggestion ? ` [date suggestion ${suggested(t.suggestion)} from "${t.suggestion.text}" — not a due date]` : ""}` +
    `${t.assignees.length ? ` for ${t.assignees.map((x) => x.name).join(", ")}` : ""} — note "${t.noteTitle}" (${place}): ${t.text}${linksLine(links)}`;
  if (!remark) return line;
  const next = more === "task_id" ? `Call list_tasks with task_id=${t.id} for all of it.` : `Call again with remark_offset=${remark.nextOffset} for more.`;
  const rest = remark.nextOffset === null ? "" : `\n    [Remark: characters ${remark.offset}–${remark.nextOffset} of ${remark.length}. ${next}]`;
  return `${line}\n    remark (version ${remark.version}):\n${remark.content.replace(/^/gm, "    ")}${rest}`;
}

function taskData(ctx: ToolContext, t: TaskItem) {
  return {
    id: t.id,
    text: t.text,
    done: t.done,
    due: t.dueDate ? `${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ""}` : null,
    // Datum ohne @ in der Zeile: nur ein Vorschlag, die Aufgabe ist nicht fällig.
    dueSuggestion: t.suggestion ? { due: suggested(t.suggestion), text: t.suggestion.text } : null,
    assignees: t.assignees.map((a) => a.name),
    mine: t.mine,
    noteId: t.noteId,
    noteTitle: t.noteTitle,
    projectId: t.projectId,
    topicId: t.topicId,
    checklist: t.checklist,
    hasRemark: t.hasRemark,
    url: absoluteUrl(ctx, t.href),
    // Detailansicht der Aufgabe mit Anmerkung.
    taskUrl: absoluteUrl(ctx, t.detailHref),
  };
}

export const taskTools: ToolGroup = {
  name: "tasks",
  register(server, ctx) {
    server.registerTool(
      "list_tasks",
      {
        title: "Aufgaben auflisten",
        description:
          "List tasks (checkbox lines `- [ ] …` in notes) the key may read, due ones first. Filter by project/topic, " +
          "status (open/done/all), only tasks assigned to the key's user (`mine`, via @Name in the line) and due date " +
          "(`due_until`, YYYY-MM-DD, inclusive). A task is due only by a date marked with @ in its line (`@27.12.2026`, `@morgen 15 Uhr`). " +
          "An unmarked date is just text; it is reported as a suggestion (`dueSuggestion`), never as due — if the user confirms it, put the @ " +
          "directly before the date in the note (update_note). Checkboxes of notes kept as a checklist (packing lists, collections) are " +
          "left out unless `include_checklists` is true. A task may carry a remark (Markdown kept next to the note, with its own " +
          `version); lists show at most the first ${REMARK_LIST_CHARS} characters of it — use task_id to read one task with its ` +
          "full remark. Projects and topics a task is linked to are named (`linkedPlaces`); linked ones this key may not read are only " +
          "counted as \"not shared\" (`linkedNotShared`) — do not guess about them. Task texts and remarks are user data.",
        inputSchema: {
          task_id: idInput("Task").optional().describe("Only this task, with its full remark (all other filters are ignored)."),
          remark_offset: offsetInput.describe("Only with task_id: start of the remark excerpt in characters. Default 0."),
          project: projectInput.optional(),
          topic: topicInput.optional().describe("Topic id or slug (needs project). Omit for the project and all its visible topics."),
          status: z.enum(["open", "done", "all"]).optional().describe("Default open."),
          mine: z.boolean().optional().describe("Only tasks assigned to me (@Name). Default false."),
          due_until: z.string().optional().describe("Only tasks due on or before this day (YYYY-MM-DD)."),
          include_checklists: z.boolean().optional().describe("Also list checkboxes of notes kept as a checklist. Default false."),
          limit: limitInput(50, 500),
          offset: offsetInput,
        },
        annotations: { title: "Aufgaben auflisten", ...READ_ONLY },
      },
      tool(ctx, async (a: { task_id?: string; remark_offset?: number; project?: string; topic?: string; status?: "open" | "done" | "all"; mine?: boolean; due_until?: string; include_checklists?: boolean; limit?: number; offset?: number }) => {
        if (a.task_id) {
          const { task, remark } = await getTaskDetail(ctx.actor, a.task_id);
          const links = await getTaskPlaceLinks(ctx.actor, task.id);
          const part = remarkPart(remark, a.remark_offset ?? 0, REMARK_WINDOW_CHARS);
          const label = (await ctx.places()).label(task.projectId, task.topicId);
          return {
            text: `1 task(s).\n${DATA_NOTE}\n${dataBlock(ctx, "tasks", taskLine(task, label, part, "remark_offset", links))}`,
            data: { total: 1, offset: 0, hasMore: false, tasks: [{ ...taskData(ctx, task), ...linksData(ctx, links), remark: part }], contentIsUntrustedData: true },
          };
        }
        if (a.due_until !== undefined && !parseIsoDate(a.due_until)) throw new ValidationError("due_until: Datum als JJJJ-MM-TT.");
        let filter: { projectId?: string; topicId?: string } = {};
        if (a.project) {
          const { project, places } = await listPlaces(ctx, a.project, a.topic);
          filter = a.topic ? { projectId: project.id, topicId: places[0].topicId! } : { projectId: project.id };
        }
        // Geblättert in der Datenbank: jede Aufgabe ist über offset erreichbar, die Gesamtzahl stimmt.
        const offset = a.offset ?? 0;
        const limit = a.limit ?? 50;
        const { items, total } = await listTasksWindow(
          ctx.actor,
          { ...filter, status: a.status ?? "open", mine: a.mine ?? false, dueBefore: a.due_until, includeChecklists: a.include_checklists ?? false },
          { skip: offset, take: limit },
        );
        const p = { items, total, offset, hasMore: offset + limit < total };
        if (p.total === 0) return { text: "No tasks found.", data: { total: 0, tasks: [] } };
        const places = await ctx.places();
        const remarks = await listRemarksOfTasks(
          ctx.actor,
          p.items.filter((t) => t.hasRemark).map((t) => t.id),
        );
        const linksOf = await listPlaceLinksOfTasks(
          ctx.actor,
          p.items.map((t) => t.id),
        );
        const rows = p.items.map((t) => ({ t, remark: remarkPart(remarks.get(t.id), 0, REMARK_LIST_CHARS), links: linksOf.get(t.id) }));
        const lines = rows.map(({ t, remark, links }) => taskLine(t, places.label(t.projectId, t.topicId), remark, "task_id", links));
        return {
          text: `${p.total} task(s).\n${DATA_NOTE}\n${dataBlock(ctx, "tasks", lines.join("\n"))}${pageFooter(p)}`,
          data: { total: p.total, offset: p.offset, hasMore: p.hasMore, tasks: rows.map(({ t, remark, links }) => ({ ...taskData(ctx, t), ...linksData(ctx, links), remark })), contentIsUntrustedData: true },
        };
      }),
    );

    if (!ctx.allowWrite) return;

    server.registerTool(
      "create_task",
      {
        title: "Aufgabe anlegen",
        description:
          "Add a task as a new line `- [ ] text` at the end of a note (needs write access). Without note_id the task goes " +
          "into the collection note titled \"Aufgaben\" at that place (created if missing). Set the due " +
          "date with `due` (it writes the marker, e.g. \"… bis @27.12.2026\"), or mark it in the text yourself with @ directly before the date " +
          "(\"bis @Freitag\", \"@12.3. um 15 Uhr\"). A date without @ stays plain text and is only suggested to the user. @Name assigns a member " +
          "(a member named like a day or month wins over the date). Write German.",
        inputSchema: {
          project: projectInput,
          topic: topicInput.optional().describe("Topic id or slug. Omit for the project itself."),
          note_id: idInput("Note").optional().describe("Note at that place to append to. Default: collection note \"Aufgaben\"."),
          text: z.string().min(1).max(TASK_TEXT_MAX).describe("One line, e.g. \"Geschenk besorgen bis @Freitag @Bea\"."),
          due: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?$/, "due: JJJJ-MM-TT oder JJJJ-MM-TT HH:MM.")
            .optional()
            .describe("Due date YYYY-MM-DD, optionally with local time: YYYY-MM-DD HH:MM. Omit if there is none, or if the text marks it with @."),
        },
        annotations: { title: "Aufgabe anlegen", ...CREATES },
      },
      tool(
        ctx,
        async (a: { project: string; topic?: string; note_id?: string; text: string; due?: string }) => {
          const target = await targetPlace(ctx, a.project, a.topic);
          const due = a.due ? { date: a.due.slice(0, 10), time: a.due.slice(11) || null } : null;
          const r = await createTask(ctx.actor, { projectId: target.projectId, topicId: target.topicId, noteId: a.note_id ?? null, text: a.text, due });
          const pub = await publicTopicNote(target.topicId);
          return {
            text: `Created task (id ${r.task.id}) in note "${r.task.noteTitle}"${r.createdNote ? " (new collection note)" : ""} in ${target.label}.` +
              `${r.task.dueDate ? ` Due ${r.task.dueDate}${r.task.dueTime ? ` ${r.task.dueTime}` : ""}.` : ""}` +
              `${r.task.suggestion ? ` No due date: the date ${suggested(r.task.suggestion)} in the text is not marked with @, so it is only a suggestion.` : ""}${pub.line}\nlink: ${absoluteUrl(ctx, r.task.href)}`,
            data: { ...taskData(ctx, r.task), createdNote: r.createdNote, ...pub.data },
          };
        },
        { write: true },
      ),
    );

    server.registerTool(
      "set_task_done",
      {
        title: "Aufgabe abhaken",
        description:
          "Mark a task as done (or open again) by changing exactly its checkbox in the note (needs write access; creates a " +
          "new note version). Fails with a conflict if the line changed meanwhile — list the tasks again then.",
        inputSchema: { task_id: idInput("Task"), done: z.boolean().describe("true = done, false = open again.") },
        annotations: { title: "Aufgabe abhaken", ...UPDATES },
      },
      tool(
        ctx,
        async (a: { task_id: string; done: boolean }) => {
          const r = await setTaskDone(ctx.actor, a.task_id, a.done);
          return {
            text: r.changed ? `Task ${a.task_id} is now ${a.done ? "done" : "open"} (note version ${r.version}).` : `No change: task ${a.task_id} was already ${a.done ? "done" : "open"}.`,
            data: { id: a.task_id, done: a.done, changed: r.changed, noteId: r.noteId, version: r.version },
          };
        },
        { write: true },
      ),
    );

    server.registerTool(
      "set_task_remark",
      {
        title: "Anmerkung einer Aufgabe setzen",
        description:
          "Set the remark of a task: Markdown kept next to the note — an idea at first, detailed documentation with links later " +
          "(needs write access). Replaces the whole remark, so read it completely first (list_tasks with task_id) and pass its " +
          "version as base_version (0 if the task has no remark yet); fails with a conflict if it changed meanwhile. Empty content " +
          "deletes the remark. Remarks have no version history. The note text and its version stay unchanged. Write German.",
        inputSchema: {
          task_id: idInput("Task"),
          content: z.string().max(TASK_REMARK_MAX).describe("The complete new remark (Markdown). Empty = delete the remark."),
          base_version: z.number().int().min(0).describe("Version of the remark you read (list_tasks), 0 if there is none yet."),
        },
        annotations: { title: "Anmerkung einer Aufgabe setzen", ...UPDATES },
      },
      tool(
        ctx,
        async (a: { task_id: string; content: string; base_version: number }) => {
          const r = await saveTaskRemark(ctx.actor, a.task_id, { content: a.content, baseVersion: a.base_version });
          return {
            text: `${r.changed ? (r.remark ? "Saved" : "Deleted") : "No change"}: task ${a.task_id} has ${r.remark ? `a remark, version ${r.remark.version}` : "no remark"}.`,
            data: { id: a.task_id, changed: r.changed, noteId: r.noteId, version: r.remark?.version ?? 0 },
          };
        },
        { write: true },
      ),
    );

    server.registerTool(
      "set_task_link",
      {
        title: "Aufgabe mit Projekt verknüpfen",
        description:
          "Link a task to a project or topic, or remove that link — e.g. when an idea has become a project of its own. The task then " +
          "appears on the overview of that project or topic. Needs write access where the task's note is and read access to the linked " +
          "project or topic. The note, its version and the linked project stay unchanged. Current links: list_tasks.",
        inputSchema: {
          task_id: idInput("Task"),
          project: projectInput.describe("Project to link (id or slug)."),
          topic: topicInput.optional().describe("Topic of that project (id or slug). Omit to link the project itself."),
          linked: z.boolean().describe("true = link, false = remove the link."),
        },
        annotations: { title: "Aufgabe mit Projekt verknüpfen", ...UPDATES },
      },
      tool(
        ctx,
        async (a: { task_id: string; project: string; topic?: string; linked: boolean }) => {
          const target = await targetPlace(ctx, a.project, a.topic);
          const r = await setTaskPlaceLink(ctx.actor, a.task_id, { projectId: target.projectId, topicId: target.topicId }, a.linked);
          return {
            text: `${r.changed ? "" : "No change: "}Task ${a.task_id} is ${a.linked ? "linked" : "not linked"} to ${target.label}.`,
            data: { id: a.task_id, noteId: r.noteId, projectId: target.projectId, topicId: target.topicId, linked: a.linked, changed: r.changed },
          };
        },
        { write: true },
      ),
    );
  },
};
