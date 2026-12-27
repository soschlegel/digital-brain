/**
 * Verknüpfungen einer Aufgabe mit Projekten und Topics (Tabelle
 * TaskPlaceLink) — Dienste mit Akteur.
 * Beschreibung: docs/komponenten/aufgaben.md#verknüpfte-projekte.
 *
 * Wie die Anmerkungen liegen sie neben der Notiz und ändern weder Text noch
 * Version. Zwei Orte zählen: Den der Aufgabe (ihre Notiz) muss man bearbeiten
 * dürfen, den verknüpften lesen. Wer die Aufgabe sieht, das Ziel aber nicht
 * lesen darf, erfährt nur, DASS es solche Verknüpfungen gibt (`notShared`) —
 * nie Name, Id oder Aussehen des Ziels. Umgekehrt zeigt das Ziel nur Aufgaben,
 * die man lesen darf, und verschweigt die übrigen ganz.
 */
import { z } from "zod";

import { atLeast, listVisibleProjects, readablePlaceOfViews, readableWhereOfViews, requireContentRole, type Actor, type ProjectView } from "@/lib/access";
import { contentBase } from "@/lib/content/links";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import type { Prisma } from "@/lib/generated/prisma/client";
import { LIST_PAGE_SIZE } from "@/lib/pages";
import { prisma } from "@/lib/prisma";
import { projectColorOf, type ProjectColor } from "@/lib/projects/colors";
import { projectIconOf, type ProjectIcon } from "@/lib/projects/icons";

import { lockNote, publishNote, recordBeside, requireWritableNote } from "./beside-note";
import type { TaskLock } from "./collection";
import { publishTaskLinked } from "./events";
import { normalizeTaskText } from "./parse";
import { TASK_ORDER, TASK_ROW_INCLUDE, toTaskItems, type TaskItem } from "./service";
import { attachOrphanPlaceLinks } from "./sync";

const id = z.string().min(1).max(100);

export const linkTargetInput = z.object({ projectId: id, topicId: id.nullable() });
export type LinkTarget = z.output<typeof linkTargetInput>;

/** Ein lesbares Ziel. */
export type LinkedPlace = LinkTarget & {
  projectName: string;
  topicName: string | null;
  href: string;
  color: ProjectColor;
  icon: ProjectIcon | null;
  archived: boolean;
};

/** Ziele einer Aufgabe aus Sicht des Akteurs; `notShared` zählt die, die er nicht lesen darf. */
export type PlaceLinks = { places: LinkedPlace[]; notShared: number };

const NONE: PlaceLinks = { places: [], notShared: 0 };

function toPlaceLinks(views: readonly ProjectView[], targets: readonly LinkTarget[]): PlaceLinks {
  const places: LinkedPlace[] = [];
  let notShared = 0;
  for (const t of targets) {
    const found = readablePlaceOfViews(views, t);
    if (!found) {
      notShared++;
      continue;
    }
    const { view, topic } = found;
    places.push({
      projectId: view.project.id,
      topicId: topic?.id ?? null,
      projectName: view.project.name,
      topicName: topic?.name ?? null,
      href: contentBase({ projectSlug: view.project.slug, topicSlug: topic?.slug ?? null }),
      color: projectColorOf(view.project),
      icon: projectIconOf(view.project),
      archived: view.archived || (topic?.archivedAt ?? null) !== null,
    });
  }
  // Nach Name, nicht nach Anlage: Die Reihenfolge soll nichts über die nicht freigegebenen verraten.
  places.sort((a, b) => a.projectName.localeCompare(b.projectName, "de") || (a.topicName ?? "").localeCompare(b.topicName ?? "", "de"));
  return { places, notShared };
}

/** Verknüpfungen zu Aufgaben (Id der Aufgabe → Ziele), nur für Aufgaben an lesbaren Orten; ohne Verknüpfung kein Eintrag. */
export async function listPlaceLinksOfTasks(actor: Actor, taskIds: readonly string[]): Promise<Map<string, PlaceLinks>> {
  if (taskIds.length === 0) return new Map();
  const views = await listVisibleProjects(actor);
  const rows = await prisma.taskPlaceLink.findMany({
    where: { taskId: { in: [...taskIds] }, note: readableWhereOfViews(views) as Prisma.NoteWhereInput },
    select: { taskId: true, projectId: true, topicId: true },
  });
  const byTask = Map.groupBy(rows, (r) => r.taskId!);
  return new Map([...byTask].map(([taskId, targets]) => [taskId, toPlaceLinks(views, targets)]));
}

