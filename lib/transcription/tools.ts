/**
 * Externe Programme der Transkription: ffprobe (Dauer), ffmpeg (Tonspur,
 * 16 kHz mono) und whisper.cpp (`whisper-cli`). Die Eingabe ist NICHT
 * vertrauenswürdig (hochgeladene Datei) — deshalb:
 *
 *  - nur `spawn` mit fester Argumentliste, nie eine Shell;
 *  - in den Argumenten stehen außer festen Werten nur geprüfte Pfade unter
 *    DATA_DIR (`assertDataPath`), Zahlen und die Sprache aus einer festen Liste;
 *  - ffmpeg/ffprobe: `-nostdin`, `-protocol_whitelist file` (kein Netz, keine
 *    Pipes), `-format_whitelist` (nur Audio-/Video-Container — keine
 *    Wiedergabelisten wie HLS oder concat, die weitere Dateien nachladen
 *    könnten), Ausgabegröße begrenzt (`-fs`);
 *  - Kindprozesse mit minimaler Umgebung (keine Geheimnisse wie
 *    DATABASE_URL/AUTH_SECRET), niedriger Priorität (nice 19), Zeitlimit und
 *    Abbruch über AbortSignal (SIGKILL);
 *  - Ausgaben werden nur begrenzt gepuffert.
 *
 * Pfade der Programme: FFMPEG_BIN, FFPROBE_BIN, WHISPER_CPP_BIN (Standard:
 * `ffmpeg`, `ffprobe`, `whisper-cli` aus PATH). Endet ein Pfad auf `.mjs`,
 * startet ihn Node — das nutzen nur die Schein-Programme der Tests
 * (scripts/media-fake/), unter Windows ohne Shell.
 */
import { spawn } from "node:child_process";
import { setPriority } from "node:os";
import path from "node:path";

import { isTestDatabase } from "@/lib/auth/dev-login";
import { dataDir } from "@/lib/data-dir";

export type ToolName = "ffmpeg" | "ffprobe" | "whisper";

const DEFAULT_BIN: Record<ToolName, string> = { ffmpeg: "ffmpeg", ffprobe: "ffprobe", whisper: "whisper-cli" };
const ENV_BIN: Record<ToolName, string> = { ffmpeg: "FFMPEG_BIN", ffprobe: "FFPROBE_BIN", whisper: "WHISPER_CPP_BIN" };

/** Programmpfad aus der Umgebung (leer = Standard). */
export function toolBin(name: ToolName, env: Record<string, string | undefined> = process.env): string {
  return env[ENV_BIN[name]]?.trim() || DEFAULT_BIN[name];
}

/** Erlaubte Container (ffmpeg-Demuxer) — alles, was als Audio/Video hochgeladen wird. */
export const FORMAT_WHITELIST = "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,ogg,mp3,wav,flac,aac";

/** Erlaubte Sprachen (whisper.cpp-Kürzel); „auto“ = erkennen. */
export const LANGUAGES = ["auto", "de", "en", "fr", "es", "it", "nl", "pl", "pt", "tr", "ru", "uk", "sv", "da", "no", "fi", "cs"] as const;
export type TranscriptionLanguage = (typeof LANGUAGES)[number];

export function isLanguage(v: unknown): v is TranscriptionLanguage {
  return typeof v === "string" && (LANGUAGES as readonly string[]).includes(v);
}

/**
 * Pfad muss absolut sein und unter DATA_DIR liegen — die einzigen Pfade, die
 * in Argumentlisten stehen dürfen. Schützt auch davor, dass ein Pfad mit „-“
 * beginnt und als Option gelesen würde.
 */
export function assertDataPath(p: string, root = dataDir()): string {
  const abs = path.resolve(p);
  const base = path.resolve(root);
  if (!path.isAbsolute(p) || abs !== path.normalize(p) || !(abs === base || abs.startsWith(base + path.sep))) {
    throw new Error("Pfad liegt nicht im Datenordner.");
  }
  return abs;
}

/** ffmpeg/ffprobe sprechen Dateien über `file:` an — so kann kein Name als Protokoll gelten. */
function fileUrl(p: string): string {
  return `file:${p}`;
}

