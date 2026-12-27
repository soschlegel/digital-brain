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
import { isInboxPlace } from "@/lib/inbox/service";
import { hiddenProjectIds } from "@/lib/navigation/hidden";
import { readPage, type ListPage, type PageWindow } from "@/lib/pages";
import { prisma } from "@/lib/prisma";
import { projectColorOf, type ProjectColor } from "@/lib/projects/colors";
import { projectIconOf, type ProjectIcon } from "@/lib/projects/icons";
import { markdownToPlain } from "@/lib/rag/excerpt";
import { tagsOfSources, type SourceTagView } from "@/lib/tags/service";

import { NOTE_PAGE_SIZE, type NoteSort } from "./note-browser-url";

export type NoteTreeTopic = {
  id: string;
  slug: string;
  name: string;
  count: number;
  canEdit: boolean;
  /** Topic archiviert (Regel 7a): steht im Baum hinter „Archivierte Topics“. */
  archived: boolean;
  /** Einzeln archivierte Notizen an diesem Ort (Zugang „Archiv (n)“). */
  archivedCount: number;
};

export type NoteTreeProject = {
  id: string;
  slug: string;
  name: string;
  color: ProjectColor;
  icon: ProjectIcon | null;
  isPrivate: boolean;
  /** Notizen direkt am Projekt — null, wenn die Person dort nichts lesen darf (nur einzelne Topics). */
  direct: { count: number; canEdit: boolean; archivedCount: number } | null;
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
  const [counts, archivedCounts, hidden] = await Promise.all([countReadableNotes(views), countReadableNotes(views, { archived: true }), hiddenProjectIds(actor.userId)]);
  return buildNoteTree(views, counts, hidden, archivedCounts);
}

/**
 * Zahl lesbarer Notizen je Ort (Schlüssel `projectId:topicId`) — ohne
 * einzeln archivierte (Regel 7b); mit `archived: true` genau diese.
 */
export async function countReadableNotes(views: ProjectView[], opts: { archived?: boolean } = {}): Promise<Map<string, number>> {
  if (views.length === 0) return new Map();
  const groups = await prisma.note.groupBy({
    by: ["projectId", "topicId"],
    where: { AND: [readableWhereOfViews(views) as Prisma.NoteWhereInput, { archivedAt: opts.archived ? { not: null } : null }] },
    _count: { _all: true },
  });
  return new Map(groups.map((g) => [key(g.projectId, g.topicId), g._count._all]));
}