/** Verknüpfungen einer Aufgabe; unsichtbare oder unbekannte Aufgabe → leer (die Aufgabe selbst prüft `getTaskDetail`). */
export async function getTaskPlaceLinks(actor: Actor, taskId: string): Promise<PlaceLinks> {
  return (await listPlaceLinksOfTasks(actor, [id.parse(taskId)])).get(taskId) ?? NONE;
}

/** Leserecht am Ziel. Unbekannt und unlesbar melden dasselbe, damit eine Id nichts verrät. */
async function requireReadableTarget(actor: Actor, target: LinkTarget): Promise<void> {
  try {
    await requireContentRole(actor, target, "VIEWER");
  } catch (err) {
    if (err instanceof NotFoundError) throw new NotFoundError("Projekt oder Topic nicht gefunden.");
    throw err;
  }
}

/**
 * Verknüpft die Aufgabe mit dem Ziel bzw. löst die Verknüpfung. EDITOR an der
 * Notiz der Aufgabe (nicht im Archiv) und Leserecht am Ziel. Das Ziel selbst
 * ändert sich nicht, es darf deshalb archiviert sein. Schon so → `changed: false`.
 */
export async function setTaskPlaceLink(actor: Actor, taskId: string, rawTarget: LinkTarget, linked: boolean): Promise<{ changed: boolean; noteId: string }> {
  const target = linkTargetInput.parse(rawTarget);
  const found = await prisma.task.findUnique({ where: { id: id.parse(taskId) }, select: { noteId: true } });
  if (!found) throw new NotFoundError("Die Aufgabe gibt es nicht mehr — ihre Zeile wurde in der Notiz entfernt oder ganz neu geschrieben.");
  const checked = await requireWritableNote(actor, found.noteId);
  await requireReadableTarget(actor, target);
  return prisma.$transaction(async (tx) => {
    // Unter der Sperre der Notiz: Der Abgleich kann die Aufgabe nicht gleichzeitig entfernen, und zwei gleiche Aufträge laufen nacheinander.
    const note = await lockNote(tx, checked);
    const task = await tx.task.findUnique({ where: { id: taskId }, select: { id: true, text: true } });
    if (!task) throw new ConflictError("Die Aufgabe wurde inzwischen in der Notiz entfernt oder ganz neu geschrieben.");
    const current = await tx.taskPlaceLink.findFirst({ where: { taskId: task.id, ...target }, select: { id: true } });
    if (Boolean(current) === linked) return { changed: false, noteId: note.id };
    const link = current
      ? await tx.taskPlaceLink.delete({ where: { id: current.id }, select: { id: true } })
      : await tx.taskPlaceLink.create({ data: { noteId: note.id, taskId: task.id, taskText: task.text, ...target }, select: { id: true } });
    await recordBeside(tx, actor, note, {
      action: linked ? "task.link" : "task.unlink",
      entityType: "TaskPlaceLink",
      entityId: link.id,
      details: { text: task.text, taskId: task.id, targetProjectId: target.projectId, targetTopicId: target.topicId },
    });
    await publishTaskLinked(tx, note, [target]);
    return { changed: true, noteId: note.id };
  });
}

export type LinkingTask = TaskItem & { canEdit: boolean; lock: TaskLock };

/**
 * Rückverweis: Aufgaben, die mit genau diesem Projekt (`topicId` null) bzw.
 * Topic verknüpft sind — nur lesbare, offene zuerst, auch erledigte und solche
 * aus Checklisten und archivierten Notizen (dort gesperrt). `total` zählt
 * ebenfalls nur lesbare. Ohne Leserecht am Ziel leer.
 */
export async function listTasksLinkedTo(actor: Actor, rawTarget: LinkTarget, limit = LIST_PAGE_SIZE): Promise<{ items: LinkingTask[]; total: number }> {
  const target = linkTargetInput.parse(rawTarget);
  const views = await listVisibleProjects(actor);
  if (!readablePlaceOfViews(views, target)) return { items: [], total: 0 };
  const where: Prisma.TaskWhereInput = { placeLinks: { some: target }, note: readableWhereOfViews(views) as Prisma.NoteWhereInput };
  const include = { ...TASK_ROW_INCLUDE, note: { select: { ...TASK_ROW_INCLUDE.note.select, archivedAt: true } } } as const satisfies Prisma.TaskInclude;
  const [rows, total] = await Promise.all([
    prisma.task.findMany({ where, orderBy: [...TASK_ORDER], take: limit, include }),
    prisma.task.count({ where }),
  ]);
  const items = (await toTaskItems(actor, rows)).map((t, i): LinkingTask => {
    const view = views.find((v) => v.project.id === t.projectId);
    const role = view ? (t.topicId ? view.topicRoles.get(t.topicId) : view.role) : undefined;
    const archived = rows[i].note.archivedAt !== null || view?.archived === true || (t.topicId !== null && view?.archivedTopicIds.has(t.topicId) === true);
    const canEdit = !archived && atLeast(role ?? "NONE", "EDITOR");
    return { ...t, canEdit, lock: canEdit ? null : archived ? "archived" : "readonly" };
  });
  return { items, total };
}

