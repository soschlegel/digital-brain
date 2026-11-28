/**
 * Links als Quelle der Indexierung (lib/rag/sources.ts). Lädt ohne
 * Rechteprüfung — nur der Worker und die Suche (die selbst über lib/access
 * filtert) rufen das auf.
 *
 * Indexiert werden Titel, Host, Adresse und Beschreibung — die Zielseite
 * selbst NICHT (sie wird nie abgerufen). Treffer verlinken auf den Eintrag in
 * der App, nicht direkt nach außen.
 */
import type { Bookmark } from "@prisma/client";

import { bookmarkHref } from "@/lib/content/links";
import type { LoadedSource, SourceDescription, SourceProvider } from "@/lib/rag/sources";
import { prisma } from "@/lib/prisma";

import { bookmarkHost } from "./url";

/** Text für den Index: Host und Adresse als eigene Zeilen, damit „github“ oder ein Pfadteil gefunden wird. */
export function bookmarkIndexText(b: Pick<Bookmark, "title" | "url" | "description">): string {
  const host = bookmarkHost(b.url);
  return [b.title, host, b.url, b.description].filter((s) => s.trim()).join("\n\n");
}

export const bookmarkSource: SourceProvider = {
  type: "BOOKMARK",
  label: "Link",
  async load(id): Promise<LoadedSource | null> {
    const b = await prisma.bookmark.findUnique({ where: { id } });
    if (!b) return null;
    return {
      projectId: b.projectId,
      topicId: b.topicId,
      updatedAt: b.updatedAt,
      title: b.title,
      metadata: { host: bookmarkHost(b.url), version: b.version },
      document: { format: "text", text: bookmarkIndexText(b) },
    };
  },
  async scope(id, db) {
    return (db ?? prisma).bookmark.findUnique({ where: { id }, select: { projectId: true, topicId: true, updatedAt: true } });
  },
  async describe(ids) {
    const rows = await prisma.bookmark.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, title: true, projectId: true, topicId: true, project: { select: { slug: true } }, topic: { select: { slug: true } } },
    });
    return new Map<string, SourceDescription>(
      rows.map((b) => [
        b.id,
        { title: b.title, href: bookmarkHref({ projectSlug: b.project.slug, topicSlug: b.topic?.slug }, b.id), projectId: b.projectId, topicId: b.topicId },
      ]),
    );
  },
};
