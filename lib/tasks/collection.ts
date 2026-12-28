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
import { ACTIVE_TOPIC_WHERE } from "@/lib/content/archive-filter";
import { noteHref } from "@/lib/content/links";
import { addDays, formatIsoDate, zonedDate } from "@/lib/dates/zone";
import { hiddenProjectIds } from "@/lib/navigation/hidden";
import { LIST_PAGE_SIZE, readPage, type ListPage } from "@/lib/pages";
import { prisma } from "@/lib/prisma";

import type { TaskCollectionFilter } from "./collection-filter";
import { NEXT_DAYS } from "./groups";
import { NOT_ARCHIVED_NOTE, NOT_CHECKLIST, OPEN_SUGGESTION, TASK_ORDER, TASK_ROW_INCLUDE, toTaskItems, type TaskItem } from "./service";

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

export type TaskCollection = ListPage<CollectionTask> & {
  /** Davon offen und überfällig (für die Kopfzeile). */
  overdue: number;
  /** Auswahl für den Projektfilter: alle sichtbaren Projekte samt Topics. */
  projects: CollectionProject[];
  /** Ausgelassene ausgeblendete bzw. archivierte Projekte (0 = nichts verborgen). */
  quietSkipped: number;
  /** Gewählter Ort ist unbekannt oder unsichtbar: Filter wirkt nicht, Hinweis statt Fehlerseite. */
  unknownPlace: boolean;
  /** Offene Aufgaben mit unmarkiertem Datum am gewählten Ort (Filter „Vorschläge“). */
  suggestionCount: number;
  /** Ohne `checklists`: so viele passende Einträge aus Checklisten sind ausgeblendet. */
  checklistHidden: number;
  /**
   * Notizen mit vielen offenen Kästchen ohne Datum, die (noch) keine
   * Checkliste sind — Anlass für den Hinweis „Als Checkliste führen?“.
   * Nur ein Hinweis; umgestellt wird nie automatisch.
   */
  checklistCandidates: Array<{ noteId: string; title: string; href: string; open: number }>;
};

/** Ab so vielen offenen Kästchen ohne Datum in einer Notiz schlägt die Sammelseite „Als Checkliste führen?“ vor. */
export const CHECKLIST_HINT_MIN = 15;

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
  // Archivierte Topics (Regel 7a) wie archivierte Projekte: fehlen, außer das Topic ist gewählt oder „still“ eingeschlossen.
  if (!filter.topic && !filter.quiet) place.push(ACTIVE_TOPIC_WHERE as Prisma.NoteWhereInput);
  // Einzeln archivierte Notizen (Regel 7b) erscheinen hier nie.
  place.push(NOT_ARCHIVED_NOTE);
  // Unbekannter Ort: nichts zeigen statt still alles (man erwartet die Aufgaben genau dieses Orts).
  if (unknownPlace) return { items: [], total: 0, overdue: 0, page: 1, pages: 1, size: LIST_PAGE_SIZE, projects, quietSkipped: 0, unknownPlace, suggestionCount: 0, checklistHidden: 0, checklistCandidates: [] };

  const readablePlace: Prisma.NoteWhereInput[] = [readableWhereOfViews(views) as Prisma.NoteWhereInput, ...place];
  const rest: Prisma.TaskWhereInput[] = [
    filter.status === "open" ? { done: false } : filter.status === "done" ? { done: true } : {},
    filter.mine ? { assigneeIds: { has: actor.userId } } : {},
    dueWhere(filter.due, now),
    filter.suggestions ? OPEN_SUGGESTION : {},
  ];
  const where: Prisma.TaskWhereInput = {
    AND: [{ note: { AND: [...readablePlace, ...(filter.checklists ? [] : [NOT_CHECKLIST])] } }, ...rest],
  };
  // Fälligkeit: offene vor erledigten, darin überfällige zuerst (Datum aufsteigend), ohne Datum zuletzt.
  // Nach Projekt: zuerst Projektname (wie die Seitenleiste), darin dieselbe Reihenfolge.
  const byDue: Prisma.TaskOrderByWithRelationInput[] = filter.suggestions
    ? [{ suggestDate: "asc" }, { suggestTime: { sort: "asc", nulls: "last" } }, ...TASK_ORDER]
    : [...TASK_ORDER];
  const orderBy: Prisma.TaskOrderByWithRelationInput[] =
    filter.group === "project" ? [{ note: { project: { name: "asc" } } }, { note: { projectId: "asc" } }, ...byDue] : byDue;

  const [list, overdue, checklistHidden, suggestionCount, candidates] = await Promise.all([
    readPage(filter.page, LIST_PAGE_SIZE, async (w) => {
      const [total, rows] = await Promise.all([prisma.task.count({ where }), prisma.task.findMany({ where, orderBy, ...w, include: TASK_ROW_INCLUDE })]);
      return { items: rows, total };
    }),
    filter.status === "done" ? Promise.resolve(0) : prisma.task.count({ where: { AND: [where, dueWhere("overdue", now)] } }),
    filter.checklists ? Promise.resolve(0) : prisma.task.count({ where: { AND: [{ note: { AND: [...readablePlace, { checklist: true }] } }, ...rest] } }),
    prisma.task.count({
      where: {
        AND: [
          { note: { AND: [...readablePlace, ...(filter.checklists ? [] : [NOT_CHECKLIST])] } },
          filter.mine ? { assigneeIds: { has: actor.userId } } : {},
          OPEN_SUGGESTION,
        ],
      },
    }),
    // Hinweis nur in der Grundansicht offener Aufgaben (dort fällt die Flut auf).
    filter.status === "open" && !filter.checklists && !filter.suggestions
      ? prisma.task.groupBy({
          by: ["noteId"],
          where: { done: false, dueDate: null, suggestDate: null, note: { AND: [...readablePlace, NOT_CHECKLIST] } },
          _count: { _all: true },
          having: { noteId: { _count: { gte: CHECKLIST_HINT_MIN } } },
          orderBy: { _count: { noteId: "desc" } },
          take: 3,
        })
      : Promise.resolve([]),
  ]);
  const items = (await toTaskItems(actor, list.items)).map((t): CollectionTask => {
    const view = byId.get(t.projectId);
    const canEdit = view ? atLeast(roleAt(view, t.topicId), "EDITOR") : false;
    const archived = view?.archived === true || (t.topicId !== null && view?.archivedTopicIds.has(t.topicId) === true);
    return { ...t, canEdit, lock: canEdit ? null : archived ? "archived" : "readonly" };
  });

  const candidateNotes = candidates.length
    ? await prisma.note.findMany({
        where: { id: { in: candidates.map((c) => c.noteId) } },
        select: { id: true, title: true, project: { select: { slug: true } }, topic: { select: { slug: true } } },
      })
    : [];
  const checklistCandidates = candidates.flatMap((c) => {
    const n = candidateNotes.find((x) => x.id === c.noteId);
    return n ? [{ noteId: n.id, title: n.title, href: noteHref({ projectSlug: n.project.slug, topicSlug: n.topic?.slug ?? null }, n.id), open: c._count._all }] : [];
  });

  return { ...list, items, overdue, projects, quietSkipped: quietIds.length, unknownPlace, suggestionCount, checklistHidden, checklistCandidates };
}
