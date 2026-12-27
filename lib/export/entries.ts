/**
 * Einträge eines Exports — die gemeinsame Quelle für das ZIP (archive.ts) und
 * die Sicherung nach GitHub (lib/github-backup). Beschreibung:
 * docs/komponenten/export.md.
 *
 * Jeder Eintrag kennt nur seinen Pfad und öffnet seinen Inhalt erst bei
 * Bedarf (`open`): Notizen und Grafiken werden dann einzeln aus der
 * Datenbank geladen, Dateien als Stream aus der Ablage. So ist gleichzeitig
 * höchstens EIN Inhalt offen, wenn der Abnehmer die Einträge nacheinander
 * verarbeitet. README.md ist der LETZTE Eintrag: Erst nach allen Notizen
 * stehen die Zahlen der umgeschriebenen und nicht aufgelösten Verweise fest.
 */
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";

import type { ContentReference } from "@/lib/content/reference-parse";
import { blobPath } from "@/lib/content/storage";
import { prisma } from "@/lib/prisma";

import { filesJson, linksJson, linksMarkdown, noteDocument, readmeMarkdown, reposMarkdown, tasksMarkdown, type ArchiveStats, type ReadmeOptions } from "./documents";
import { assertSafeZipPath, isPrecompressed } from "./names";
import { rewriteReferences, type ExportTarget } from "./rewrite";
import type { ExportPlan } from "./types";

export type ExportEntry = {
  /** Relativer Pfad mit „/“ (geprüft mit assertSafeZipPath). */
  path: string;
  /** Inhalt erst bei Bedarf öffnen. */
  open: () => Promise<Readable>;
  /** Für das ZIP: komprimieren (bereits komprimierte Formate nicht). */
  compress: boolean;
  mtime: Date;
};

/** Datei der Ablage öffnen; wartet auf „open“, damit ein Fehlen erkannt wird. */
function openBlobStream(sha256: string): Promise<Readable | null> {
  return new Promise((resolve) => {
    let s: Readable;
    try {
      s = createReadStream(blobPath(sha256), { highWaterMark: 256 * 1024 });
    } catch {
      resolve(null);
      return;
    }
    s.once("open", () => resolve(s));
    s.once("error", () => {
      s.destroy();
      resolve(null);
    });
  });
}

const text = (s: string): Readable => Readable.from([Buffer.from(s, "utf8")]);

export function newArchiveStats(): ArchiveStats {
  return { rewritten: 0, unresolved: 0, missingFiles: [], vanished: 0 };
}

/**
 * Alle Einträge des Plans in fester Reihenfolge (README zuletzt). `stats`
 * füllt sich beim Öffnen der Einträge (Verweise, fehlende Dateien,
 * Verschwundenes) und erscheint im README.
 */
