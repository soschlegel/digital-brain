/**
 * Textauszug mit Schutz für den Worker: PDF und DOCX laufen (falls
 * eingeschaltet, lib/compute/host.ts) in einem eigenen Thread mit Zeitlimit
 * und Speichergrenze. Was dort scheitert, ist „nicht indexierbar“ mit Grund —
 * ein Wiederholen änderte an derselben Datei nichts.
 */
import { runCompute } from "@/lib/compute/host";
import { fileKind } from "@/lib/content/mime";

import { extractFromBuffer, type ExtractResult } from "./extract";

/** Zeitlimit für den Auszug einer Datei (pdf.js bzw. mammoth). */
export const EXTRACT_TIMEOUT_MS = 180_000;
/** Speichergrenze des Auszug-Threads. */
export const EXTRACT_MEMORY_MB = 1024;

export async function extractDocument(buf: Buffer, meta: { name: string; mimeType: string }, opts: { signal?: AbortSignal } = {}): Promise<ExtractResult> {
  const kind = fileKind(meta.name, meta.mimeType);
  if (kind !== "pdf" && kind !== "docx") return extractFromBuffer(buf, meta);
  const res = await runCompute(
    "extract",
    { data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), name: meta.name, mimeType: meta.mimeType },
    { timeoutMs: EXTRACT_TIMEOUT_MS, maxMemoryMb: EXTRACT_MEMORY_MB, signal: opts.signal },
  );
  if (res.ok) return res.value;
  if (res.kind === "aborted") throw opts.signal?.reason instanceof Error ? opts.signal.reason : new Error("Abgebrochen.");
  const what = kind === "pdf" ? "PDF" : "Word-Dokument";
  if (res.kind === "timeout") return { ok: false, reason: `${what} ließ sich nicht in der vorgesehenen Zeit auslesen.` };
  if (res.kind === "memory") return { ok: false, reason: `${what} ist zu aufwendig zum Auslesen (Speichergrenze).` };
  // Absturz des Threads: eher ein Fehler der Umgebung — der Job darf es erneut versuchen.
  throw new Error(`Textauszug abgebrochen: ${res.message}`);
}
