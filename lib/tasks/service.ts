/**
 * Aufgaben aus Notizen — Dienste mit Akteur.
 *
 * Gelesen wird der Index (Tabelle Task), gefiltert über `readableWhere`
 * (lib/access) direkt in der Abfrage über die Notiz. Geschrieben wird
 * ausschließlich über den Notiz-Dienst (saveNote/createNote): Abhaken ändert
 * genau die Zeile im Markdown, Anlegen hängt eine Zeile an — Rechte,
 * Versionen, Audit und Ereignisse kommen von dort.
 */
import type { Prisma } from "@/lib/generated/prisma/client";
import { cache } from "react";
import { z } from "zod";

import { listPlaceMembers, readableWhere, requireContentRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { noteHref, type ContentPlace } from "@/lib/content/links";
import { createNote, getNote, saveNote } from "@/lib/content/notes";
import { parseIsoDate, parseTime } from "@/lib/dates/zone";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { ACTIVE_TOPIC_WHERE } from "@/lib/content/archive-filter";
import { quietProjectIdsOfRender } from "@/lib/navigation/hidden";
import { LIST_PAGE_SIZE, readPage, type ListPage, type PageWindow } from "@/lib/pages";
import { prisma } from "@/lib/prisma";

import { withDue } from "./due";
import { taskDetailHref } from "./links";
import { appendToTaskList } from "./list-append";
import { appendTaskLine, cleanNewTaskText, isMemberName, parseTasks, setTaskLineDone, TASK_COLLECTION_TITLE, TASK_TEXT_MAX } from "./parse";

const id = z.string().min(1).max(100);

/** `limit` von `listTasks` ohne eigene Angabe (nie mit `noteId`). */
const DEFAULT_LIMIT = 500;

export type TaskSuggestion = { date: string; time: string | null; text: string };

export type TaskItem = {
  id: string;
  noteId: string;
  noteTitle: string;
  text: string;
  done: boolean;
  /** „YYYY-MM-DD“ oder null. */
  dueDate: string | null;
  dueTime: string | null;
  /** Markierte Textstelle samt `@`. */
  dueText: string | null;
  /** Unmarkiertes Datum einer offenen Aufgabe („als Fälligkeit übernehmen?“); null auch nach „Kein Fälligkeitsdatum“. */
  suggestion: TaskSuggestion | null;
  mentions: string[];
  assignees: Array<{ id: string; name: string }>;
  mine: boolean;
  line: number;
  projectId: string;
  topicId: string | null;
  projectName: string;
  topicName: string | null;
  place: ContentPlace;
  /** Notiz an der Zeile der Aufgabe. */
  href: string;
  /** Detailansicht der Aufgabe mit ihrer Anmerkung (lib/tasks/remarks.ts). */
  detailHref: string;
  hasRemark: boolean;
  /** Stammt aus einer als Checkliste geführten Notiz (nur mit `includeChecklists` bzw. `noteId`). */
  checklist: boolean;
};

export const listTasksInput = z.object({
  projectId: id.optional(),
  /** Mit projectId: undefined = Projekt samt sichtbaren Topics, null = nur direkt am Projekt, Id = dieses Topic. */
  topicId: id.nullish(),
  status: z.enum(["open", "done", "all"]).default("open"),
  mine: z.boolean().default(false),
  /** Nur fällig bis einschließlich (YYYY-MM-DD). */
  dueBefore: z
    .string()
    .refine((s) => parseIsoDate(s) !== null, "Datum als JJJJ-MM-TT.")
    .optional(),
  /** Nur mit offenem Vorschlag (unmarkiertes Datum) bis einschließlich zu diesem Tag. */
  suggestedBefore: z
    .string()
    .refine((s) => parseIsoDate(s) !== null, "Datum als JJJJ-MM-TT.")
    .optional(),
  noteId: id.optional(),
  /**
   * Auch Kästchen aus Notizen, die als Checkliste geführt werden. Standard:
   * nein — Aufgabenlisten, „Heute“, Zähler, Erinnerungen und MCP zeigen nur,
   * was ansteht. Mit `noteId` immer ja (die Notiz selbst zeigt ihre Kästchen).
   */
  includeChecklists: z.boolean().default(false),
  /** Diese Projekte auslassen (ausgeblendete und archivierte für „Heute“ und Erinnerungen). */
  excludeProjectIds: z.array(id).max(10_000).optional(),
  /**
   * Nur die ersten so vielen. Ohne Angabe 500 — außer mit `noteId`: Eine
   * Notiz bekommt immer alle ihre Kästchen (sonst wäre das 501. nicht
   * abhakbar). Geblättert wird mit `listTasksWindow`/`pageTasks`.
   */
  limit: z.number().int().min(1).max(1000).optional(),
});
export type ListTasksInput = z.input<typeof listTasksInput>;

/**
 * Notizen, deren Kästchen Aufgaben sind (nicht als Checkliste geführt) — der
 * eine Filter für alle Aufgabenlisten (hier, Sammelseite, Zähler am Ort).
 * Über die Relation zur Notiz statt im Index: Umschalten ändert keine Zeile
 * in `Task`, und der Index bleibt die Wahrheit über die Kästchen.
 */
export const NOT_CHECKLIST = { checklist: false } as const satisfies Prisma.NoteWhereInput;

/**
 * Notizen, die nicht einzeln archiviert sind (Regel 7b) — der zweite Filter
 * aller Aufgabenlisten (Sammelseite, „Heute“, Zähler, Erinnerungen, MCP).
 * Anders als die Checkliste gilt er immer, nur die Notiz selbst (`noteId`)
 * zeigt ihre Kästchen weiter.
 */
export const NOT_ARCHIVED_NOTE = { archivedAt: null } as const satisfies Prisma.NoteWhereInput;

/** Aufgaben mit offenem Vorschlag: Datum ohne `@`, nicht abgelehnt, nicht erledigt. */
export const OPEN_SUGGESTION = { done: false, suggestDate: { not: null }, suggestDismissed: false } as const satisfies Prisma.TaskWhereInput;

export function taskAnchor(line: number): string {
  return `aufgabe-z${line + 1}`;
}

function iso(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

/** Was eine Aufgabenzeile aus Notiz, Projekt und Topic braucht (auch für die Sammelseite). */
export const TASK_ROW_INCLUDE = {
  note: {
    select: {
      id: true,
      title: true,
      projectId: true,
      topicId: true,
      checklist: true,
      project: { select: { slug: true, name: true } },
      topic: { select: { slug: true, name: true } },
    },
  },
  remark: { select: { id: true } },
} as const satisfies Prisma.TaskInclude;

type TaskRowWithNote = Prisma.TaskGetPayload<{ include: typeof TASK_ROW_INCLUDE }>;

/** Index-Zeilen → Anzeige (Namen der Zuständigen in einer Abfrage). Reihenfolge bleibt. */
export async function toTaskItems(actor: Actor, rows: TaskRowWithNote[]): Promise<TaskItem[]> {
  const userIds = [...new Set(rows.flatMap((r) => r.assigneeIds))];
  const users = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.name ?? u.email.split("@")[0]]));
  return rows.map((r): TaskItem => {
    const place: ContentPlace = { projectSlug: r.note.project.slug, topicSlug: r.note.topic?.slug ?? null };
    return {
      id: r.id,
      noteId: r.noteId,
      noteTitle: r.note.title,
      text: r.text,
      done: r.done,
      dueDate: iso(r.dueDate),
      dueTime: r.dueTime,
      dueText: r.dueText,
      suggestion: r.suggestDate && !r.suggestDismissed && !r.done ? { date: iso(r.suggestDate)!, time: r.suggestTime, text: r.suggestText ?? "" } : null,
      mentions: r.mentions,
      assignees: r.assigneeIds.filter((u) => names.has(u)).map((u) => ({ id: u, name: names.get(u)! })),
      mine: r.assigneeIds.includes(actor.userId),
      line: r.line,
      projectId: r.note.projectId,
      topicId: r.note.topicId,
      projectName: r.note.project.name,
      topicName: r.note.topic?.name ?? null,
      place,
      href: `${noteHref(place, r.noteId)}#${taskAnchor(r.line)}`,
      detailHref: taskDetailHref(r.id),
      hasRemark: r.remark !== null,
      checklist: r.note.checklist,
    };
  });
}