export function buildNoteTree(
  views: ProjectView[],
  counts: Map<string, number>,
  hidden: ReadonlySet<string> = new Set(),
  archivedCounts: Map<string, number> = new Map(),
): NoteTreeProject[] {
  return views.map((v) => {
    const direct = atLeast(v.role, "VIEWER")
      ? { count: counts.get(key(v.project.id, null)) ?? 0, canEdit: atLeast(v.role, "EDITOR"), archivedCount: archivedCounts.get(key(v.project.id, null)) ?? 0 }
      : null;
    // Archivierte Topics zuletzt (die Oberfläche zeigt sie eingeklappt); die Reihenfolge darin bleibt nach Name.
    const topics = v.topics
      .map((t) => ({
        id: t.id,
        slug: t.slug,
        name: t.name,
        count: counts.get(key(v.project.id, t.id)) ?? 0,
        canEdit: atLeast(v.topicRoles.get(t.id) ?? "NONE", "EDITOR"),
        archived: v.archivedTopicIds.has(t.id),
        archivedCount: archivedCounts.get(key(v.project.id, t.id)) ?? 0,
      }))
      .sort((a, b) => Number(a.archived) - Number(b.archived));
    return {
      id: v.project.id,
      slug: v.project.slug,
      name: v.project.name,
      color: projectColorOf(v.project),
      icon: projectIconOf(v.project),
      isPrivate: v.project.isPrivate,
      direct,
      topics,
      // Summe ohne archivierte Topics (deren Inhalte fehlen wie in anderen Listen über viele Orte).
      total: (direct?.count ?? 0) + topics.reduce((s, t) => s + (t.archived ? 0 : t.count), 0),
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

async function listRows(where: Prisma.Sql, sort: NoteSort, w: PageWindow): Promise<{ items: NoteListItem[]; total: number }> {
  const [rows, count] = await Promise.all([
    prisma.$queryRaw<Row[]>(Prisma.sql`
    SELECT n."id", n."title", n."updatedAt", n."projectId", n."topicId", n."checklist",
           LEFT(n."content", ${HEAD_CHARS}::int) AS head,
           length(n."content") > ${HEAD_CHARS}::int AS long
    FROM "Note" n
    WHERE ${where}
    ORDER BY ${ORDER[sort]}
    LIMIT ${w.take}::int OFFSET ${w.skip}::int
  `),
    prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`SELECT count(*)::int AS total FROM "Note" n WHERE ${where}`),
  ]);
  const ids = rows.map((r) => r.id);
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
    total: count[0]?.total ?? 0,
    items: rows.map((r) => ({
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

/**
 * Eine Seite der Notizen eines Orts (`topicId` null = direkt am Projekt);
 * VIEWER, sonst NotFound. `inbox: "new"` = nur Ungesichtetes, nur an einem
 * Eingang (sonst leer) — wie `pageNotes`.
 */
export async function listNotesAt(
  actor: Actor,
  place: { projectId: string; topicId: string | null },
  opts: { sort: NoteSort; page?: number; archived?: boolean; inbox?: "new" },
): Promise<ListPage<NoteListItem>> {
  await requireContentRole(actor, place, "VIEWER");
  const at = place.topicId
    ? Prisma.sql`n."projectId" = ${place.projectId} AND n."topicId" = ${place.topicId}`
    : Prisma.sql`n."projectId" = ${place.projectId} AND n."topicId" IS NULL`;
  // Einzeln archivierte (Regel 7b) nur mit `archived` — dann ausschließlich diese („Archiv (n)“).
  const active = opts.archived ? Prisma.sql`${at} AND n."archivedAt" IS NOT NULL` : Prisma.sql`${at} AND n."archivedAt" IS NULL`;
  const where = !opts.inbox ? active : (await isInboxPlace(place)) ? Prisma.sql`${active} AND n."inboxReviewedAt" IS NULL` : Prisma.sql`FALSE`;
  return readPage(opts.page ?? 1, NOTE_PAGE_SIZE, (w) => listRows(where, opts.sort, w));
}

/** Eine Seite der Notizen aller lesbaren Orte (Liste ohne gewählten Ort), aus den Sichten des Baums. */
export async function listReadableNotes(views: ProjectView[], opts: { sort: NoteSort; page?: number }): Promise<ListPage<NoteListItem>> {
  const s = scopeOfViews(views);
  if (s.projectIds.length === 0 && s.topicIds.length === 0) return { items: [], total: 0, page: 1, pages: 1, size: NOTE_PAGE_SIZE };
  // Dieselbe Bedeutung wie readableWhere; leere Listen als leeres Array (ANY('{}') ist immer falsch).
  // Über alle Orte: ohne einzeln archivierte Notizen und ohne Inhalte archivierter Topics (Regel 7a/7b).
  const archivedTopics = views.flatMap((v) => [...v.archivedTopicIds]);
  const where = Prisma.sql`(
    (n."projectId" = ANY(${s.projectIds}::text[]) AND (n."topicId" IS NULL OR NOT (n."topicId" = ANY(${s.hiddenTopicIds}::text[]))))
    OR n."topicId" = ANY(${s.topicIds}::text[])
  ) AND n."archivedAt" IS NULL AND (n."topicId" IS NULL OR NOT (n."topicId" = ANY(${archivedTopics}::text[])))`;
  return readPage(opts.page ?? 1, NOTE_PAGE_SIZE, (w) => listRows(where, opts.sort, w));
}