export function exportEntries(plan: ExportPlan, stats: ArchiveStats, readme: ReadmeOptions = {}): ExportEntry[] {
  const out: ExportEntry[] = [];
  const add = (path: string, open: () => Promise<Readable>, options: { compress: boolean; mtime: Date }) => {
    assertSafeZipPath(path);
    out.push({ path, open, ...options });
  };

  // Ziele der Verweise: alles, was im Export liegt.
  const notePaths = new Map<string, string>();
  const filePaths = new Map<string, string>();
  const diagramPaths = new Map<string, { path: string; preview: string | null }>();
  const bookmarkUrls = new Map<string, string>();
  for (const p of plan.places) {
    for (const n of p.notes) notePaths.set(n.id, n.path);
    for (const f of p.files) filePaths.set(f.id, f.path);
    for (const d of p.diagrams) diagramPaths.set(d.id, { path: d.path, preview: d.previewPath });
    for (const b of p.bookmarks) bookmarkUrls.set(b.id, b.url);
  }
  const resolve = (ref: ContentReference, raw: string): ExportTarget => {
    if (ref.type === "NOTE") return notePaths.has(ref.id) ? { zipPath: notePaths.get(ref.id)! } : null;
    if (ref.type === "FILE") return filePaths.has(ref.id) ? { zipPath: filePaths.get(ref.id)! } : null;
    if (ref.type === "BOOKMARK") return bookmarkUrls.has(ref.id) ? { externalUrl: bookmarkUrls.get(ref.id)! } : null;
    const d = diagramPaths.get(ref.id);
    if (!d) return null;
    // Das eingebettete Vorschaubild zeigt auf die PNG-Datei, sonst auf den Quelltext.
    return { zipPath: /\/vorschau(?=$|[?#])/.test(raw) && d.preview ? d.preview : d.path };
  };

  const placeIds = (topicId: string | null) => ({ projectId: plan.project.id, topicId });

  for (const place of plan.places) {
    const here = placeIds(place.topicId);
    for (const note of place.notes) {
      add(
        note.path,
        async () => {
          // Ort mitprüfen: inzwischen verschobene/gelöschte Notizen nicht aus einem fremden Ort lesen.
          const row = await prisma.note.findFirst({ where: { id: note.id, ...here }, select: { content: true } });
          if (!row) {
            stats.vanished++;
            return text(noteDocument(note, "_Diese Notiz wurde während des Exports gelöscht oder verschoben._"));
          }
          const r = rewriteReferences(row.content, note.path, resolve, { origins: plan.origins });
          stats.rewritten += r.rewritten;
          stats.unresolved += r.unresolved;
          return text(noteDocument(note, r.text));
        },
        { compress: true, mtime: note.updatedAt },
      );
    }
    for (const file of place.files) {
      add(
        file.path,
        async () => {
          const row = await prisma.fileEntry.findFirst({ where: { id: file.id, ...here }, select: { sha256: true } });
          const stream = row ? await openBlobStream(row.sha256) : null;
          if (!stream) {
            stats.missingFiles.push(file.path);
            return text("");
          }
          return stream;
        },
        { compress: !isPrecompressed(file.name), mtime: file.updatedAt },
      );
    }
    for (const d of place.diagrams) {
      add(
        d.path,
        async () => {
          const row = await prisma.diagram.findFirst({ where: { id: d.id, ...here }, select: { content: true } });
          if (!row) stats.vanished++;
          return text(row?.content ?? "");
        },
        { compress: true, mtime: d.updatedAt },
      );
      if (d.previewPath) {
        add(
          d.previewPath,
          async () => {
            const row = await prisma.diagram.findFirst({ where: { id: d.id, ...here }, select: { previewPng: true } });
            return Readable.from([Buffer.from(row?.previewPng ?? new Uint8Array())]);
          },
          { compress: false, mtime: d.updatedAt },
        );
      }
    }
    if (place.filesJson) add(place.filesJson, async () => text(filesJson(place)), { compress: true, mtime: plan.createdAt });
    if (place.linksMd) add(place.linksMd, async () => text(linksMarkdown(place)), { compress: true, mtime: plan.createdAt });
    if (place.linksJson) add(place.linksJson, async () => text(linksJson(place)), { compress: true, mtime: plan.createdAt });
    const tasksMd = place.tasksMd;
    if (tasksMd) {
      add(
        tasksMd,
        async () => {
          // Ort mitprüfen wie bei den Notizen; interne Verweise in Anmerkungen werden ebenso umgeschrieben.
          const rows = place.remarkIds.length
            ? await prisma.taskRemark.findMany({
                where: { id: { in: place.remarkIds }, note: here },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                select: { taskId: true, noteId: true, taskText: true, content: true },
              })
            : [];
          const remarks = rows.map((row) => {
            const r = rewriteReferences(row.content, tasksMd, resolve, { origins: plan.origins });
            stats.rewritten += r.rewritten;
            stats.unresolved += r.unresolved;
            return { ...row, content: r.text };
          });
          return text(tasksMarkdown(place, tasksMd, remarks));
        },
        { compress: true, mtime: plan.createdAt },
      );
    }
    if (place.reposMd) add(place.reposMd, async () => text(reposMarkdown(place)), { compress: true, mtime: plan.createdAt });
  }
  add("README.md", async () => text(readmeMarkdown(plan, stats, readme)), { compress: true, mtime: plan.createdAt });
  return out;
}
