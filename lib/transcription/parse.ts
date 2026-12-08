/**
 * Reine Funktionen der Transkription (tests/transcription/pure.test.ts):
 * Antworten lesen (OpenAI-kompatibles `verbose_json`, whisper.cpp-JSON,
 * ffprobe), Abschnitte planen und zusammenfügen, Fortschritt erkennen.
 * Alle Eingaben kommen von außen (Endpunkt, Programmausgabe) und werden mit
 * zod geprüft; Unbrauchbares ergibt null statt einer Ausnahme.
 */
import { z } from "zod";

import type { TranscriptSegment } from "./format";

/** Höchstens so viele Abschnitte je Transkript (Schutz vor Unsinn vom Endpunkt). */
export const MAX_SEGMENTS = 50_000;
/** Höchstens so viele Zeichen Text je Transkript. */
export const MAX_TRANSCRIPT_CHARS = 2_000_000;

export type ParsedTranscript = { text: string; segments: TranscriptSegment[]; language: string | null; duration: number | null };

const num = z.number().finite();

function cleanText(t: string): string {
  // Steuerzeichen außer Zeilenumbruch/Tab entfernen; Text bleibt reiner Text.
  return t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
}

function cleanLanguage(l: unknown): string | null {
  if (typeof l !== "string") return null;
  const v = l.trim().toLowerCase();
  return /^[a-z][a-z -]{1,29}$/.test(v) ? v : null;
}

/** Abschnitte ordnen, ungültige Zeiten verwerfen, Grenzen einhalten. */
export function normalizeSegments(raw: ReadonlyArray<{ start: number; end: number; text: string }>): TranscriptSegment[] {
  const out: TranscriptSegment[] = [];
  let chars = 0;
  for (const s of raw) {
    if (out.length >= MAX_SEGMENTS || chars >= MAX_TRANSCRIPT_CHARS) break;
    const text = cleanText(s.text);
    if (!text || !(s.start >= 0) || !Number.isFinite(s.end)) continue;
    const start = Math.round(s.start * 1000) / 1000;
    const end = Math.round(Math.max(s.start, s.end) * 1000) / 1000;
    out.push({ start, end, text });
    chars += text.length + 1;
  }
  return out.sort((a, b) => a.start - b.start);
}

const storedSegments = z.array(z.object({ start: num, end: num, text: z.string() }));

/** Gespeicherte Abschnitte (JSON-Spalte) lesen; Unbrauchbares ergibt eine leere Liste. */
export function segmentsFromJson(v: unknown): TranscriptSegment[] {
  const r = storedSegments.safeParse(v);
  return r.success ? r.data : [];
}

const verboseSchema = z.object({
  text: z.string().optional(),
  language: z.string().optional(),
  duration: num.optional(),
  segments: z.array(z.object({ start: num, end: num, text: z.string() })).optional(),
});

/**
 * Antwort von `POST …/audio/transcriptions`: `verbose_json` (mit Abschnitten),
 * `json` ({ text }) oder reiner Text. Ohne Abschnitte entsteht EIN Abschnitt
 * über die ganze (bekannte) Dauer.
 */
export function parseTranscriptionResponse(body: string, contentType: string | null, fallbackDuration = 0): ParsedTranscript | null {
  const trimmed = body.trim();
  if (!trimmed) return null;
  const looksJson = (contentType ?? "").includes("json") || trimmed.startsWith("{");
  if (looksJson) {
    let json: unknown;
    try {
      json = JSON.parse(trimmed);
    } catch {
      return null;
    }
    const r = verboseSchema.safeParse(json);
    if (!r.success) return null;
    const segments = normalizeSegments(r.data.segments ?? []);
    const text = cleanText(r.data.text ?? segments.map((s) => s.text).join(" "));
    if (!text && segments.length === 0) return null;
    const duration = r.data.duration ?? (segments.length ? segments[segments.length - 1].end : fallbackDuration || null);
    return {
      text,
      segments: segments.length ? segments : [{ start: 0, end: duration ?? fallbackDuration, text }],
      language: cleanLanguage(r.data.language),
      duration,
    };
  }
  const text = cleanText(trimmed).slice(0, MAX_TRANSCRIPT_CHARS);
  return { text, segments: [{ start: 0, end: fallbackDuration, text }], language: null, duration: fallbackDuration || null };
}

