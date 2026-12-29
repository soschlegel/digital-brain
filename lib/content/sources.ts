/**
 * Notizen und Dateien als Quellen der Indexierung (lib/rag/sources.ts).
 * Lädt ohne Rechteprüfung — nur der Worker und die Suche (die selbst über
 * lib/access filtert) rufen das auf.
 */
import type { Prisma } from "@/lib/generated/prisma/client";

import { ocrPagesFor, type OcrPage } from "@/lib/ocr/pages";
import { SCAN_CHARS_PER_PAGE, type ExtractedDocument, type ExtractResult } from "@/lib/rag/extract";
import { extractDocument } from "@/lib/rag/extract-safe";
import type { LoadedSource, SourceDescription, SourceProvider } from "@/lib/rag/sources";
import { prisma } from "@/lib/prisma";
import { remarksIndexText } from "@/lib/tasks/remark-text";
import { timeHash } from "@/lib/transcription/format";
import { currentTranscriptSegments } from "@/lib/transcription/segments";

import { fileHref, noteHref } from "./links";
import { fileKind, type FileKind } from "./mime";
import { blobExists, readBlob } from "./storage";

const placeSelect = { project: { select: { slug: true } }, topic: { select: { slug: true } } } as const;

/** Größte Datei, die für den Textauszug gelesen wird. */
export const MAX_INDEX_FILE_BYTES = 50 * 1024 * 1024;

/**
 * Setzt erkannten Text in die Seiten ohne Textebene ein (PDF) bzw. nimmt ihn
 * als Text (Bild). Vorhandene Textebene geht vor.
 */
export function mergeOcr(result: ExtractResult, ocr: readonly OcrPage[], kind: FileKind): ExtractedDocument | null {
  if (kind === "image") {
    const text = ocr.map((p) => p.text).join("\n\n").trim();
    return text ? { format: "text", text } : null;
  }
  const existing = result.ok && result.document.format === "pages" ? [...result.document.pages] : [];
  const count = Math.max(existing.length, result.meta?.pageCount ?? 0, ...ocr.map((p) => p.page));
  const pages = Array.from({ length: count }, (_, i) => existing[i] ?? "");
  for (const p of ocr) {
    if (p.page < 1 || p.page > count) continue;
    if (pages[p.page - 1].replace(/\s+/g, "").length < SCAN_CHARS_PER_PAGE) pages[p.page - 1] = p.text;
  }
  return pages.some((p) => p.trim()) ? { format: "pages", pages } : null;
}

/** Seiten (ab 1) eines Scans, denen die Textebene fehlt; undefined = kein Scan oder unbekannt. */
function emptyPagesOf(result: ExtractResult): number[] | undefined {
  if (result.ok) return result.emptyPages;
  return result.meta?.pageCount ? Array.from({ length: result.meta.pageCount }, (_, i) => i + 1) : undefined;
}

/**
 * Seiten eines PDF-Scans ohne Textebene, frisch aus dem Inhalt bestimmt (für
 * „Mit KI lesen“): Nur in diese Seiten setzt `mergeOcr` gelesenen Text ein.
 * Null, wenn sie sich nicht bestimmen lassen.
 */
export async function pagesWithoutText(f: { name: string; mimeType: string; size: number; sha256: string }, opts: { signal?: AbortSignal } = {}): Promise<number[] | null> {
  if (f.size > MAX_INDEX_FILE_BYTES) return null;
  const result = await extractDocument(await readBlob(f.sha256), { name: f.name, mimeType: f.mimeType }, opts);
  return (result.scan && emptyPagesOf(result)) || null;
}

