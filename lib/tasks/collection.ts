/**
 * Sammelseite „Aufgaben“ (/aufgaben): alle Aufgaben, die der Akteur lesen
 * darf, über Projekte und Topics hinweg — gefiltert, sortiert und
 * seitenweise aus dem Index (Tabelle Task).
 *
 * Rechte: Lesen über `readableWhereOfViews` (lib/access) direkt in der
 * Abfrage; ob eine Aufgabe abhakbar ist, folgt aus der wirksamen Rolle der
 * Sichten (lib/access, archivierte Projekte dort höchstens VIEWER). Das
 * Abhaken selbst prüft `setTaskDone` noch einmal.
 */
import type { Prisma } from "@/lib/generated/prisma/client";

import { atLeast, listVisibleProjects, readableWhereOfViews, type Actor, type MemberRole, type ProjectView } from "@/lib/access";
import { addDays, formatIsoDate, zonedDate } from "@/lib/dates/zone";
import { hiddenProjectIds } from "@/lib/navigation/hidden";
import { prisma } from "@/lib/prisma";

import type { TaskCollectionFilter } from "./collection-filter";
import { NEXT_DAYS } from "./groups";
import { TASK_ROW_INCLUDE, toTaskItems, type TaskItem } from "./service";

/** Aufgaben je Seite: genug zum Überblicken, klein genug für Handy und Server. */
export const TASK_PAGE_SIZE = 100;

/** Warum eine Aufgabe nicht abhakbar ist (für die gesperrte Checkbox). */
export type TaskLock = "archived" | "readonly" | null;

export type CollectionTask = TaskItem & { canEdit: boolean; lock: TaskLock };

export type CollectionProject = {
  id: string;
  slug: string;
  name: string;
  archived: boolean;
  hidden: boolean;
  topics: Array<{ id: string; slug: string; name: string }>;
};

export type TaskCollection = {
  items: CollectionTask[];
  /** Treffer über alle Seiten. */
  total: number;
  /** Davon offen und überfällig (für die Kopfzeile). */
  overdue: number;
  page: number;
  pages: number;
  /** Auswahl für den Projektfilter: alle sichtbaren Projekte samt Topics. */
  projects: CollectionProject[];
  /** Ausgelassene ausgeblendete bzw. archivierte Projekte (0 = nichts verborgen). */
  quietSkipped: number;
  /** Gewählter Ort ist unbekannt oder unsichtbar: Filter wirkt nicht, Hinweis statt Fehlerseite. */
  unknownPlace: boolean;
};

function roleAt(view: ProjectView, topicId: string | null): MemberRole {
  return topicId ? (view.topicRoles.get(topicId) ?? "NONE") : view.role;
}

function dueWhere(due: TaskCollectionFilter["due"], now: Date): Prisma.TaskWhereInput {
  // dueDate ist ein reines Datum (Kalendertag Europe/Berlin), gespeichert als UTC-Mitternacht.
  const today = zonedDate(now);
  const day = (offset: number) => new Date(`${formatIsoDate(addDays(today, offset))}T00:00:00.000Z`);
  switch (due) {
    case "overdue":
      return { done: false, dueDate: { lt: day(0) } };
    case "today":
      return { dueDate: day(0) };
    case "week":
      // Wie die Gruppen der Aufgabenliste: heute bis heute + 7, gleitend statt Kalenderwoche.
      return { dueDate: { gte: day(0), lte: day(NEXT_DAYS) } };
    case "none":
      return { dueDate: null };
    default:
      return {};
  }
}

/**
 * Eine Seite der Sammelseite. Ohne gewähltes Projekt fehlen, wie auf der
 * Übersicht, selbst ausgeblendete und archivierte Projekte — außer mit
 * `quiet`. Ein ausdrücklich gewähltes Projekt erscheint immer (auch
 * archiviert oder ausgeblendet), so bleibt alles erreichbar.
 */
export async function listTaskCollection(actor: Actor, filter: TaskCollectionFilter, now = new Date()): Promise<TaskCollection> {
  const [views, hidden] = await Promise.all([listVisibleProjects(actor), hiddenProjectIds(actor.userId)]);
  const projects: CollectionProject[] = views.map((v) => ({
    id: v.project.id,
    slug: v.project.slug,
    name: v.project.name,
    archived: v.archived,
    hidden: hidden.has(v.project.id),
    topics: v.topics.map((t) => ({ id: t.id, slug: t.slug, name: t.name })),
  }));
  const byId = new Map(views.map((v) => [v.project.id, v]));

  let unknownPlace = false;
  const place: Prisma.NoteWhereInput[] = [];
  const chosen = filter.project ? views.find((v) => v.project.slug === filter.project) : undefined;
  if (filter.project && !chosen) unknownPlace = true;
  if (chosen) {
    place.push({ projectId: chosen.project.id });
    if (filter.topic) {
      const topic = chosen.topics.find((t) => t.slug === filter.topic);
      if (topic) place.push({ topicId: topic.id });
      else unknownPlace = true;
    }
  }
  const quietIds = chosen || filter.quiet ? [] : views.filter((v) => v.archived || hidden.has(v.project.id)).map((v) => v.project.id);
  if (quietIds.length) place.push({ projectId: { notIn: quietIds } });
  // Unbekannter Ort: nichts zeigen statt still alles (man erwartet die Aufgaben genau dieses Orts).
  if (unknownPlace) return { items: [], total: 0, overdue: 0, page: 1, pages: 1, projects, quietSkipped: 0, unknownPlace };

  const where: Prisma.TaskWhereInput = {
    AND: [
      { note: { AND: [readableWhereOfViews(views) as Prisma.NoteWhereInput, ...place] } },
      filter.status === "open" ? { done: false } : filter.status === "done" ? { done: true } : {},
      filter.mine ? { assigneeIds: { has: actor.userId } } : {},
      dueWhere(filter.due, now),
    ],
  };
  // Fälligkeit: offene vor erledigten, darin überfällige zuerst (Datum aufsteigend), ohne Datum zuletzt.
  // Nach Projekt: zuerst Projektname (wie die Seitenleiste), darin dieselbe Reihenfolge.
  const byDue: Prisma.TaskOrderByWithRelationInput[] = [
    { done: "asc" },
    { dueDate: { sort: "asc", nulls: "last" } },
    { dueTime: { sort: "asc", nulls: "last" } },
    { noteId: "asc" },
    { position: "asc" },
    { id: "asc" },
  ];
  const orderBy: Prisma.TaskOrderByWithRelationInput[] =
    filter.group === "project" ? [{ note: { project: { name: "asc" } } }, { note: { projectId: "asc" } }, ...byDue] : byDue;

  const [total, overdue] = await Promise.all([
    prisma.task.count({ where }),
    filter.status === "done" ? Promise.resolve(0) : prisma.task.count({ where: { AND: [where, dueWhere("overdue", now)] } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / TASK_PAGE_SIZE));
  const page = Math.min(filter.page, pages);
  const rows = total === 0 ? [] : await prisma.task.findMany({ where, orderBy, skip: (page - 1) * TASK_PAGE_SIZE, take: TASK_PAGE_SIZE, include: TASK_ROW_INCLUDE });
  const items = (await toTaskItems(actor, rows)).map((t): CollectionTask => {
    const view = byId.get(t.projectId);
    const canEdit = view ? atLeast(roleAt(view, t.topicId), "EDITOR") : false;
    return { ...t, canEdit, lock: canEdit ? null : view?.archived ? "archived" : "readonly" };
  });

  return { items, total, overdue, page, pages, projects, quietSkipped: quietIds.length, unknownPlace };
}
