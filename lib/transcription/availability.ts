/**
 * Sind die externen Programme vorhanden und startbar? Gemeinsam für die
 * Transkription (ffmpeg, whisper-cli) und die Texterkennung (tesseract,
 * pdftoppm; lib/ocr/settings.ts).
 */
import { runTool, toolBin, ToolError, type ToolName } from "./tools";

const PROBE_TIMEOUT_MS = 10_000;
const CACHE_MS = 60_000;

const availability = new Map<string, { ok: boolean; at: number }>();

/**
 * Probestart mit harmlosen Argumenten (Version, Hilfe), kurzes Zeitlimit,
 * 60 s zwischengespeichert.
 *
 * „Nicht vorhanden“ heißt nur: Programm nicht gefunden. Als vorhanden zählt
 *  - ein Ende mit Code ≠ 0 (`whisper-cli --help`, `pdftoppm -v` je nach
 *    Version) — gestartet ist es trotzdem;
 *  - das Zeitlimit: Mit nice 19 braucht der Start auf einem ausgelasteten
 *    Rechner auch mal über 10 s (#142). „Nicht vorhanden“ ließe eine
 *    Transkription endgültig scheitern bzw. die Erkennung eines Scans aus.
 *    Ein Programm, das wirklich hängt, beendet das Zeitlimit des
 *    eigentlichen Laufs; der Auftrag endet dann mit Meldung.
 */
export async function programStarts(bin: string, args: readonly string[], env: Record<string, string | undefined> = process.env, timeoutMs = PROBE_TIMEOUT_MS): Promise<boolean> {
  const cached = availability.get(bin);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.ok;
  let ok = false;
  try {
    await runTool(bin, args, { timeoutMs, env, maxStdout: 4096 });
    ok = true;
  } catch (err) {
    ok = err instanceof ToolError && (err.kind === "failed" || err.kind === "timeout");
  }
  availability.set(bin, { ok, at: Date.now() });
  return ok;
}

export function toolAvailable(name: ToolName, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  return programStarts(toolBin(name, env), [name === "whisper" ? "--help" : "-version"], env);
}

/** Nur für Tests. */
export function resetToolAvailability(): void {
  availability.clear();
}
