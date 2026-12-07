/**
 * Weg A: Transkription über einen KI-Endpunkt mit OpenAI-kompatibler
 * Schnittstelle — `POST …/v1/audio/transcriptions` (multipart: `file`,
 * `model`, optional `language`, `response_format`). Passt zu OpenAI selbst,
 * speaches (früher faster-whisper-server), LocalAI, dem `whisper-server` von
 * whisper.cpp (mit `--inference-path /v1/audio/transcriptions`) u. a.
 *
 * Angefragt wird `verbose_json` (Abschnitte mit Zeitmarken). Lehnt der
 * Dienst das ab (manche Modelle kennen nur `json`/`text`), folgt EIN
 * zweiter Versuch mit `json` — dann gibt es nur einen Abschnitt je Teil der
 * Aufnahme (Zeitmarke = Beginn des Teils).
 *
 * Wie lib/llm/client.ts: nur `fetch`, keine Weiterleitungen, Zeitlimit,
 * begrenzte Antwort, Schlüssel nur in der Kopfzeile. Fehlerarten aus
 * lib/llm/errors.ts — „Endpunkt nicht verfügbar“ lässt den Job warten.
 */
import { LlmError, type LlmErrorKind } from "@/lib/llm/errors";
import { endpointUrl } from "@/lib/llm/url";

import { parseTranscriptionResponse, type ParsedTranscript } from "./parse";

/** Größte Antwort (Bytes) — ein Transkript von 10 Minuten ist weit kleiner. */
export const MAX_TRANSCRIPTION_RESPONSE = 8 * 1024 * 1024;

export type TranscriptionTarget = { baseUrl: string; model: string; apiKey: string | null; timeoutMs: number };

export type EndpointDeps = { fetch?: typeof fetch };

function kindForStatus(status: number): LlmErrorKind {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 429 || status === 529) return "rate_limited";
  if (status === 413) return "too_large";
  if (status === 408) return "timeout";
  if (status >= 500) return "server";
  if (status >= 300 && status < 400) return "invalid";
  return "rejected";
}

async function readLimited(res: Response, max: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw new LlmError("too_large", "Antwort zu groß");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function detailOf(text: string): string | undefined {
  try {
    const j = JSON.parse(text) as { error?: unknown; detail?: unknown };
    if (typeof j.error === "string") return j.error;
    if (j.error && typeof j.error === "object" && typeof (j.error as { message?: unknown }).message === "string") return (j.error as { message: string }).message;
    if (typeof j.detail === "string") return j.detail;
  } catch {
    // kein JSON
  }
  return text.trim() ? text.trim().slice(0, 200) : undefined;
}

function retryAfterMs(res: Response): number | null {
  const s = Number(res.headers.get("retry-after"));
  return Number.isFinite(s) && s >= 0 ? Math.min(s * 1000, 3_600_000) : null;
}

/**
 * Einen Teil der Aufnahme (WAV) transkribieren. `duration` dient nur als
 * Ende des einzigen Abschnitts, wenn der Dienst keine Zeitmarken liefert.
 */
export async function transcribeViaEndpoint(
  target: TranscriptionTarget,
  wav: Uint8Array,
  opts: { language: string | null; duration: number; signal?: AbortSignal; fileName?: string },
  deps: EndpointDeps = {},
): Promise<ParsedTranscript & { segmented: boolean }> {
  const doFetch = deps.fetch ?? fetch;
  const url = endpointUrl(target.baseUrl, "audio/transcriptions");
  const attempt = async (format: "verbose_json" | "json") => {
    const timeout = AbortSignal.timeout(target.timeoutMs);
    const signal = opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout;
    const form = new FormData();
    form.append("file", new Blob([wav as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), opts.fileName ?? "audio.wav");
    form.append("model", target.model);
    form.append("response_format", format);
    if (format === "verbose_json") form.append("timestamp_granularities[]", "segment");
    if (opts.language) form.append("language", opts.language);
    const headers: Record<string, string> = { Accept: "application/json, text/plain" };
    if (target.apiKey) headers.Authorization = `Bearer ${target.apiKey}`;
    let res: Response;
    try {
      res = await doFetch(url, { method: "POST", body: form, headers, redirect: "manual", signal, cache: "no-store" });
    } catch (err) {
      if (opts.signal?.aborted) throw new LlmError("aborted");
      if (timeout.aborted) throw new LlmError("timeout");
      const name = err instanceof Error ? err.name : "";
      throw new LlmError(name === "TimeoutError" ? "timeout" : "unreachable");
    }
    const body = await readLimited(res, MAX_TRANSCRIPTION_RESPONSE).catch((e: unknown) => {
      if (opts.signal?.aborted) throw new LlmError("aborted");
      if (timeout.aborted) throw new LlmError("timeout");
      throw e;
    });
    return { res, body };
  };

  let { res, body } = await attempt("verbose_json");
  let segmented = true;
  // 400/415/422: Format unbekannt → einmal mit `json`.
  if (res.status === 400 || res.status === 415 || res.status === 422) {
    ({ res, body } = await attempt("json"));
    segmented = false;
  }
  if (res.status < 200 || res.status >= 300) {
    const kind = kindForStatus(res.status);
    throw new LlmError(kind, kind === "invalid" ? `Weiterleitung (HTTP ${res.status}) wird nicht verfolgt` : (detailOf(body) ?? `HTTP ${res.status}`), retryAfterMs(res));
  }
  const parsed = parseTranscriptionResponse(body, res.headers.get("content-type"), opts.duration);
  if (!parsed) throw new LlmError("invalid", "kein Transkript in der Antwort");
  return { ...parsed, segmented: segmented && parsed.segments.length > 0 };
}