const INPUT_GUARD = ["-protocol_whitelist", "file", "-format_whitelist", FORMAT_WHITELIST] as const;

export function ffprobeArgs(input: string): string[] {
  return ["-v", "error", ...INPUT_GUARD, "-show_entries", "format=duration:stream=codec_type", "-of", "json", fileUrl(assertDataPath(input))];
}

/**
 * Tonspur als WAV, 16 kHz, mono, 16 Bit — das Format, das whisper.cpp
 * verlangt und das jeder Whisper-Endpunkt annimmt. Optional nur ein
 * Ausschnitt (`start`/`duration` in Sekunden). `maxBytes` begrenzt die
 * Ausgabe (`-fs`).
 */
export function ffmpegArgs(opts: { input: string; output: string; start?: number; duration?: number; threads: number; maxBytes: number }): string[] {
  const seek = opts.start !== undefined && opts.start !== 0 ? ["-ss", secondsArg(opts.start)] : [];
  const len = opts.duration !== undefined ? ["-t", secondsArg(opts.duration)] : [];
  return [
    "-nostdin",
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    ...INPUT_GUARD,
    ...seek,
    ...len,
    "-i",
    fileUrl(assertDataPath(opts.input)),
    "-map",
    "0:a:0",
    "-vn",
    "-sn",
    "-dn",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-c:a",
    "pcm_s16le",
    "-threads",
    String(intArg(opts.threads, 1, 64)),
    "-fs",
    String(intArg(opts.maxBytes, 1024, Number.MAX_SAFE_INTEGER)),
    "-f",
    "wav",
    fileUrl(assertDataPath(opts.output)),
  ];
}

/** whisper.cpp: JSON-Ausgabe nach `<outBase>.json`, Fortschritt auf stderr. */
export function whisperArgs(opts: { model: string; input: string; outBase: string; threads: number; language: TranscriptionLanguage }): string[] {
  if (!isLanguage(opts.language)) throw new Error("Unbekannte Sprache.");
  return [
    "-m",
    assertDataPath(opts.model),
    "-f",
    assertDataPath(opts.input),
    "-l",
    opts.language,
    "-t",
    String(intArg(opts.threads, 1, 64)),
    "-oj",
    "-of",
    assertDataPath(opts.outBase),
    "-pp",
    "-np",
  ];
}

function secondsArg(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) throw new Error("Ungültige Zeitangabe.");
  return n.toFixed(3);
}

function intArg(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) throw new Error("Ungültige Zahl.");
  return Math.min(max, Math.max(min, Math.floor(n)));
}

// ---------------------------------------------------------------------------
// Ausführen
// ---------------------------------------------------------------------------

export class ToolError extends Error {
  constructor(
    readonly kind: "missing" | "timeout" | "aborted" | "failed",
    message: string,
  ) {
    super(message);
    this.name = "ToolError";
  }
}

export type RunToolOptions = {
  timeoutMs: number;
  signal?: AbortSignal;
  /** Jede Zeile der Fehlerausgabe (Fortschritt). */
  onStderrLine?: (line: string) => void;
  /** Höchstens so viel Standardausgabe aufheben (Bytes). */
  maxStdout?: number;
  env?: Record<string, string | undefined>;
};

/**
 * Umgebung der Kindprozesse: nur, was ein Programm zum Laufen braucht. Die
 * Schein-Programme der Tests bekommen zusätzlich `TRANSCRIBE_TEST_*` — nur
 * mit einer Test-Datenbank.
 */
