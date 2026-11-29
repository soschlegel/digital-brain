/**
 * ZIP des Exports gestreamt erzeugen (yazl). Beschreibung:
 * docs/komponenten/export.md.
 *
 * - Nie alles im Speicher: Jeder Eintrag wird erst geöffnet bzw. aus der
 *   Datenbank geladen, wenn er an der Reihe ist (addReadStreamLazy) —
 *   gleichzeitig offen ist höchstens EINE Datei bzw. EINE Notiz/Grafik.
 *   Dateien fließen als Stream aus der Ablage ins ZIP.
 * - Gegendruck: yazl verbindet die Quelle per pipe mit dem Ausgabestrom;
 *   liest der Client langsam, pausiert die Quelle.
 * - Komprimieren über zlib-Streams (Threadpool, blockiert den Server nicht);
 *   bereits komprimierte Formate nur speichern.
 * - Abbruch (Client trennt, AbortSignal, Fehler): sofort aufhören, die
 *   gerade offene Datei schließen, keine weiteren Einträge öffnen.
 * - README.md ist der LETZTE Eintrag: erst dann stehen die Zahlen der
 *   umgeschriebenen und nicht aufgelösten Verweise fest.
 */
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";

import yazl from "yazl";

import type { ContentReference } from "@/lib/content/reference-parse";
import { blobPath } from "@/lib/content/storage";
import { prisma } from "@/lib/prisma";

import { linksJson, linksMarkdown, noteDocument, readmeMarkdown, reposMarkdown, tasksMarkdown, type ArchiveStats } from "./documents";
import { assertSafeZipPath, isPrecompressed } from "./names";
import { rewriteReferences, type ExportTarget } from "./rewrite";
import type { ExportPlan } from "./types";

export type ExportArchive = {
  /** ZIP-Daten (Node-Stream). */
  stream: Readable;
  /** Erfüllt nach dem letzten Byte; abgelehnt bei Abbruch oder Fehler. */
  done: Promise<ArchiveStats>;
  /** Sofort abbrechen (schließt offene Dateien). */
  abort: (reason?: Error) => void;
};

export class ExportAbortedError extends Error {
  constructor() {
    super("Export abgebrochen.");
    this.name = "ExportAbortedError";
  }
}

type Opener = () => Promise<Readable>;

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

export type ArchiveOptions = {
  signal?: AbortSignal;
  /** Nur für Tests: jeder geöffnete Datenstrom (prüft, dass ein Abbruch alles schließt). */
  onStreamOpened?: (stream: Readable) => void;
};

export function createExportArchive(plan: ExportPlan, opts: ArchiveOptions = {}): ExportArchive {
  const zip = new yazl.ZipFile();
  const output = zip.outputStream as unknown as Readable;
  const stats: ArchiveStats = { rewritten: 0, unresolved: 0, missingFiles: [], vanished: 0 };

  let current: Readable | null = null;
  let finished = false;
  let aborted = false;
  let settle: { resolve: (s: ArchiveStats) => void; reject: (e: Error) => void };
  const done = new Promise<ArchiveStats>((resolve, reject) => {
    settle = { resolve, reject };
  });
  // Ohne Abnehmer darf eine Ablehnung nicht als unhandledRejection enden.
  done.catch(() => undefined);

  const abort = (reason?: Error) => {
    if (aborted || finished) return;
    aborted = true;
    current?.destroy();
    current = null;
    output.destroy();
    settle.reject(reason ?? new ExportAbortedError());
  };

  opts.signal?.addEventListener("abort", () => abort(), { once: true });
  if (opts.signal?.aborted) queueMicrotask(() => abort());
  zip.on("error", (err: Error) => abort(err));
  output.once("end", () => {
    finished = true;
    settle.resolve(stats);
  });
  // Abnehmer hat den Strom zerstört (Client getrennt, Web-Stream abgebrochen).
  output.once("close", () => {
    if (!finished) abort();
  });

  /** Eintrag, dessen Inhalt erst bei Bedarf entsteht. */
  const add = (path: string, open: Opener, options: { compress: boolean; mtime: Date }) => {
    assertSafeZipPath(path);
    zip.addReadStreamLazy(path, options, (cb: (err: Error | null, stream: NodeJS.ReadableStream) => void) => {
      if (aborted) return; // nichts mehr öffnen; der Ausgabestrom ist schon zu
      open().then(
        (stream) => {
          if (aborted) {
            stream.destroy();
            return;
          }
          current = stream;
          opts.onStreamOpened?.(stream);
          stream.once("error", (err) => abort(err));
          stream.once("close", () => {
            if (current === stream) current = null;
          });
          cb(null, stream);
        },
        (err: Error) => abort(err),
      );
    });
  };
  const text = (s: string): Readable => Readable.from([Buffer.from(s, "utf8")]);

  // Ziele der Verweise: alles, was im Archiv liegt.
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
    if (place.linksMd) add(place.linksMd, async () => text(linksMarkdown(place)), { compress: true, mtime: plan.createdAt });
    if (place.linksJson) add(place.linksJson, async () => text(linksJson(place)), { compress: true, mtime: plan.createdAt });
    const tasksMd = place.tasksMd;
    if (tasksMd) add(tasksMd, async () => text(tasksMarkdown(place, tasksMd)), { compress: true, mtime: plan.createdAt });
    if (place.reposMd) add(place.reposMd, async () => text(reposMarkdown(place)), { compress: true, mtime: plan.createdAt });
  }
  add("README.md", async () => text(readmeMarkdown(plan, stats)), { compress: true, mtime: plan.createdAt });
  zip.end();

  return { stream: output, done, abort };
}