const whisperCppSchema = z.object({
  result: z.object({ language: z.string().optional() }).partial().optional(),
  transcription: z.array(
    z.object({
      offsets: z.object({ from: num, to: num }),
      text: z.string(),
    }),
  ),
});

/** Ausgabe von `whisper-cli -oj` (Datei `<name>.json`): Offsets in Millisekunden. */
export function parseWhisperCppJson(raw: string): ParsedTranscript | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const r = whisperCppSchema.safeParse(json);
  if (!r.success) return null;
  const segments = normalizeSegments(r.data.transcription.map((t) => ({ start: t.offsets.from / 1000, end: t.offsets.to / 1000, text: t.text })));
  return {
    text: segments.map((s) => s.text).join(" "),
    segments,
    language: cleanLanguage(r.data.result?.language),
    duration: segments.length ? segments[segments.length - 1].end : null,
  };
}

const ffprobeSchema = z.object({
  format: z.object({ duration: z.union([z.string(), num]).optional() }).partial().optional(),
  streams: z.array(z.object({ codec_type: z.string().optional() }).partial()).optional(),
});

export type ProbeResult = { duration: number | null; hasAudio: boolean; hasVideo: boolean };

/** `ffprobe -of json -show_entries format=duration:stream=codec_type`. */
export function parseFfprobe(raw: string): ProbeResult | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const r = ffprobeSchema.safeParse(json);
  if (!r.success) return null;
  const d = Number(r.data.format?.duration);
  const types = (r.data.streams ?? []).map((s) => s.codec_type);
  return { duration: Number.isFinite(d) && d >= 0 ? d : null, hasAudio: types.includes("audio"), hasVideo: types.includes("video") };
}

/** Fortschritt aus einer Zeile von `whisper-cli -pp` („… progress =  42%“). */
export function parseWhisperProgress(line: string): number | null {
  const m = /progress\s*=\s*(\d{1,3})\s*%/.exec(line);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 0 && n <= 100 ? n : null;
}

// ---------------------------------------------------------------------------
// Abschnitte für Endpunkte mit Größenlimit
// ---------------------------------------------------------------------------

/** WAV mit 16 kHz, mono, 16 Bit: 32 000 Byte je Sekunde (plus Kopf). */
export const WAV_BYTES_PER_SECOND = 32_000;
/** Längster Abschnitt, auch wenn der Endpunkt mehr annähme (Zeitlimit je Anfrage). */
export const MAX_CHUNK_SECONDS = 600;
/** Kürzester sinnvoller Abschnitt. */
export const MIN_CHUNK_SECONDS = 30;

/** Abschnittslänge (Sekunden), damit eine WAV-Datei unter `maxBytes` bleibt. */
export function chunkSecondsFor(maxBytes: number): number {
  const fit = Math.floor((maxBytes * 0.95 - 1024) / WAV_BYTES_PER_SECOND);
  return Math.max(MIN_CHUNK_SECONDS, Math.min(MAX_CHUNK_SECONDS, fit));
}

export type ChunkPlan = { index: number; start: number; duration: number };

/** Teilt `duration` Sekunden in Abschnitte zu höchstens `chunkSeconds` (letzter kürzer). */
export function planChunks(duration: number, chunkSeconds: number): ChunkPlan[] {
  if (!(duration > 0)) return [{ index: 0, start: 0, duration: chunkSeconds }];
  const n = Math.max(1, Math.ceil(duration / chunkSeconds - 1e-9));
  return Array.from({ length: n }, (_, i) => ({ index: i, start: i * chunkSeconds, duration: Math.min(chunkSeconds, duration - i * chunkSeconds) }));
}

/** Ergebnisse der Abschnitte zusammenfügen: Zeitmarken um den Beginn des Abschnitts verschieben. */
export function mergeChunkResults(parts: ReadonlyArray<{ offset: number; result: ParsedTranscript }>): ParsedTranscript {
  const segments: TranscriptSegment[] = [];
  let language: string | null = null;
  for (const p of [...parts].sort((a, b) => a.offset - b.offset)) {
    language ??= p.result.language;
    for (const s of p.result.segments) segments.push({ start: s.start + p.offset, end: s.end + p.offset, text: s.text });
  }
  const merged = normalizeSegments(segments);
  return { text: merged.map((s) => s.text).join(" "), segments: merged, language, duration: merged.length ? merged[merged.length - 1].end : null };
}
