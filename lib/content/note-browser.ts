/**
 * Daten der Notizen-Ansicht `/notizen` (docs/komponenten/notizen.md):
 * Baum aller lesbaren Orte mit Zahl der Notizen und die Liste eines Orts mit
 * Auszug, offenen Aufgaben und Anhängen.
 *
 * Rechte ausschließlich über lib/access: Der Baum kommt aus
 * `listVisibleProjects` (nur sichtbare Projekte und Topics, „Direkt am
 * Projekt“ nur mit Projektrolle ≥ VIEWER), gezählt wird mit demselben Filter
 * wie überall (`readableWhereOfViews`) — Unlesbares zählt nie mit. Die Liste
 * eines Orts prüft `requireContentRole`, die Liste aller Orte filtert mit
 * den Listen aus `scopeOfViews` direkt in SQL.
 */
import { Prisma } from "@/lib/generated/prisma/client";

import { atLeast, listVisibleProjects, readableWhereOfViews, requireContentRole, scopeOfViews, type Actor, type ProjectView } from "@/lib/access";
import { hiddenProjectIds } from "@/lib/navigation/hidden";
import { prisma } from "@/lib/prisma";
import { projectColorOf, type ProjectColor } from "@/lib/projects/colors";
import { projectIconOf, type ProjectIcon } from "@/lib/projects/icons";
import { markdownToPlain } from "@/lib/rag/excerpt";
import { tagsOfSources, type SourceTagView } from "@/lib/tags/service";

import type { NoteSort } from "./note-browser-url";

export type NoteTreeTopic = { id: string; slug: string; name: string; count: number; canEdit: boolean };

export type NoteTreeProject = {
  id: string;
  slug: string;
  name: string;
  color: ProjectColor;
  icon: ProjectIcon | null;
  isPrivate: boolean;
  /** Notizen direkt am Projekt — null, wenn die Person dort nichts lesen darf (nur einzelne Topics). */
  direct: { count: number; canEdit: boolean } | null;
  topics: NoteTreeTopic[];
  /** Summe aller lesbaren Notizen des Projekts (für den eingeklappten Eintrag). */
  total: number;
  /** Darf Topics anlegen („+ Topic“; nie in archivierten Projekten). */
  canManage: boolean;
  /** Von der Person ausgeblendet: im Baum hinter „Ausgeblendete zeigen“. */
  hidden: boolean;
  /** Archiviert: Etikett, nur lesbar. */
  archived: boolean;
};

const key = (projectId: string, topicId: string | null) => `${projectId}:${topicId ?? ""}`;

/**
 * Baum für die erste Spalte: EINE Zählabfrage (`GROUP BY projectId,
 * topicId` über den Index `projectId, topicId`) für alle Orte, dazu die
 * Sichten aus `listVisibleProjects` (zwei Abfragen).
 */
export async function loadNoteTree(actor: Actor): Promise<NoteTreeProject[]> {
  const views = await listVisibleProjects(actor);
  const [counts, hidden] = await Promise.all([countReadableNotes(views), hiddenProjectIds(actor.userId)]);
  return buildNoteTree(views, counts, hidden);
}

/** Zahl lesbarer Notizen je Ort (Schlüssel `projectId:topicId`). */
export async function countReadableNotes(views: ProjectView[]): Promise<Map<string, number>> {
  if (views.length === 0) return new Map();
  const groups = await prisma.note.groupBy({
    by: ["projectId", "topicId"],
    where: readableWhereOfViews(views) as Prisma.NoteWhereInput,
    _count: { _all: true },
  });
  return new Map(groups.map((g) => [key(g.projectId, g.topicId), g._count._all]));
}

export function buildNoteTree(views: ProjectView[], counts: Map<string, number>, hidden: ReadonlySet<string> = new Set()): NoteTreeProject[] {
  return views.map((v) => {
    const direct = atLeast(v.role, "VIEWER") ? { count: counts.get(key(v.project.id, null)) ?? 0, canEdit: atLeast(v.role, "EDITOR") } : null;
    const topics = v.topics.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      count: counts.get(key(v.project.id, t.id)) ?? 0,
      canEdit: atLeast(v.topicRoles.get(t.id) ?? "NONE", "EDITOR"),
    }));
    return {
      id: v.project.id,
      slug: v.project.slug,
      name: v.project.name,
      color: projectColorOf(v.project),
      icon: projectIconOf(v.project),
      isPrivate: v.project.isPrivate,
      direct,
      topics,
      total: (direct?.count ?? 0) + topics.reduce((s, t) => s + t.count, 0),
      canManage: v.canChange,
      hidden: hidden.has(v.project.id),
      archived: v.archived,
    };
  });
}