/**
 * Aufgaben an lesbaren Orten. Sortiert: offene vor erledigten, fällige
 * zuerst (Datum, Uhrzeit), ohne Datum danach; innerhalb gleicher Fälligkeit
 * meine zuerst, dann Notiz und Reihenfolge.
 */
export async function listTasks(actor: Actor, raw: ListTasksInput = {}): Promise<TaskItem[]> {
  return (await listTasksWithIndex(actor, raw)).map((x) => x.item);
}

/** Felder der Index-Zeile, die `TaskItem` nicht trägt (Erinnerungen). */
export type TaskIndexFields = { createdAt: Date; dueRef: Date | null; assigneeIds: string[] };

/**
 * Wie `listTasks` (gleiche Rechte, Filter, Reihenfolge), dazu je Aufgabe
 * Felder der Index-Zeile aus derselben Abfrage — damit die Erinnerungen
 * (lib/reminders/tasks.ts) dieselben Aufgaben nicht ein zweites Mal laden.
 */
export async function listTasksWithIndex(actor: Actor, raw: ListTasksInput = {}): Promise<Array<{ item: TaskItem } & TaskIndexFields>> {
  const input = listTasksInput.parse(raw);
  const take = input.limit ?? (input.noteId ? undefined : DEFAULT_LIMIT);
  return readTasks(actor, await taskWhere(actor, input), { take });
}

