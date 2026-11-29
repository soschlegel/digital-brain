/**
 * Links als Quelle der Indexierung (lib/rag/sources.ts). Lädt ohne
 * Rechteprüfung — nur der Worker und die Suche (die selbst über lib/access
 * filtert) rufen das auf.
 *
 * Indexiert werden Titel, Host, Adresse und Beschreibung und — wenn die
 * Zielseite abgerufen wurde — deren Titel, Beschreibung und Text in einem
 * eigenen Abschnitt „Seiteninhalt“. Chunks daraus tragen diese Überschrift;
 * Suche und MCP zeigen sie als Position an, so ist ein Treffer aus dem
 * fremden Seitentext erkennbar. Treffer verlinken immer auf den Eintrag in
 * der App, nicht direkt nach außen.
 */
import type { Bookmark } from "@prisma/client";

import { bookmarkHref } from "@/lib/content/links";
import type { LoadedSource, SourceDescription, SourceProvider } from "@/lib/rag/sources";
import { prisma } from "@/lib/prisma";

import { bookmarkHost } from "./url";

/** Überschrift des Abschnitts mit dem abgerufenen Seitentext (Chunk-`heading`). */
export const PAGE_CONTENT_HEADING = "Seiteninhalt";

/** Text für den Index: Host und Adresse als eigene Zeilen, damit „github“ oder ein Pfadteil gefunden wird. */
export function bookmarkIndexText(b: Pick<Bookmark, "title" | "url" | "description">): string {
  const host = bookmarkHost(b.url);
  return [b.title, host, b.url, b.description].filter((s) => s.trim()).join("\n\n");
}

/**
 * Nimmt Zeilen die Markdown-Bedeutung, die die Zerlegung an Überschriften
 * verwirren würde (`# …`, Code-Zäune) — sonst könnte eine Beschreibung oder
 * eine fremde Seite eigene Abschnitte vortäuschen oder „Seiteninhalt“ in
 * einen Code-Block schlucken.
 */
export function neutralizeMarkdown(text: string): string {
  return text
    .split("\n")
    .map((l) => l.replace(/^(\s*)(?:```+|~~~+)/, "$1").replace(/^#+(?=\s|$)/, ""))
    .join("\n");
}

type IndexFields = Pick<Bookmark, "title" | "url" | "description" | "contentTitle" | "contentDescription" | "contentText">;

/**
 * Markdown-Dokument für den Index: eigener Teil ohne Überschrift, danach
 * (falls abgerufen) `# Seiteninhalt` mit Titel, Beschreibung und Text der
 * Zielseite.
 */
export function bookmarkIndexDocument(b: IndexFields): string {
  const own = neutralizeMarkdown(bookmarkIndexText(b));
  const page = [b.contentTitle, b.contentDescription, b.contentText].filter((s): s is string => Boolean(s?.trim()));
  if (page.length === 0) return own;
  return `${own}\n\n# ${PAGE_CONTENT_HEADING}\n\n${neutralizeMarkdown(page.join("\n\n"))}`;
}

/** Stand des Index: Änderung durch Personen ODER neuer Abruf (der `updatedAt` bewusst nicht setzt). */
function indexStamp(b: Pick<Bookmark, "updatedAt" | "fetchedAt">): Date {
  return b.fetchedAt && b.fetchedAt > b.updatedAt ? b.fetchedAt : b.updatedAt;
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
      updatedAt: indexStamp(b),
      title: b.title,
      metadata: { host: bookmarkHost(b.url), version: b.version, ...(b.contentText ? { fetched: true } : {}) },
      document: { format: "markdown", text: bookmarkIndexDocument(b) },
    };
  },
  async scope(id, db) {
    const b = await (db ?? prisma).bookmark.findUnique({ where: { id }, select: { projectId: true, topicId: true, updatedAt: true, fetchedAt: true } });
    return b ? { projectId: b.projectId, topicId: b.topicId, updatedAt: indexStamp(b) } : null;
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
