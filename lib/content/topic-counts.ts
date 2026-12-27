/**
 * Was liegt in den Topics eines Projekts? — für den Hinweis „n Notizen in
 * Topics“ auf den Reitern der Projekt-Ebene (Notizen, Links, Dateien,
 * Grafiken, Repos zeigen dort nur, was direkt am Projekt hängt).
 *
 * Rechte ausschließlich aus der schon geladenen Sicht (lib/access): gezählt
 * wird mit `readableWhereOfViews`, benannt werden nur sichtbare Topics —
 * Unlesbares taucht weder als Name noch in der Summe auf. EINE Abfrage
 * (`GROUP BY topicId`), keine je Topic. Archivierte Topics (Regel 7a) und
 * einzeln archivierte Notizen/Links (7b) fehlen wie in den Listen.
 */
import type { Prisma } from "@/lib/generated/prisma/client";

import { readableWhereOfViews, type ProjectView } from "@/lib/access";
import { prisma } from "@/lib/prisma";

import { ACTIVE_TOPIC_WHERE, entryArchivedWhere } from "./archive-filter";

export type TopicContentKind = "note" | "link" | "file" | "diagram" | "repo";

export type TopicContentCount = { slug: string; name: string; count: number };
export type TopicContents = {
  total: number;
  /** Nur Topics mit Inhalt, die meisten Einträge zuerst (bei Gleichstand nach Name). */
  topics: TopicContentCount[];
};

export async function countInTopics(view: ProjectView, kind: TopicContentKind): Promise<TopicContents> {
  if (view.topics.length === 0) return { total: 0, topics: [] };
  const place = { AND: [readableWhereOfViews([view]), { projectId: view.project.id, topicId: { not: null } }, ACTIVE_TOPIC_WHERE] };
  const groups = await groupByTopic(kind, place);
  const counts = new Map(groups.map((g) => [g.topicId, g._count._all]));
  const topics = view.topics
    .map((t) => ({ slug: t.slug, name: t.name, count: counts.get(t.id) ?? 0 }))
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "de"));
  return { total: topics.reduce((s, t) => s + t.count, 0), topics };
}

type Group = { topicId: string | null; _count: { _all: number } };

/** Die Modelle teilen `projectId`/`topicId`; Prisma braucht trotzdem je Modell den eigenen Aufruf. */
async function groupByTopic(kind: TopicContentKind, place: { AND: Array<Record<string, unknown>> }): Promise<Group[]> {
  switch (kind) {
    case "note": {
      const rows = await prisma.note.groupBy({ by: ["topicId"], _count: { _all: true }, where: { ...(place as Prisma.NoteWhereInput), ...entryArchivedWhere() } });
      return rows;
    }
    case "link": {
      const rows = await prisma.bookmark.groupBy({ by: ["topicId"], _count: { _all: true }, where: { ...(place as Prisma.BookmarkWhereInput), ...entryArchivedWhere() } });
      return rows;
    }
    case "file": {
      const rows = await prisma.fileEntry.groupBy({ by: ["topicId"], _count: { _all: true }, where: place as Prisma.FileEntryWhereInput });
      return rows;
    }
    case "diagram": {
      const rows = await prisma.diagram.groupBy({ by: ["topicId"], _count: { _all: true }, where: place as Prisma.DiagramWhereInput });
      return rows;
    }
    case "repo": {
      const rows = await prisma.repo.groupBy({ by: ["topicId"], _count: { _all: true }, where: place as Prisma.RepoWhereInput });
      return rows;
    }
  }
}
