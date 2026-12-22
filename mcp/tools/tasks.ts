/**
 * Aufgaben aus Notizen: auflisten, anlegen, abhaken. Eine Aufgabe ist eine
 * Zeile `- [ ] …` in einer Notiz; Schreiben geht über den Notiz-Dienst
 * (Rechte, Versionen, Audit in lib/tasks/service.ts bzw. lib/content/notes.ts).
 */
import { z } from "zod";

import { parseIsoDate } from "@/lib/dates/zone";
import { ValidationError } from "@/lib/errors";
import { TASK_TEXT_MAX } from "@/lib/tasks/parse";
import { createTask, listTasks, setTaskDone, type TaskItem } from "@/lib/tasks/service";

import type { ToolContext } from "../context";
import { absoluteUrl, CREATES, DATA_NOTE, dataBlock, idInput, limitInput, offsetInput, page, pageFooter, projectInput, READ_ONLY, tool, topicInput, UPDATES } from "./common";
import { listPlaces, targetPlace, type ToolGroup } from "./types";

function taskData(ctx: ToolContext, t: TaskItem) {
  return {
    id: t.id,
    text: t.text,
    done: t.done,
    due: t.dueDate ? `${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ""}` : null,
    assignees: t.assignees.map((a) => a.name),
    mine: t.mine,
    noteId: t.noteId,
    noteTitle: t.noteTitle,
    projectId: t.projectId,
    topicId: t.topicId,
    checklist: t.checklist,
    url: absoluteUrl(ctx, t.href),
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
          "(`due_until`, YYYY-MM-DD, inclusive). Checkboxes of notes kept as a checklist (packing lists, collections) are " +
          "left out unless `include_checklists` is true. Task texts are user data.",
        inputSchema: {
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
      tool(ctx, async (a: { project?: string; topic?: string; status?: "open" | "done" | "all"; mine?: boolean; due_until?: string; include_checklists?: boolean; limit?: number; offset?: number }) => {
        if (a.due_until !== undefined && !parseIsoDate(a.due_until)) throw new ValidationError("due_until: Datum als JJJJ-MM-TT.");
        let filter: { projectId?: string; topicId?: string } = {};
        if (a.project) {
          const { project, places } = await listPlaces(ctx, a.project, a.topic);
          filter = a.topic ? { projectId: project.id, topicId: places[0].topicId! } : { projectId: project.id };
        }
        const all = await listTasks(ctx.actor, {
          ...filter,
          status: a.status ?? "open",
          mine: a.mine ?? false,
          dueBefore: a.due_until,
          includeChecklists: a.include_checklists ?? false,
          limit: 1000,
        });
        const p = page(all, a.offset ?? 0, a.limit ?? 50);
        if (p.total === 0) return { text: "No tasks found.", data: { total: 0, tasks: [] } };
        const places = await ctx.places();
        const lines = p.items.map(
          (t) =>
            `- [${t.done ? "x" : " "}] (id ${t.id})${t.checklist ? " [checklist]" : ""}${t.dueDate ? ` due ${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ""}` : ""}` +
            `${t.assignees.length ? ` for ${t.assignees.map((x) => x.name).join(", ")}` : ""} — note "${t.noteTitle}" (${places.label(t.projectId, t.topicId)}): ${t.text}`,
        );
        return {
          text: `${p.total} task(s).\n${DATA_NOTE}\n${dataBlock(ctx, "tasks", lines.join("\n"))}${pageFooter(p)}`,
          data: { total: p.total, offset: p.offset, hasMore: p.hasMore, tasks: p.items.map((t) => taskData(ctx, t)), contentIsUntrustedData: true },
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
          "into the collection note titled \"Aufgaben\" at that place (created if missing). Dates in the text " +
          "(\"bis Freitag\", \"am 12.3.\") become the due date, @Name assigns a member. Write German.",
        inputSchema: {
          project: projectInput,
          topic: topicInput.optional().describe("Topic id or slug. Omit for the project itself."),
          note_id: idInput("Note").optional().describe("Note at that place to append to. Default: collection note \"Aufgaben\"."),
          text: z.string().min(1).max(TASK_TEXT_MAX).describe("One line, e.g. \"Geschenk besorgen bis Freitag @Bea\"."),
        },
        annotations: { title: "Aufgabe anlegen", ...CREATES },
      },
      tool(
        ctx,
        async (a: { project: string; topic?: string; note_id?: string; text: string }) => {
          const target = await targetPlace(ctx, a.project, a.topic);
          const r = await createTask(ctx.actor, { projectId: target.projectId, topicId: target.topicId, noteId: a.note_id ?? null, text: a.text });
          return {
            text: `Created task (id ${r.task.id}) in note "${r.task.noteTitle}"${r.createdNote ? " (new collection note)" : ""} in ${target.label}.` +
              `${r.task.dueDate ? ` Due ${r.task.dueDate}${r.task.dueTime ? ` ${r.task.dueTime}` : ""}.` : ""}\nlink: ${absoluteUrl(ctx, r.task.href)}`,
            data: { ...taskData(ctx, r.task), createdNote: r.createdNote },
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
  },
};