/**
 * Ausschnitt derselben Liste samt Gesamtzahl, geblättert in der Datenbank
 * (MCP `list_tasks`, `pageTasks`). „Meine zuerst“ gilt dabei innerhalb des
 * Ausschnitts; welche Aufgaben er enthält, bestimmt allein die Reihenfolge
 * der Datenbank — so kommt beim Blättern keine doppelt oder gar nicht.
 */
export async function listTasksWindow(actor: Actor, raw: Omit<ListTasksInput, "limit">, w: PageWindow): Promise<{ items: TaskItem[]; total: number }> {
  const where = await taskWhere(actor, listTasksInput.parse(raw));
  const [rows, total] = await Promise.all([readTasks(actor, where, w), prisma.task.count({ where })]);
  return { items: rows.map((x) => x.item), total };
}

/** Eine Seite der Aufgaben (Reiter „Aufgaben“). */
export async function pageTasks(actor: Actor, raw: Omit<ListTasksInput, "limit">, page = 1): Promise<ListPage<TaskItem>> {
  return readPage(page, LIST_PAGE_SIZE, (w) => listTasksWindow(actor, raw, w));
}

/** Reihenfolge aller Aufgabenlisten; die Id zuletzt, damit sie eindeutig ist. */
export const TASK_ORDER = [
  { done: "asc" },
  { dueDate: { sort: "asc", nulls: "last" } },
  { dueTime: { sort: "asc", nulls: "last" } },
  { noteId: "asc" },
  { position: "asc" },
  { id: "asc" },
] as const satisfies Prisma.TaskOrderByWithRelationInput[];

async function readTasks(actor: Actor, where: Prisma.TaskWhereInput, w: { skip?: number; take?: number }): Promise<Array<{ item: TaskItem } & TaskIndexFields>> {
  const rows = await prisma.task.findMany({ where, orderBy: [...TASK_ORDER], ...w, include: TASK_ROW_INCLUDE });
  const items = await toTaskItems(actor, rows);
  // Innerhalb gleicher Fälligkeit „meine“ zuerst (stabile Sortierung).
  return items
    .map((t, i) => ({ t, i }))
    .sort((a, b) => {
      if (a.t.done !== b.t.done || a.t.dueDate !== b.t.dueDate || a.t.dueTime !== b.t.dueTime) return a.i - b.i;
      return Number(b.t.mine) - Number(a.t.mine) || a.i - b.i;
    })
    .map(({ t, i }) => ({ item: t, createdAt: rows[i].createdAt, dueRef: rows[i].dueRef, assigneeIds: rows[i].assigneeIds }));
}

