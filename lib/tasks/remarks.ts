/**
 * Anmerkungen zu Aufgaben (Tabelle TaskRemark) — Dienste mit Akteur.
 * Beschreibung: docs/komponenten/aufgaben.md#anmerkungen.
 *
 * Die Aufgabe selbst bleibt eine Zeile der Notiz; die Anmerkung liegt
 * daneben und ändert weder Notiztext noch Notizversion. Ort, Rechte und
 * Archiv kommen über die Notiz (lib/access). Geschrieben wird unter der
 * Zeilensperre der Notiz: So kann der Aufgaben-Abgleich (lib/tasks/sync.ts,
 * läuft beim Speichern unter derselben Sperre) die Aufgabe nicht
 * gleichzeitig entfernen.
 */
import type { TaskRemark } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { atLeast, readableWhere, requireContentRole, requireEntryRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { syncRemarkReferences } from "@/lib/content/references";
import { ArchivedEntryError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";
import { requestIndex } from "@/lib/rag/indexing";
import { publish } from "@/lib/realtime/events";

import type { TaskLock } from "./collection";
import { TASK_ROW_INCLUDE, toTaskItems, type TaskItem } from "./service";

/** Länge einer Anmerkung: reicht für ausführliche Doku, hält Listen (MCP) und Index handhabbar. */
export const TASK_REMARK_MAX = 100_000;

const id = z.string().min(1).max(100);

export type TaskRemarkView = {
  id: string;
  content: string;
  version: number;
  updatedAt: Date;
  updatedBy: { email: string; name: string | null } | null;
};

export type TaskDetail = {
  task: TaskItem;
  remark: TaskRemarkView | null;
  canEdit: boolean;
  /** Warum nicht bearbeitbar (wie auf der Sammelseite). */
  lock: TaskLock;
};

const NOTE_SELECT = { id: true, projectId: true, topicId: true, archivedAt: true, version: true } as const;

/** Aufgabe samt Anmerkung (Leserecht an der Notiz). Fehlendes und Unsichtbares → NotFoundError. */
export async function getTaskDetail(actor: Actor, taskId: string): Promise<TaskDetail> {
  const row = await prisma.task.findUnique({
    where: { id: id.parse(taskId) },
    include: {
      note: {
        select: {
          ...TASK_ROW_INCLUDE.note.select,
          archivedAt: true,
          project: { select: { slug: true, name: true, archivedAt: true } },
          topic: { select: { slug: true, name: true, archivedAt: true } },
        },
      },
      remark: { select: { id: true, content: true, version: true, updatedAt: true, updatedBy: { select: { email: true, name: true } } } },
    },
  });
  if (!row) throw new NotFoundError("Aufgabe nicht gefunden.");
  const role = await requireContentRole(actor, { projectId: row.note.projectId, topicId: row.note.topicId }, "VIEWER");
  const [task] = await toTaskItems(actor, [row]);
  const archived = row.note.archivedAt !== null || row.note.project.archivedAt !== null || (row.note.topic?.archivedAt ?? null) !== null;
  const canEdit = atLeast(role, "EDITOR") && !archived;
  return { task, remark: row.remark, canEdit, lock: canEdit ? null : archived ? "archived" : "readonly" };
}

/** Anmerkungen zu Aufgaben (Id der Aufgabe → Anmerkung), nur an lesbaren Orten. */
export async function listRemarksOfTasks(actor: Actor, taskIds: readonly string[]): Promise<Map<string, { content: string; version: number }>> {
  if (taskIds.length === 0) return new Map();
  const rows = await prisma.taskRemark.findMany({
    where: { taskId: { in: [...taskIds] }, note: await readableWhere(actor) },
    select: { taskId: true, content: true, version: true },
  });
  return new Map(rows.map((r) => [r.taskId!, { content: r.content, version: r.version }]));
}

export const saveTaskRemarkInput = z.object({
  content: z
    .string()
    .transform((s) => s.replace(/\r\n?/g, "\n"))
    .refine((s) => s.length <= TASK_REMARK_MAX, `Anmerkung ist zu lang (höchstens ${TASK_REMARK_MAX.toLocaleString("de-DE")} Zeichen).`),
  /** Version, auf der die Änderung beruht; 0 = es gab noch keine Anmerkung. */
  baseVersion: z.number().int().min(0),
  /**
   * Anmerkung, auf der die Änderung beruht (Oberfläche). Fängt den Fall ab,
   * dass sie inzwischen geleert und neu angelegt wurde — die Zählung beginnt
   * dann wieder bei 1.
   */
  remarkId: id.nullish(),
});
export type SaveTaskRemarkInput = z.input<typeof saveTaskRemarkInput>;

export type SaveTaskRemarkResult = {
  noteId: string;
  /** null = keine Anmerkung (mehr). */
  remark: { id: string; version: number } | null;
  changed: boolean;
};

const CONFLICT = "Die Anmerkung wurde inzwischen geändert. Bitte neu laden und die Änderung erneut vornehmen.";

/** Schreibrecht an der Notiz samt Archiv (Projekt, Topic, Notiz) — vor der Transaktion wie in saveNote. */
async function requireWritableNote(actor: Actor, noteId: string) {
  const note = await prisma.note.findUnique({ where: { id: noteId }, select: NOTE_SELECT });
  if (!note) throw new NotFoundError("Notiz nicht gefunden.");
  await requireEntryRole(actor, note, "EDITOR");
  return note;
}

/** Notiz sperren; der geprüfte Stand (Ort, nicht archiviert) muss unter der Sperre noch gelten. */
async function lockNote(tx: Db, checked: { id: string; projectId: string; topicId: string | null }) {
  await tx.$executeRaw`SELECT 1 FROM "Note" WHERE "id" = ${checked.id} FOR UPDATE`;
  const note = await tx.note.findUnique({ where: { id: checked.id }, select: NOTE_SELECT });
  if (!note) throw new NotFoundError("Notiz nicht gefunden.");
  if (note.archivedAt) throw new ArchivedEntryError();
  if (note.projectId !== checked.projectId || note.topicId !== checked.topicId) throw new ConflictError("Die Notiz wurde inzwischen verschoben. Bitte neu laden.");
  return note;
}

type LockedNote = Awaited<ReturnType<typeof lockNote>>;

/** AuditLog und Ereignis: `note.updated` mit unveränderter Version lässt Listen und Detailseiten neu laden, der Editor ignoriert sie. */
async function record(tx: Db, actor: Actor, note: LockedNote, action: string, remark: Pick<TaskRemark, "id" | "taskText">, details: Record<string, string | number | null> = {}) {
  await audit(
    {
      actor,
      action,
      entityType: "TaskRemark",
      entityId: remark.id,
      projectId: note.projectId,
      topicId: note.topicId,
      details: { noteId: note.id, text: remark.taskText, ...details },
    },
    tx,
  );
  await publish("note.updated", { noteId: note.id, projectId: note.projectId, topicId: note.topicId, version: note.version }, tx);
}

/**
 * Anmerkung anlegen, ändern oder (leerer Inhalt) löschen. EDITOR an der
 * Notiz, nicht im Archiv. Veraltete `baseVersion` → ConflictError.
 */
export async function saveTaskRemark(actor: Actor, taskId: string, raw: SaveTaskRemarkInput): Promise<SaveTaskRemarkResult> {
  const input = saveTaskRemarkInput.parse(raw);
  const found = await prisma.task.findUnique({ where: { id: id.parse(taskId) }, select: { noteId: true } });
  if (!found) throw new NotFoundError("Die Aufgabe gibt es nicht mehr — ihre Zeile wurde in der Notiz entfernt oder ganz neu geschrieben.");
  const checked = await requireWritableNote(actor, found.noteId);
  const result = await prisma.$transaction(async (tx): Promise<SaveTaskRemarkResult> => {
    const note = await lockNote(tx, checked);
    const task = await tx.task.findUnique({ where: { id: taskId }, select: { id: true, text: true, remark: true } });
    if (!task) throw new ConflictError("Die Aufgabe wurde inzwischen in der Notiz entfernt oder ganz neu geschrieben.");
    const current = task.remark;
    // Zweiter Versuch, nachdem nur die Antwort verloren ging: Genau dieser Text steht schon da — kein Konflikt.
    if (current && current.content === input.content && (!input.remarkId || input.remarkId === current.id)) return { noteId: note.id, remark: { id: current.id, version: current.version }, changed: false };
    if ((current?.version ?? 0) !== input.baseVersion || (input.remarkId && input.remarkId !== current?.id)) throw new ConflictError(CONFLICT);

    if (input.content.trim() === "") {
      if (!current) return { noteId: note.id, remark: null, changed: false };
      await tx.taskRemark.delete({ where: { id: current.id } });
      await record(tx, actor, note, "task.remark_delete", current, { taskId: task.id });
      return { noteId: note.id, remark: null, changed: true };
    }
    const saved = current
      ? await tx.taskRemark.update({
          where: { id: current.id },
          data: { content: input.content, version: current.version + 1, updatedById: actor.userId, updatedAt: new Date() },
        })
      : await tx.taskRemark.create({
          data: { noteId: note.id, taskId: task.id, taskText: task.text, content: input.content, createdById: actor.userId, updatedById: actor.userId },
        });
    await syncRemarkReferences(tx, saved);
    await record(tx, actor, note, "task.remark", saved, { taskId: task.id, version: saved.version });
    return { noteId: note.id, remark: { id: saved.id, version: saved.version }, changed: true };
  });
  if (result.changed) await requestIndex("NOTE", result.noteId);
  return result;
}

export type OrphanRemark = { id: string; taskText: string; content: string; version: number; updatedAt: Date };

/** Verwaiste Anmerkungen einer Notiz (ihre Aufgabenzeile gibt es nicht mehr), älteste zuerst. Leserecht genügt. */
export async function listOrphanRemarks(actor: Actor, noteId: string): Promise<OrphanRemark[]> {
  const note = await prisma.note.findUnique({ where: { id: id.parse(noteId) }, select: { projectId: true, topicId: true } });
  if (!note) throw new NotFoundError("Notiz nicht gefunden.");
  await requireContentRole(actor, note, "VIEWER");
  return prisma.taskRemark.findMany({
    where: { noteId, taskId: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, taskText: true, content: true, version: true, updatedAt: true },
  });
}

/** Verwaiste Anmerkung unter der Sperre ihrer Notiz laden; inzwischen zugeordnet → ConflictError. */
async function withOrphan<T>(actor: Actor, remarkId: string, fn: (tx: Db, note: LockedNote, remark: TaskRemark) => Promise<T>): Promise<T> {
  const found = await prisma.taskRemark.findUnique({ where: { id: id.parse(remarkId) }, select: { noteId: true } });
  if (!found) throw new NotFoundError("Anmerkung nicht gefunden.");
  const checked = await requireWritableNote(actor, found.noteId);
  const result = await prisma.$transaction(async (tx) => {
    const note = await lockNote(tx, checked);
    const remark = await tx.taskRemark.findUnique({ where: { id: remarkId } });
    if (!remark) throw new NotFoundError("Anmerkung nicht gefunden.");
    if (remark.taskId !== null) throw new ConflictError("Die Anmerkung gehört inzwischen zu einer Aufgabe. Bitte neu laden.");
    return fn(tx, note, remark);
  });
  await requestIndex("NOTE", found.noteId);
  return result;
}

/** Verwaiste Anmerkung einer Aufgabe derselben Notiz zuordnen, die noch keine hat. */
export async function assignOrphanRemark(actor: Actor, remarkId: string, taskId: string): Promise<void> {
  const target = id.parse(taskId);
  await withOrphan(actor, remarkId, async (tx, note, remark) => {
    const task = await tx.task.findUnique({ where: { id: target }, select: { id: true, noteId: true, text: true, remark: { select: { id: true } } } });
    // Fremde Notiz wie „gibt es nicht“: keine Auskunft über Aufgaben anderer Orte.
    if (!task || task.noteId !== note.id) throw new ValidationError("Die Aufgabe gibt es in dieser Notiz nicht (mehr).");
    if (task.remark) throw new ConflictError("Die Aufgabe hat schon eine Anmerkung.");
    await tx.taskRemark.update({ where: { id: remark.id }, data: { taskId: task.id, taskText: task.text } });
    await record(tx, actor, note, "task.remark_assign", { id: remark.id, taskText: task.text }, { taskId: task.id, previousText: remark.taskText });
  });
}

/** Verwaiste Anmerkung endgültig löschen (die einer Aufgabe löscht leeres Speichern). */
export async function deleteOrphanRemark(actor: Actor, remarkId: string): Promise<void> {
  await withOrphan(actor, remarkId, async (tx, note, remark) => {
    await tx.taskRemark.delete({ where: { id: remark.id } });
    await record(tx, actor, note, "task.remark_delete", remark);
  });
}
