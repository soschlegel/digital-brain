/**
 * ZIP des Exports gestreamt erzeugen (yazl). Beschreibung:
 * docs/komponenten/export.md.
 *
 * - Nie alles im Speicher: Jeder Eintrag wird erst geöffnet bzw. aus der
 *   Datenbank geladen, wenn er an der Reihe ist (addReadStreamLazy) —
 *   gleichzeitig offen ist höchstens EINE Datei bzw. EINE Notiz/Grafik.
 *   Dateien fließen als Stream aus der Ablage ins ZIP. Die Einträge selbst
 *   (Pfade, Inhalte, Verweise, README) liefert entries.ts — dieselbe Quelle
 *   nutzt die Sicherung nach GitHub.
 * - Gegendruck: yazl verbindet die Quelle per pipe mit dem Ausgabestrom;
 *   liest der Client langsam, pausiert die Quelle.
 * - Komprimieren über zlib-Streams (Threadpool, blockiert den Server nicht);
 *   bereits komprimierte Formate nur speichern.
 * - Abbruch (Client trennt, AbortSignal, Fehler): sofort aufhören, die
 *   gerade offene Datei schließen, keine weiteren Einträge öffnen.
 */
import type { Readable } from "node:stream";

import yazl from "yazl";

import type { ArchiveStats } from "./documents";
import { exportEntries, newArchiveStats } from "./entries";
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

export type ArchiveOptions = {
  signal?: AbortSignal;
  /** Nur für Tests: jeder geöffnete Datenstrom (prüft, dass ein Abbruch alles schließt). */
  onStreamOpened?: (stream: Readable) => void;
};

export function createExportArchive(plan: ExportPlan, opts: ArchiveOptions = {}): ExportArchive {
  const zip = new yazl.ZipFile();
  const output = zip.outputStream as unknown as Readable;
  const stats = newArchiveStats();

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

  for (const entry of exportEntries(plan, stats)) {
    zip.addReadStreamLazy(entry.path, { compress: entry.compress, mtime: entry.mtime }, (cb: (err: Error | null, stream: NodeJS.ReadableStream) => void) => {
      if (aborted) return; // nichts mehr öffnen; der Ausgabestrom ist schon zu
      entry.open().then(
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
  }
  zip.end();

  return { stream: output, done, abort };
}