/**
 * Wie viele Einträge aus Checklisten dieselben Filter ohne
 * `includeChecklists` weglassen (Hinweis „n ausgeblendet · Einblenden“).
 */
export async function countHiddenChecklistTasks(actor: Actor, raw: ListTasksInput = {}): Promise<number> {
  const input = listTasksInput.parse({ ...raw, includeChecklists: true });
  if (input.noteId) return 0;
  return prisma.task.count({ where: { AND: [await taskWhere(actor, input), { note: { checklist: true } }] } });
}

/** Bedingung der Aufgabenlisten: Rechte über lib/access direkt in der Abfrage, dazu die Filter. */
async function taskWhere(actor: Actor, input: z.output<typeof listTasksInput>): Promise<Prisma.TaskWhereInput> {
  if (input.projectId && input.topicId !== undefined) {
    await requireContentRole(actor, { projectId: input.projectId, topicId: input.topicId }, "VIEWER");
  }
  const readable = await readableWhere(actor, input.projectId ? { projectId: input.projectId } : {});
  const noteWhere: Prisma.NoteWhereInput = {
    AND: [
      readable as Prisma.NoteWhereInput,
      ...(input.projectId ? [{ projectId: input.projectId }] : []),
      ...(input.projectId && input.topicId !== undefined ? [{ topicId: input.topicId }] : []),
      ...(input.noteId ? [{ id: input.noteId }] : []),
      ...(input.noteId || input.includeChecklists ? [] : [NOT_CHECKLIST]),
      ...(input.noteId ? [] : [NOT_ARCHIVED_NOTE]),
      // Archivierte Topics (Regel 7a): ihre Aufgaben fehlen überall, außer man fragt genau dieses Topic bzw. die Notiz.
      ...(input.noteId || (input.projectId && typeof input.topicId === "string") ? [] : [ACTIVE_TOPIC_WHERE as Prisma.NoteWhereInput]),
      ...(input.excludeProjectIds?.length ? [{ projectId: { notIn: input.excludeProjectIds } }] : []),
    ],
  };
  const where: Prisma.TaskWhereInput = {
    note: noteWhere,
    ...(input.status === "open" ? { done: false } : input.status === "done" ? { done: true } : {}),
    ...(input.mine ? { assigneeIds: { has: actor.userId } } : {}),
    ...(input.dueBefore ? { dueDate: { lte: new Date(`${input.dueBefore}T00:00:00.000Z`) } } : {}),
    ...(input.suggestedBefore ? { ...OPEN_SUGGESTION, suggestDate: { lte: new Date(`${input.suggestedBefore}T00:00:00.000Z`) } } : {}),
  };
  return where;
}

/**
 * Offene Aufgaben ohne ausgeblendete und archivierte Projekte (höchstens
 * 1000, Reihenfolge wie `listTasks`) — gemeinsamer Bestand für „Heute“ und
 * die Aufgabenliste der Übersicht, die sonst je eine eigene Abfrage
 * stellten. Je Seitendarstellung und Akteur-Objekt einmal (React `cache`),
 * außerhalb einer Darstellung immer frisch. Nur lesen, nicht verändern.
 */
export const listOpenTasksOfRender = cache(async (actor: Actor): Promise<readonly TaskItem[]> => {
  const excludeProjectIds = [...(await quietProjectIdsOfRender(actor.userId))];
  return listTasks(actor, { status: "open", limit: 1000, excludeProjectIds });
});

/**
 * Offene Aufgaben für die Übersicht: meine zuerst, darin fällige oben.
 * `excludeIds` (schon unter „Heute“ gezeigte) fällt vor jeder Begrenzung weg:
 * Sonst bliebe die Liste leer, sobald die ersten Aufgaben alle dort stehen.
 */
