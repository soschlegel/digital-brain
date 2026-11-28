/**
 * Grafiken als Quelle der Indexierung (lib/rag/sources.ts).
 * Lädt ohne Rechteprüfung — nur der Worker und die Suche (die selbst über
 * lib/access filtert) rufen das auf.
 */
import type { LoadedSource, SourceDescription, SourceProvider } from "@/lib/rag/sources";
import { prisma } from "@/lib/prisma";

import { diagramIndexText } from "./index-text";

function diagramHref(projectSlug: string, topicSlug: string | undefined, id: string): string {
  const base = `/projekte/${encodeURIComponent(projectSlug)}`;
  return `${topicSlug ? `${base}/topics/${encodeURIComponent(topicSlug)}` : base}/grafiken/${id}`;
}

export const diagramSource: SourceProvider = {
  type: "DIAGRAM",
  label: "Grafik",
  async load(id): Promise<LoadedSource | null> {
    const d = await prisma.diagram.findUnique({ where: { id } });
    if (!d) return null;
    const base = {
      projectId: d.projectId,
      topicId: d.topicId,
      updatedAt: d.updatedAt,
      title: d.title,
      metadata: { kind: d.kind, version: d.version },
    };
    const indexed = diagramIndexText({ title: d.title, kind: d.kind, content: d.content });
    if (!indexed) return { ...base, unsupported: "Grafik enthält keinen Text." };
    return { ...base, document: { format: "text", text: indexed.text } };
  },
  async scope(id, db) {
    return (db ?? prisma).diagram.findUnique({ where: { id }, select: { projectId: true, topicId: true, updatedAt: true } });
  },
  async describe(ids) {
    const rows = await prisma.diagram.findMany({
      where: { id: { in: [...ids] } },
      select: {
        id: true,
        title: true,
        projectId: true,
        topicId: true,
        project: { select: { slug: true } },
        topic: { select: { slug: true } },
      },
    });
    return new Map<string, SourceDescription>(
      rows.map((d) => [
        d.id,
        { title: d.title, href: diagramHref(d.project.slug, d.topic?.slug, d.id), projectId: d.projectId, topicId: d.topicId },
      ]),
    );
  },
};