export function childEnv(env: Record<string, string | undefined> = process.env): Record<string, string> {
  const keep = ["PATH", "Path", "PATHEXT", "SystemRoot", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR", "HOME", "LANG", "LC_ALL", "TZ"];
  // Texterkennung (lib/ocr): Threads begrenzen, Sprachdaten finden.
  keep.push("OMP_THREAD_LIMIT", "TESSDATA_PREFIX");
  const out: Record<string, string> = {};
  for (const k of keep) if (env[k] !== undefined) out[k] = env[k]!;
  if (isTestDatabase(env.DATABASE_URL)) {
    for (const [k, v] of Object.entries(env)) if ((k.startsWith("TRANSCRIBE_TEST_") || k.startsWith("OCR_TEST_")) && v !== undefined) out[k] = v;
  }
  return out;
}

/** Befehl und Argumente; `.mjs`-Programme (Test-Schein) startet Node. */
export function commandFor(bin: string, args: readonly string[]): { command: string; args: string[] } {
  if (bin.endsWith(".mjs")) return { command: process.execPath, args: [bin, ...args] };
  return { command: bin, args: [...args] };
}

export type ToolResult = { stdout: string; stderr: string };

export function runTool(bin: string, args: readonly string[], opts: RunToolOptions): Promise<ToolResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new ToolError("aborted", "Abgebrochen."));
    const { command, args: argv } = commandFor(bin, args);
    const child = spawn(command, argv, { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: childEnv(opts.env) as NodeJS.ProcessEnv });
    // Niedrige Priorität: Server, Worker und Datenbank bleiben bedienbar.
    if (child.pid) {
      try {
        setPriority(child.pid, 19);
      } catch {
        // nicht überall erlaubt (z. B. Windows ohne Rechte) — dann eben normal
      }
    }
    const maxOut = opts.maxStdout ?? 1024 * 1024;
    let stdout = "";
    let stderr = "";
    let lineBuf = "";
    let settled = false;
    let reason: ToolError | null = null;
    const kill = (why: ToolError) => {
      reason ??= why;
      child.kill("SIGKILL");
    };
    const timer = setTimeout(() => kill(new ToolError("timeout", "Zeitlimit überschritten.")), opts.timeoutMs);
    const onAbort = () => kill(new ToolError("aborted", "Abgebrochen."));
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d: string) => {
      if (stdout.length < maxOut) stdout += d.slice(0, maxOut - stdout.length);
    });
    child.stderr.on("data", (d: string) => {
      if (stderr.length < 64 * 1024) stderr += d.slice(0, 64 * 1024 - stderr.length);
      if (!opts.onStderrLine) return;
      lineBuf += d;
      const lines = lineBuf.split(/\r?\n|\r/);
      lineBuf = lines.pop() ?? "";
      for (const l of lines) opts.onStderrLine(l);
    });
    const finish = (err: Error | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      if (err) reject(err);
      else resolve({ stdout, stderr });
    };
    child.on("error", (err: NodeJS.ErrnoException) => {
      finish(err.code === "ENOENT" ? new ToolError("missing", `Programm nicht gefunden: ${path.basename(bin)}`) : new ToolError("failed", err.message));
    });
    child.on("close", (code) => {
      if (lineBuf && opts.onStderrLine) opts.onStderrLine(lineBuf);
      if (reason) return finish(reason);
      if (code === 0) return finish(null);
      const detail = stderr.trim().split(/\r?\n/).slice(-3).join(" ").slice(0, 300);
      finish(new ToolError("failed", `${path.basename(bin)} beendet mit Code ${code}${detail ? `: ${detail}` : ""}`));
    });
  });
}

const availability = new Map<string, { ok: boolean; at: number }>();

/**
 * Ist das Programm vorhanden und startbar? (`-version` bzw. `--help`, kurzes
 * Zeitlimit, 60 s zwischengespeichert.)
 */
export async function toolAvailable(name: ToolName, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  const bin = toolBin(name, env);
  const cached = availability.get(bin);
  if (cached && Date.now() - cached.at < 60_000) return cached.ok;
  let ok = false;
  try {
    await runTool(bin, name === "whisper" ? ["--help"] : ["-version"], { timeoutMs: 10_000, env, maxStdout: 4096 });
    ok = true;
  } catch (err) {
    // whisper-cli --help endet je nach Version mit Code ≠ 0 — gestartet ist es trotzdem.
    ok = err instanceof ToolError && err.kind === "failed";
  }
  availability.set(bin, { ok, at: Date.now() });
  return ok;
}

/** Nur für Tests. */
export function resetToolAvailability(): void {
  availability.clear();
}
