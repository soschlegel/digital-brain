/**
 * Eine PDF-Seite mit `pdftoppm` in ein Bild umwandeln — gemeinsam für
 * Texterkennung (./run.ts) und Bildmodell (lib/llm/vision.ts), damit beide
 * eine kaputte Seite gleich behandeln: Sie kostet nur diese Seite, nicht die
 * ganze Datei (Issue #176).
 */
import { stat } from "node:fs/promises";

import { runTool, ToolError, type RunToolOptions } from "@/lib/transcription/tools";

import { ocrBin } from "./config";

export type RasterResult =
  /**
   * `damaged`: pdftoppm meldete Fehler und lieferte trotzdem ein Bild — so
   * endet es bei zerstörten Bilddaten (Exit 0, Bild leer). Fehlt dann auch der
   * Text, ist die Seite unlesbar, nicht leer.
   */
  | { kind: "ok"; file: string; bytes: number; damaged: boolean }
  /** Die geratene Seite liegt hinter dem Ende des PDFs. */
  | { kind: "end" }
  /** `reason` in Anwendersprache, `detail` fürs Protokoll. */
  | { kind: "failed"; reason: string; detail: string; cause: "timeout" | "missing" | "failed" };

/** Grund für eine Seite mit `damaged`, auf der nichts zu lesen war. */
export const DAMAGED_PAGE = "Die Seite ist vermutlich beschädigt";

/** Fehlermeldungen von pdftoppm; bloße Warnungen kommen auch bei heilen PDFs vor. */
function hasErrors(stderr: string): boolean {
  return stderr.split(/\r?\n/).some((l) => l.trim() && !/^\s*Syntax Warning/i.test(l));
}

/** So meldet pdftoppm eine Seite hinter dem Ende (auch in der Fassung im Image nachgestellt). */
const PAST_END = /wrong page range given/i;

/**
 * `args` von `pdftoppmArgs` bzw. `visionPdftoppmArgs`; wirft nur beim Abbruch.
 * `lengthKnown`: Die Seite gibt es laut Auszug — findet pdftoppm sie nicht
 * (beschädigtes PDF), ist sie unlesbar und nicht das Ende.
 */
export async function rasterizePage(args: readonly string[], outBase: string, opts: Pick<RunToolOptions, "timeoutMs" | "signal"> & { env: Record<string, string | undefined>; lengthKnown: boolean }): Promise<RasterResult> {
  const file = `${outBase}.png`;
  try {
    const { stderr } = await runTool(ocrBin("pdftoppm", opts.env), args, { timeoutMs: opts.timeoutMs, signal: opts.signal, env: opts.env, maxStdout: 4096 });
    // Bei manchen Schäden endet pdftoppm ohne Fehler, aber auch ohne Bild.
    return { kind: "ok", file, bytes: (await stat(file)).size, damaged: hasErrors(stderr) };
  } catch (err) {
    if (err instanceof ToolError && err.kind === "aborted") throw err;
    const detail = err instanceof Error ? err.message : String(err);
    if (!opts.lengthKnown && PAST_END.test(detail)) return { kind: "end" };
    const cause = err instanceof ToolError && (err.kind === "timeout" || err.kind === "missing") ? err.kind : "failed";
    return { kind: "failed", reason: cause === "timeout" ? "Es dauerte zu lange" : "Umwandeln in ein Bild fehlgeschlagen", detail, cause };
  }
}