export async function listOverviewTasks(actor: Actor, limit = 8, excludeIds: ReadonlySet<string> = new Set()): Promise<TaskItem[]> {
  // Wie „Heute“: nichts aus ausgeblendeten oder archivierten Projekten. Wie
  // bisher nur unter den ersten 300 (vorher eine eigene Abfrage mit take 300).
  const all = (await listOpenTasksOfRender(actor)).filter((t) => !excludeIds.has(t.id)).slice(0, 300);
  const mine = all.filter((t) => t.mine);
  const rest = all.filter((t) => !t.mine);
  return [...mine, ...rest].slice(0, limit);
}

export type SetTaskDoneResult = { changed: boolean; noteId: string; version: number };

/**
 * Hakt genau diese Aufgabe ab (bzw. wieder auf). Braucht EDITOR an der
 * Notiz. Hat sich die Zeile inzwischen geändert oder ist sie verschwunden,
 * gibt es einen ConflictError statt einer falschen Zeile. Web-Sitzungen
 * speichern wie das automatische Speichern des Editors (mehrere Häkchen
 * derselben Person innerhalb von 10 Minuten werden eine Version); über
 * API-Keys entsteht immer eine feste Version (Regel von saveNote).
 */
export async function setTaskDone(actor: Actor, taskId: string, done: boolean): Promise<SetTaskDoneResult> {
  const task = await prisma.task.findUnique({ where: { id: id.parse(taskId) }, include: { note: { select: { projectId: true, topicId: true } } } });
  if (!task) throw new NotFoundError("Aufgabe nicht gefunden.");
  await requireContentRole(actor, { projectId: task.note.projectId, topicId: task.note.topicId }, "EDITOR");
  for (let attempt = 0; ; attempt++) {
    const note = await prisma.note.findUnique({ where: { id: task.noteId }, select: { id: true, content: true, version: true } });
    if (!note) throw new NotFoundError("Aufgabe nicht gefunden.");
    const parsed = parseTasks(note.content);
    let target = parsed.find((p) => p.line === task.line && p.normText === task.normText);
    if (!target) {
      const same = parsed.filter((p) => p.normText === task.normText);
      target = same.length === 1 ? same[0] : undefined;
    }
    if (!target) {
      throw new ConflictError("Die Aufgabe wurde inzwischen in der Notiz geändert oder entfernt. Bitte neu laden.");
    }
    if (target.done === done) return { changed: false, noteId: note.id, version: note.version };
    try {
      const res = await saveNote(actor, note.id, { content: setTaskLineDone(note.content, target, done), baseVersion: note.version, autosave: true });
      await audit({
        actor,
        action: done ? "task.done" : "task.reopen",
        entityType: "Task",
        entityId: task.id,
        projectId: task.note.projectId,
        topicId: task.note.topicId,
        details: { noteId: note.id, text: task.text, version: res.note.version },
      });
      return { changed: true, noteId: note.id, version: res.note.version };
    } catch (err) {
      // Gleichzeitige Speicherung: einmal mit frischem Stand erneut (die Zeile wird neu geprüft).
      if (err instanceof ConflictError && attempt === 0) continue;
      throw err;
    }
  }
}

export const createTaskInput = z.object({
  projectId: id,
  topicId: id.nullish(),
  /** Bestimmte Notiz an diesem Ort; fehlt = Sammel-Notiz „Aufgaben“ (wird bei Bedarf angelegt). */
  noteId: id.nullish(),
  text: z.string().max(TASK_TEXT_MAX * 2),
  /** Fälligkeit; schreibt die Markierung in den Text („… bis @27.12.2026“). Ohne Angabe zählt nur `@Datum` im Text. */
  due: z
    .object({
      date: z.string().refine((s) => parseIsoDate(s) !== null, "Datum als JJJJ-MM-TT."),
      time: z
        .string()
        .refine((s) => /^\d{2}:\d{2}$/.test(s) && parseTime(s) !== null, "Uhrzeit als HH:MM.")
        .nullish(),
    })
    .nullish(),
});
export type CreateTaskInput = z.input<typeof createTaskInput>;

