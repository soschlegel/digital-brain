/**
 * Notizen und Dateien als Quellen der Indexierung (lib/rag/sources.ts).
 * Lädt ohne Rechteprüfung — nur der Worker und die Suche (die selbst über
 * lib/access filtert) rufen das auf.
 */
import type { Prisma } from "@prisma/client";

import { extractDocument } from "@/lib/rag/extract-safe";
import type { LoadedSource, SourceDescription, SourceProvider } from "@/lib/rag/sources";
import { prisma } from "@/lib/prisma";
import { timeHash } from "@/lib/transcription/format";
import { currentTranscriptSegments } from "@/lib/transcription/segments";

import { fileHref, noteHref } from "./links";
import { fileKind } from "./mime";
import { blobExists, readBlob } from "./storage";

const placeSelect = { project: { select: { slug: true } }, topic: { select: { slug: true } } } as const;

/** Größte Datei, die für den Textauszug gelesen wird. */
export const MAX_INDEX_FILE_BYTES = 50 * 1024 * 1024;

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
      document: { format: "markdown", text: n.content },
    };
  },
  async scope(id, db) {
    return (db ?? prisma).note.findUnique({ where: { id }, select: { projectId: true, topicId: true, updatedAt: true } });
  },
  async describe(ids) {
    const rows = await prisma.note.findMany({ where: { id: { in: [...ids] } }, select: { id: true, title: true, projectId: true, topicId: true, ...placeSelect } });
    return new Map<string, SourceDescription>(
      rows.map((n) => [
        n.id,
        { title: n.title, href: noteHref({ projectSlug: n.project.slug, topicSlug: n.topic?.slug }, n.id), projectId: n.projectId, topicId: n.topicId },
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
    if (!result.ok) return { ...base, unsupported: result.reason };
    return { ...base, document: result.document, truncated: result.truncated };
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
