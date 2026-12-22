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
import type { Bookmark, BookmarkTranscript } from "@/lib/generated/prisma/client";

import { bookmarkHref } from "@/lib/content/links";
import type { LoadedSource, SourceDescription, SourceProvider } from "@/lib/rag/sources";
import { prisma } from "@/lib/prisma";
import { timeHash, type TranscriptSegment } from "@/lib/transcription/format";
import { segmentsFromJson } from "@/lib/transcription/parse";

import { bookmarkHost } from "./url";
import { youtubeVideoId } from "./youtube";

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

type StampFields = Pick<Bookmark, "updatedAt" | "fetchedAt"> & { transcript: { fetchedAt: Date | null } | null };

/**
 * Stand des Index: Änderung durch Personen, neuer Abruf der Zielseite oder
 * neues YouTube-Transkript (alle Abrufe setzen `updatedAt` bewusst nicht).
 */
function indexStamp(b: StampFields): Date {
  let at = b.updatedAt;
  for (const d of [b.fetchedAt, b.transcript?.fetchedAt]) if (d && d > at) at = d;
  return at;
}

/**
 * Abschnitte des YouTube-Transkripts (lib/bookmarks/transcript.ts) — nur,
 * wenn es zum Video der aktuellen Adresse gehört. Ohne Rechteprüfung.
 */
export function indexableTranscript(b: { url: string; transcript: Pick<BookmarkTranscript, "videoId" | "text" | "segments"> | null }): TranscriptSegment[] | null {
  const t = b.transcript;
  if (!t || t.text === null || t.videoId !== youtubeVideoId(b.url)) return null;
  const segments = segmentsFromJson(t.segments);
  return segments.length ? segments : null;
}

export const bookmarkSource: SourceProvider = {
  type: "BOOKMARK",
  label: "Link",
  async load(id): Promise<LoadedSource | null> {
    const b = await prisma.bookmark.findUnique({ where: { id }, include: { transcript: true } });
    if (!b) return null;
    const transcript = indexableTranscript(b);
    return {
      projectId: b.projectId,
      topicId: b.topicId,
      updatedAt: indexStamp(b),
      title: b.title,
      metadata: { host: bookmarkHost(b.url), version: b.version, ...(b.contentText ? { fetched: true } : {}), ...(transcript ? { transcript: true } : {}) },
      document: { format: "markdown", text: bookmarkIndexDocument(b) },
      // Transkript als eigene Chunks mit Zeitmarke („Transkript bei 1:23“).
      ...(transcript ? { transcript } : {}),
    };
  },
  async scope(id, db) {
    const b = await (db ?? prisma).bookmark.findUnique({
      where: { id },
      select: { projectId: true, topicId: true, updatedAt: true, fetchedAt: true, archivedAt: true, transcript: { select: { fetchedAt: true } } },
    });
    return b ? { projectId: b.projectId, topicId: b.topicId, updatedAt: indexStamp(b), archivedAt: b.archivedAt } : null;
  },
  async describe(ids) {
    const rows = await prisma.bookmark.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, title: true, projectId: true, topicId: true, archivedAt: true, project: { select: { slug: true } }, topic: { select: { slug: true } } },
    });
    return new Map<string, SourceDescription>(
      rows.map((b) => [
        b.id,
        {
          title: b.title,
          href: bookmarkHref({ projectSlug: b.project.slug, topicSlug: b.topic?.slug }, b.id),
          projectId: b.projectId,
          topicId: b.topicId,
          archived: b.archivedAt !== null,
        },
      ]),
    );
  },
  // Treffer im Transkript führen zur Stelle auf der Detailseite (#t=…); von
  // dort öffnet die Zeitmarke das Video bei YouTube.
  describeChunk(desc, { metadata }) {
    return typeof metadata.time === "number" ? { title: desc.title, href: `${desc.href}${timeHash(metadata.time)}` } : { title: desc.title, href: desc.href };
  },
};