/**
 * Neue Aufgabe als Zeile `- [ ] …` am Ende einer Notiz des Ortes (EDITOR
 * nötig, prüft der Notiz-Dienst). Ohne `noteId` in die älteste Notiz mit dem
 * Titel „Aufgaben“ am Ort — gibt es keine, wird sie angelegt. Eine als
 * Checkliste geführte zählt dabei nicht: Ihre Kästchen sind in den
 * Aufgabenlisten ausgeblendet, die neue Aufgabe wäre sofort unsichtbar.
 */
export async function createTask(actor: Actor, raw: CreateTaskInput): Promise<{ task: TaskItem; noteId: string; createdNote: boolean }> {
  const input = createTaskInput.parse(raw);
  let text = cleanNewTaskText(input.text);
  if (!text) throw new ValidationError("Text der Aufgabe fehlt.");
  const place = { projectId: input.projectId, topicId: input.topicId ?? null };
  await requireContentRole(actor, place, "EDITOR");
  if (input.due) {
    const members = await listPlaceMembers(place);
    const marked = withDue(text, input.due, { reference: new Date(), isMember: (name) => isMemberName(name, members) });
    if (!marked) throw new ValidationError("Der Text der Aufgabe markiert mit @ schon eine andere Fälligkeit.");
    text = marked;
  }
  if (text.length > TASK_TEXT_MAX) throw new ValidationError(`Aufgabe ist zu lang (höchstens ${TASK_TEXT_MAX} Zeichen).`);

  let noteId = input.noteId ?? null;
  if (noteId) {
    const n = await getNote(actor, noteId);
    if (n.projectId !== place.projectId || (n.topicId ?? null) !== place.topicId) throw new ValidationError("Die Notiz liegt an einem anderen Ort.");
  } else {
    // Archivierte Sammel-Notiz zählt nicht (sie ist schreibgeschützt) — dann entsteht eine neue.
    const existing = await prisma.note.findFirst({ where: { ...place, title: TASK_COLLECTION_TITLE, ...NOT_ARCHIVED_NOTE, ...NOT_CHECKLIST }, orderBy: { createdAt: "asc" }, select: { id: true } });
    noteId = existing?.id ?? null;
  }

  let createdNote = false;
  let line: number;
  if (!noteId) {
    const appended = appendTaskLine("", text);
    const n = await createNote(actor, { ...place, title: TASK_COLLECTION_TITLE, content: appended.content });
    noteId = n.id;
    line = appended.line;
    createdNote = true;
  } else {
    for (let attempt = 0; ; attempt++) {
      const n = await prisma.note.findUniqueOrThrow({ where: { id: noteId }, select: { content: true, version: true } });
      const appended = appendTaskLine(n.content, text);
      try {
        await saveNote(actor, noteId, { content: appended.content, baseVersion: n.version });
        line = appended.line;
        break;
      } catch (err) {
        if (err instanceof ConflictError && attempt === 0) continue;
        throw err;
      }
    }
  }
  const tasks = await listTasks(actor, { status: "all", noteId });
  const task = tasks.find((t) => t.line === line);
  if (!task) throw new Error("Neue Aufgabe nicht im Index.");
  return { task, noteId, createdNote };
}

export const addTaskToListInput = z.object({
  noteId: id,
  /** Erste Zeile der Liste (1-basiert, Quellposition der gelesenen Notiz). */
  listLine: z.number().int().min(1).max(1_000_000),
  /** Wortlaut dieser Zeile, wie die Seite ihn kannte (`listAnchor`). */
  anchor: z.string().min(1).max(20_000),
  text: z
    .string()
    .max(TASK_TEXT_MAX * 2)
    .refine((s) => !/[\r\n\u2028\u2029]/.test(s), "Ein Eintrag ist eine Zeile.")
    // Steuerzeichen (außer Tab) gehören nicht in eine Zeile.
    .refine((s) => !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(s), "Der Eintrag enthält unzulässige Zeichen."),
});
export type AddTaskToListInput = z.input<typeof addTaskToListInput>;