export const noteSource: SourceProvider = {
  type: "NOTE",
  label: "Notiz",
  async load(id): Promise<LoadedSource | null> {
    const n = await prisma.note.findUnique({ where: { id } });
    if (!n) return null;
    return {
      projectId: n.projectId,
      topicId: n.topicId,
      updatedAt: n.updatedAt,
      title: n.title,
      metadata: { version: n.version },
      // Anmerkungen zu Aufgaben gehören zur Notiz: gefunden wird die Notiz, keine eigene Quellart.
      document: { format: "markdown", text: n.content + (await remarksIndexText(n.id)) },
    };
  },
  async scope(id, db) {
    return (db ?? prisma).note.findUnique({ where: { id }, select: { projectId: true, topicId: true, updatedAt: true, archivedAt: true } });
  },
  async describe(ids) {
    const rows = await prisma.note.findMany({ where: { id: { in: [...ids] } }, select: { id: true, title: true, projectId: true, topicId: true, archivedAt: true, ...placeSelect } });
    return new Map<string, SourceDescription>(
      rows.map((n) => [
        n.id,
        {
          title: n.title,
          href: noteHref({ projectSlug: n.project.slug, topicSlug: n.topic?.slug }, n.id),
          projectId: n.projectId,
          topicId: n.topicId,
          archived: n.archivedAt !== null,
        },
      ]),
    );
  },
};

export const fileSource: SourceProvider = {
  type: "FILE",
  label: "Datei",
  async load(id): Promise<LoadedSource | null> {
    const f = await prisma.fileEntry.findUnique({ where: { id } });
    if (!f) return null;
    const base = {
      projectId: f.projectId,
      topicId: f.topicId,
      updatedAt: f.updatedAt,
      title: f.name,
      metadata: { folder: f.folder, version: f.version, mimeType: f.mimeType } satisfies Prisma.InputJsonObject,
    };
    // Audio/Video: durchsuchbar über das Transkript der aktuellen Version
    // (lib/transcription) — der Inhalt selbst wird nicht gelesen.
    const kind = fileKind(f.name, f.mimeType);
    if (kind === "audio" || kind === "video") {
      const segments = await currentTranscriptSegments(f.id, f.version);
      if (!segments) return { ...base, unsupported: "Audio/Video: noch kein Transkript — „Transkribieren“ macht die Aufnahme durchsuchbar." };
      if (segments.length === 0) return { ...base, unsupported: "Im Transkript wurde keine Sprache erkannt." };
      return { ...base, document: { format: "transcript", segments } };
    }
    if (f.size > MAX_INDEX_FILE_BYTES) return { ...base, unsupported: "Datei ist zu groß für die Indexierung." };
    if (!(await blobExists(f.sha256))) throw new Error("Dateiinhalt fehlt in der Ablage.");
    const result = await extractDocument(await readBlob(f.sha256), { name: f.name, mimeType: f.mimeType });
    // Scan (keine bzw. kaum Textebene): erkannten Text der Texterkennung (lib/ocr) einsetzen, falls vorhanden.
    const ocr = result.scan ? await ocrPagesFor(f.id, f.sha256) : null;
    const withOcr = ocr?.length ? mergeOcr(result, ocr, kind) : null;
    if (withOcr) return { ...base, document: withOcr, truncated: result.ok ? result.truncated : false, insight: { meta: result.meta, scan: true, ocr: true } };
    const emptyPages = emptyPagesOf(result);
    const insight = { meta: result.meta, ...(result.scan ? { scan: true, emptyPages } : {}), ...(result.ok && result.skippedPages ? { skippedPages: result.skippedPages } : {}) };
    if (!result.ok) return { ...base, unsupported: result.reason, insight };
    return { ...base, document: result.document, truncated: result.truncated, insight };
  },
  async scope(id, db) {
    return (db ?? prisma).fileEntry.findUnique({ where: { id }, select: { projectId: true, topicId: true, updatedAt: true } });
  },
  async describe(ids) {
    const rows = await prisma.fileEntry.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, name: true, folder: true, projectId: true, topicId: true, ...placeSelect },
    });
    return new Map<string, SourceDescription>(
      rows.map((f) => [
        f.id,
        {
          title: f.folder ? `${f.folder}/${f.name}` : f.name,
          href: fileHref({ projectSlug: f.project.slug, topicSlug: f.topic?.slug }, f.id),
          projectId: f.projectId,
          topicId: f.topicId,
        },
      ]),
    );
  },
  // Treffer im Transkript springen zur Stelle im Player (#t=…, files-pages.tsx).
  describeChunk(desc, { metadata }) {
    return typeof metadata.time === "number" ? { title: desc.title, href: `${desc.href}${timeHash(metadata.time)}` } : { title: desc.title, href: desc.href };
  },
};
