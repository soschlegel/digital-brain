/**
 * Whisper-Modelle für die Transkription auf dem Server (whisper.cpp,
 * GGML-Format). Das Modell steckt NICHT im Image: Ein Admin wählt die Größe
 * und lädt die Datei mit einem ausdrücklichen Klick nach
 * DATA_DIR/models/. Quelle ist der offizielle Modell-Speicher des
 * whisper.cpp-Projekts auf Hugging Face (ggerganov/whisper.cpp, Lizenz MIT),
 * festgelegt auf einen Commit. Größe und SHA-256 stehen fest im Code und
 * werden beim Laden geprüft — eine andere Datei wird verworfen.
 *
 * Abruf: nur https, nur Hosts von Hugging Face (Weiterleitungen auf deren
 * CDN werden einzeln geprüft, höchstens 5), keine Zugangsdaten, Zeitlimit,
 * Abbruch bei Überschreiten der erwarteten Größe. Geschrieben wird in eine
 * temporäre Datei, erst nach bestandener Prüfung umbenannt.
 */
import { createHash, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

import { isTestDatabase } from "@/lib/auth/dev-login";
import { dataPath } from "@/lib/data-dir";

export const WHISPER_MODEL_NAMES = ["tiny", "base", "small"] as const;
export type WhisperModelName = (typeof WHISPER_MODEL_NAMES)[number];

/** Commit des Modell-Speichers (huggingface.co/ggerganov/whisper.cpp), nachgeschlagen am 07.12.2026. */
export const MODEL_REVISION = "5359861c739e955e79d9a303bcbc70fb988958b1";
const MODEL_BASE = `https://huggingface.co/ggerganov/whisper.cpp/resolve/${MODEL_REVISION}`;

export type WhisperModel = {
  name: WhisperModelName;
  file: string;
  bytes: number;
  sha256: string;
  /** Oberfläche: grobe Einordnung (Richtwerte, siehe docs/betrieb/transkription.md). */
  label: string;
  hint: string;
};

/**
 * Mehrsprachige Modelle (nicht die `.en`-Varianten), volle Genauigkeit.
 * Größen und SHA-256 aus den LFS-Angaben des Modell-Speichers.
 */
export const WHISPER_MODELS: Record<WhisperModelName, WhisperModel> = {
  tiny: {
    name: "tiny",
    file: "ggml-tiny.bin",
    bytes: 77_691_713,
    sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
    label: "tiny (75 MB)",
    hint: "am schnellsten, Fehler häufiger; wenig Speicher (Richtwert unter 400 MB)",
  },
  base: {
    name: "base",
    file: "ggml-base.bin",
    bytes: 147_951_465,
    sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
    label: "base (141 MB)",
    hint: "guter Mittelweg; Richtwert etwa doppelt so lange wie tiny, unter 500 MB Speicher",
  },
  small: {
    name: "small",
    file: "ggml-small.bin",
    bytes: 487_601_967,
    sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    label: "small (465 MB)",
    hint: "deutlich genauer, aber auf einer NAS-CPU oft langsamer als Echtzeit; Richtwert rund 1 GB Speicher",
  },
};

export function isModelName(v: unknown): v is WhisperModelName {
  return typeof v === "string" && (WHISPER_MODEL_NAMES as readonly string[]).includes(v);
}

export function modelsDir(): string {
  return dataPath("models");
}

export function modelPath(name: WhisperModelName): string {
  return path.join(modelsDir(), WHISPER_MODELS[name].file);
}

/** Liegt das Modell vollständig da? (Größe passt; die Prüfsumme wurde beim Laden geprüft.) */
export async function modelPresent(name: WhisperModelName): Promise<boolean> {
  try {
    const s = await stat(modelPath(name));
    return s.isFile() && s.size === expectedOf(name).bytes;
  } catch {
    return false;
  }
}

/** Erlaubte Hosts: Hugging Face und dessen CDN. */
export function allowedModelHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === "huggingface.co" || h.endsWith(".huggingface.co") || h === "hf.co" || h.endsWith(".hf.co");
}

/**
 * Nur Tests: Modelle von einem lokalen Schein-Server (127.0.0.1 mit Port)
 * mit dort bekannter Prüfsumme — wirkt nur mit einer Test-Datenbank.
 */
function testOverride(env: Record<string, string | undefined> = process.env): { origin: string; sha256: string; bytes: number } | null {
  const origin = env.TRANSCRIPTION_MODEL_TEST_ORIGIN?.trim();
  const sha = env.TRANSCRIPTION_MODEL_TEST_SHA256?.trim();
  const bytes = Number(env.TRANSCRIPTION_MODEL_TEST_BYTES);
  if (!origin || !sha || !Number.isSafeInteger(bytes) || !isTestDatabase(env.DATABASE_URL)) return null;
  try {
    const u = new URL(origin);
    if (u.protocol === "http:" && u.hostname === "127.0.0.1" && u.port && /^[0-9a-f]{64}$/.test(sha)) return { origin: u.origin, sha256: sha, bytes };
  } catch {
    // ungültig = keine Ausnahme
  }
  return null;
}