/**
 * „+ Eintrag“ in der gelesenen Notiz: hängt `- [ ] Text` ans Ende genau
 * dieser Aufgabenliste (lib/tasks/list-append.ts). EDITOR an der Notiz,
 * nicht im archivierten Projekt (lib/access). Gespeichert wie das Abhaken
 * (automatische Version, mehrere Einträge kurz nacheinander werden eine);
 * bei gleichzeitiger Änderung ein zweiter Versuch mit frischem Stand. Ist
 * die Liste nicht mehr eindeutig zu finden → ConflictError, nichts wird
 * geschrieben.
 */
export async function addTaskToList(actor: Actor, raw: AddTaskToListInput): Promise<{ noteId: string; line: number; version: number }> {
  const input = addTaskToListInput.parse(raw);
  const text = cleanNewTaskText(input.text);
  if (!text) throw new ValidationError("Text des Eintrags fehlt.");
  if (text.length > TASK_TEXT_MAX) throw new ValidationError(`Eintrag ist zu lang (höchstens ${TASK_TEXT_MAX} Zeichen).`);
  const place = await prisma.note.findUnique({ where: { id: input.noteId }, select: { projectId: true, topicId: true } });
  if (!place) throw new NotFoundError("Notiz nicht gefunden.");
  await requireContentRole(actor, place, "EDITOR");
  for (let attempt = 0; ; attempt++) {
    const note = await prisma.note.findUnique({ where: { id: input.noteId }, select: { content: true, version: true } });
    if (!note) throw new NotFoundError("Notiz nicht gefunden.");
    const next = appendToTaskList(note.content, { line: input.listLine, anchor: input.anchor }, text);
    if (!next) throw new ConflictError("Die Liste wurde inzwischen in der Notiz geändert. Bitte neu laden und den Eintrag erneut hinzufügen.");
    try {
      const res = await saveNote(actor, input.noteId, { content: next.content, baseVersion: note.version, autosave: true });
      return { noteId: input.noteId, line: next.line, version: res.note.version };
    } catch (err) {
      if (err instanceof ConflictError && attempt === 0) continue;
      throw err;
    }
  }
}

/** Aufgaben einer Notiz je Zeile (für anklickbare Checkboxen in der gelesenen Notiz). */
export async function noteTasksByLine(
  actor: Actor,
  note: { id: string; content: string },
): Promise<Map<number, { id: string; done: boolean; hasRemark: boolean; suggestion: TaskSuggestion | null }>> {
  const byLine = new Map((await listTasks(actor, { status: "all", noteId: note.id })).map((t) => [t.line, t]));
  const parsed = parseTasks(note.content);
  const out = new Map<number, { id: string; done: boolean; hasRemark: boolean; suggestion: TaskSuggestion | null }>();
  for (const p of parsed) {
    const t = byLine.get(p.line);
    if (t?.text === p.text) out.set(p.line, { id: t.id, done: p.done, hasRemark: t.hasRemark, suggestion: t.suggestion });
  }
  return out;
}

/** So viele Notizen stehen in der Schnelleingabe zur Wahl — ein Auswahlfeld mit Hunderten Einträgen hilft niemandem. */
const TARGET_NOTES_MAX = 50;

/**
 * Notizen eines Ortes zur Auswahl in der Schnelleingabe (neueste zuerst,
 * höchstens 50); `total` zählt alle wählbaren. Ohne Checklisten: Dort wäre die
 * neue Aufgabe gleich ausgeblendet (Einträge kommen dort über „+ Eintrag“ dazu).
 */
export async function listTaskTargetNotes(actor: Actor, place: { projectId: string; topicId: string | null }) {
  await requireContentRole(actor, place, "EDITOR");
  const where = { projectId: place.projectId, topicId: place.topicId, ...NOT_ARCHIVED_NOTE, ...NOT_CHECKLIST };
  const [notes, total] = await Promise.all([
    prisma.note.findMany({ where, orderBy: { updatedAt: "desc" }, take: TARGET_NOTES_MAX, select: { id: true, title: true } }),
    prisma.note.count({ where }),
  ]);
  return { notes, total };
}