/** Verknüpfungen einer verschwundenen Aufgabenzeile, zusammengefasst nach ihrem Wortlaut. */
export type OrphanPlaceLinks = PlaceLinks & { taskText: string };

/** Verwaiste Verknüpfungen einer Notiz (ihre Aufgabenzeile gibt es nicht mehr), älteste zuerst. Leserecht genügt. */
export async function listOrphanPlaceLinks(actor: Actor, noteId: string): Promise<OrphanPlaceLinks[]> {
  const note = await prisma.note.findUnique({ where: { id: id.parse(noteId) }, select: { projectId: true, topicId: true } });
  if (!note) throw new NotFoundError("Notiz nicht gefunden.");
  await requireContentRole(actor, note, "VIEWER");
  const rows = await prisma.taskPlaceLink.findMany({
    where: { noteId, taskId: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { taskText: true, projectId: true, topicId: true },
  });
  if (rows.length === 0) return [];
  const views = await listVisibleProjects(actor);
  // Hingen mehrere gleichlautende Zeilen am selben Ziel, steht es hier einmal.
  const distinct = (group: readonly LinkTarget[]) => [...new Map(group.map((t) => [`${t.projectId}/${t.topicId ?? ""}`, t])).values()];
  return [...Map.groupBy(rows, (r) => normalizeTaskText(r.taskText)).values()].map((group) => ({ taskText: group[0].taskText, ...toPlaceLinks(views, distinct(group)) }));
}

const orphanText = z.string().min(1).max(100_000);

/**
 * Verwaiste Verknüpfungen mit diesem Wortlaut einer Aufgabe derselben Notiz
 * zuordnen. Schreibrecht an der Notiz genügt: Es ändert sich nur, an welcher
 * Zeile sie hängen, auch nicht freigegebene ziehen so mit.
 */
export async function assignOrphanPlaceLinks(actor: Actor, noteId: string, taskText: string, taskId: string): Promise<void> {
  const [text, targetTask] = [orphanText.parse(taskText), id.parse(taskId)];
  const checked = await requireWritableNote(actor, id.parse(noteId));
  await prisma.$transaction(async (tx) => {
    const note = await lockNote(tx, checked);
    const task = await tx.task.findUnique({ where: { id: targetTask }, select: { id: true, noteId: true, text: true } });
    // Fremde Notiz wie „gibt es nicht“: keine Auskunft über Aufgaben anderer Orte.
    if (!task || task.noteId !== note.id) throw new ValidationError("Die Aufgabe gibt es in dieser Notiz nicht (mehr).");
    if ((await attachOrphanPlaceLinks(tx, note, text, task, { actor, automatic: false })) === 0) throw new ConflictError("Diese Verknüpfungen sind inzwischen zugeordnet oder gelöscht. Bitte neu laden.");
    await publishNote(tx, note);
  });
}

/** Verwaiste Verknüpfungen mit diesem Wortlaut löschen — nur die, deren Ziel man lesen darf (wie das Entfernen an der Aufgabe). */
export async function deleteOrphanPlaceLinks(actor: Actor, noteId: string, taskText: string): Promise<void> {
  const norm = normalizeTaskText(orphanText.parse(taskText));
  const checked = await requireWritableNote(actor, id.parse(noteId));
  const views = await listVisibleProjects(actor);
  await prisma.$transaction(async (tx) => {
    const note = await lockNote(tx, checked);
    const rows = await tx.taskPlaceLink.findMany({ where: { noteId: note.id, taskId: null } });
    for (const row of rows) {
      if (normalizeTaskText(row.taskText) !== norm || !readablePlaceOfViews(views, row)) continue;
      await tx.taskPlaceLink.delete({ where: { id: row.id } });
      await recordBeside(tx, actor, note, {
        action: "task.unlink",
        entityType: "TaskPlaceLink",
        entityId: row.id,
        details: { text: row.taskText, targetProjectId: row.projectId, targetTopicId: row.topicId },
      });
      await publishTaskLinked(tx, note, [row]);
    }
  });
}