/** Erwartete Größe und Prüfsumme (im Test die des Schein-Servers). */
export function expectedOf(name: WhisperModelName, env: Record<string, string | undefined> = process.env): { url: string; sha256: string; bytes: number } {
  const t = testOverride(env);
  const m = WHISPER_MODELS[name];
  if (t) return { url: `${t.origin}/${m.file}`, sha256: t.sha256, bytes: t.bytes };
  return { url: `${MODEL_BASE}/${m.file}`, sha256: m.sha256, bytes: m.bytes };
}

export class ModelDownloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelDownloadError";
  }
}

export type DownloadDeps = {
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
  signal?: AbortSignal;
  timeoutMs?: number;
  onProgress?: (bytes: number, total: number) => void;
};

/** Prüft eine Adresse für den Modellabruf (Ziel und jede Weiterleitung). */
export function checkModelUrl(raw: string, env: Record<string, string | undefined> = process.env): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new ModelDownloadError("Ungültige Adresse beim Modellabruf.");
  }
  if (u.username || u.password) throw new ModelDownloadError("Adresse mit Zugangsdaten abgelehnt.");
  const t = testOverride(env);
  if (t && u.origin === t.origin) return u;
  if (u.protocol !== "https:" || !allowedModelHost(u.hostname) || (u.port && u.port !== "443")) {
    throw new ModelDownloadError(`Abruf von ${u.host} ist nicht erlaubt (nur Hugging Face über https).`);
  }
  return u;
}

/**
 * Lädt ein Modell nach DATA_DIR/models/ und prüft Größe und SHA-256.
 * Läuft im Worker (Job `transcription.model.download`).
 */
export async function downloadModel(name: WhisperModelName, deps: DownloadDeps = {}): Promise<{ bytes: number; sha256: string }> {
  const env = deps.env ?? process.env;
  const expected = expectedOf(name, env);
  const doFetch = deps.fetch ?? fetch;
  const timeout = AbortSignal.timeout(deps.timeoutMs ?? 60 * 60_000);
  const signal = deps.signal ? AbortSignal.any([deps.signal, timeout]) : timeout;
  await mkdir(modelsDir(), { recursive: true });
  const tmp = path.join(modelsDir(), `.${WHISPER_MODELS[name].file}.${randomBytes(6).toString("hex")}.tmp`);

  let url = checkModelUrl(expected.url, env);
  let res: Response | null = null;
  for (let hop = 0; hop <= 5; hop++) {
    res = await doFetch(url, { redirect: "manual", signal, headers: { "User-Agent": "DigitalBrain-Modellabruf/1.0", Accept: "application/octet-stream" } });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel().catch(() => undefined);
      if (!loc) throw new ModelDownloadError("Weiterleitung ohne Ziel.");
      if (hop === 5) throw new ModelDownloadError("Zu viele Weiterleitungen.");
      url = checkModelUrl(new URL(loc, url).toString(), env);
      continue;
    }
    break;
  }
  if (!res || !res.ok || !res.body) {
    await res?.body?.cancel().catch(() => undefined);
    throw new ModelDownloadError(`Modell nicht abrufbar (HTTP ${res?.status ?? "?"}).`);
  }
  const announced = Number(res.headers.get("content-length"));
  if (Number.isFinite(announced) && announced > 0 && announced !== expected.bytes) {
    await res.body.cancel().catch(() => undefined);
    throw new ModelDownloadError("Die angebotene Datei hat nicht die erwartete Größe — verworfen.");
  }

  const hash = createHash("sha256");
  let bytes = 0;
  let lastReport = 0;
  const out = createWriteStream(tmp, { flags: "wx" });
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > expected.bytes) {
        await reader.cancel().catch(() => undefined);
        throw new ModelDownloadError("Die Datei ist größer als erwartet — verworfen.");
      }
      hash.update(value);
      if (!out.write(value)) await new Promise<void>((r) => out.once("drain", () => r()));
      if (deps.onProgress && Date.now() - lastReport > 1000) {
        lastReport = Date.now();
        deps.onProgress(bytes, expected.bytes);
      }
    }
    await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
    const sha = hash.digest("hex");
    if (bytes !== expected.bytes || sha !== expected.sha256) throw new ModelDownloadError("Prüfsumme stimmt nicht — die Datei wurde verworfen.");
    await rename(tmp, modelPath(name));
    deps.onProgress?.(bytes, expected.bytes);
    return { bytes, sha256: sha };
  } catch (err) {
    out.destroy();
    await rm(tmp, { force: true }).catch(() => undefined);
    if (err instanceof ModelDownloadError) throw err;
    if (signal.aborted) throw new ModelDownloadError(timeout.aborted ? "Zeitlimit beim Modellabruf überschritten." : "Abruf abgebrochen.");
    throw new ModelDownloadError(`Abruf fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Modelldatei löschen (Admin). */
export async function removeModel(name: WhisperModelName): Promise<void> {
  await rm(modelPath(name), { force: true });
}