export type NoteListItem = {
  id: string;
  title: string;
  updatedAt: Date;
  /** Zwei Zeilen Klartext aus dem Anfang der Notiz (Markdown bereinigt). */
  excerpt: string;
  openTasks: number;
  /** Als Checkliste geführt: offene Kästchen sind dann Checklistenpunkte, keine Aufgaben. */
  checklist: boolean;
  /** Eingebettete bzw. verlinkte Dateien (Verweise der Notiz auf Dateien). */
  attachments: number;
  /** Stichworte (lib/tags), nach Name. */
  tags: string[];
  projectId: string;
  topicId: string | null;
};

/** So viel vom Anfang der Notiz wird für den Auszug gelesen — nie der ganze Text. */
const HEAD_CHARS = 600;
const EXCERPT_CHARS = 180;

type Row = { id: string; title: string; updatedAt: Date; head: string; projectId: string; topicId: string | null; long: boolean; checklist: boolean };

export function noteExcerpt(head: string, truncated: boolean): string {
  const plain = markdownToPlain(head, { dropHeadings: true });
  if (plain.length > EXCERPT_CHARS) return `${plain.slice(0, EXCERPT_CHARS).replace(/\s+\S*$/, "")} …`;
  return truncated && plain ? `${plain} …` : plain;
}

const ORDER: Record<NoteSort, Prisma.Sql> = {
  geaendert: Prisma.sql`n."updatedAt" DESC, n."id"`,
  titel: Prisma.sql`lower(n."title"), n."id"`,
};

async function listRows(where: Prisma.Sql, sort: NoteSort, limit: number): Promise<{ items: NoteListItem[]; more: boolean }> {
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    SELECT n."id", n."title", n."updatedAt", n."projectId", n."topicId", n."checklist",
           LEFT(n."content", ${HEAD_CHARS}::int) AS head,
           length(n."content") > ${HEAD_CHARS}::int AS long
    FROM "Note" n
    WHERE ${where}
    ORDER BY ${ORDER[sort]}
    LIMIT ${limit + 1}::int
  `);
  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  const ids = page.map((r) => r.id);
  const [tasks, refs, tags] = ids.length
    ? await Promise.all([
        prisma.task.groupBy({ by: ["noteId"], where: { noteId: { in: ids }, done: false }, _count: { _all: true } }),
        prisma.noteReference.groupBy({ by: ["noteId"], where: { noteId: { in: ids }, targetType: "FILE" }, _count: { _all: true } }),
        // Die Zeilen sind über `where` schon auf Lesbares gefiltert.
        tagsOfSources("NOTE", ids),
      ])
    : [[], [], new Map<string, SourceTagView[]>()];
  const openTasks = new Map(tasks.map((t) => [t.noteId, t._count._all]));
  const attachments = new Map(refs.map((r) => [r.noteId, r._count._all]));
  return {
    more,
    items: page.map((r) => ({
      id: r.id,
      title: r.title,
      updatedAt: r.updatedAt,
      excerpt: noteExcerpt(r.head, r.long),
      openTasks: openTasks.get(r.id) ?? 0,
      checklist: r.checklist,
      attachments: attachments.get(r.id) ?? 0,
      tags: (tags.get(r.id) ?? []).map((t) => t.name),
      projectId: r.projectId,
      topicId: r.topicId,
    })),
  };
}

/** Notizen eines Orts (`topicId` null = direkt am Projekt); VIEWER, sonst NotFound. */
export async function listNotesAt(
  actor: Actor,
  place: { projectId: string; topicId: string | null },
  opts: { sort: NoteSort; limit: number },
): Promise<{ items: NoteListItem[]; more: boolean }> {
  await requireContentRole(actor, place, "VIEWER");
  const where = place.topicId
    ? Prisma.sql`n."projectId" = ${place.projectId} AND n."topicId" = ${place.topicId}`
    : Prisma.sql`n."projectId" = ${place.projectId} AND n."topicId" IS NULL`;
  return listRows(where, opts.sort, opts.limit);
}

/** Notizen aller lesbaren Orte (Liste ohne gewählten Ort), aus den Sichten des Baums. */
export async function listReadableNotes(views: ProjectView[], opts: { sort: NoteSort; limit: number }): Promise<{ items: NoteListItem[]; more: boolean }> {
  const s = scopeOfViews(views);
  if (s.projectIds.length === 0 && s.topicIds.length === 0) return { items: [], more: false };
  // Dieselbe Bedeutung wie readableWhere; leere Listen als leeres Array (ANY('{}') ist immer falsch).
  const where = Prisma.sql`(
    (n."projectId" = ANY(${s.projectIds}::text[]) AND (n."topicId" IS NULL OR NOT (n."topicId" = ANY(${s.hiddenTopicIds}::text[]))))
    OR n."topicId" = ANY(${s.topicIds}::text[])
  )`;
  return listRows(where, opts.sort, opts.limit);
}
