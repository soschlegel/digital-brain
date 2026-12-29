/**
 * Schlanker HTTP-Client für LLM-Endpunkte — ohne SDK, nur `fetch`.
 *
 * Zwei Schnittstellen mit einheitlicher Oberfläche (`complete`, `stream`,
 * `test`):
 *  - OPENAI_COMPATIBLE: POST …/v1/chat/completions (Streaming als SSE mit
 *    `data: {choices:[{delta:{content}}]}` und `data: [DONE]`), Prüfung über
 *    GET …/v1/models. Deckt Ollama, LM Studio, llama.cpp, vLLM und viele
 *    Anbieter ab.
 *  - ANTHROPIC: POST …/v1/messages mit `x-api-key` und `anthropic-version`;
 *    Streaming als SSE (`content_block_delta` mit `text_delta`,
 *    `message_delta` mit `usage`, `error`). Nachgeschlagen in der offiziellen
 *    Doku (platform.claude.com/docs, API-Version 2026-10-21): Mit dieser
 *    Version sind `temperature`/`top_p`/`top_k` nicht mehr erlaubt — der
 *    Client sendet sie für keine der beiden Arten.
 *
 * Das Modell bekommt KEINE Werkzeuge (kein Function-Calling, keine
 * Aktionen): Anfragen enthalten nur System- und Nutzertext, Antworten werden
 * nur als Text gelesen. Grenzen: Zeitlimit je Anfrage, Antwortgröße,
 * Weiterleitungen werden nicht verfolgt, keine Proxy-Variablen, der
 * Schlüssel steht nur in der Kopfzeile und nie in Meldungen oder Logs.
 */
import type { LlmProvider } from "@/lib/generated/prisma/client";

import { LlmError, type LlmErrorKind } from "./errors";
import { SseParser } from "./sse";
import { chatUrl, endpointUrl } from "./url";

/** API-Version der Anthropic Messages API (Kopfzeile `anthropic-version`). */
export const ANTHROPIC_VERSION = "2026-10-21";
/** Größte Antwort ohne Streaming (Bytes) und größter gestreamter Text (Zeichen). */
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
export const MAX_STREAM_CHARS = 200_000;

export type LlmTarget = {
  provider: LlmProvider;
  baseUrl: string;
  model: string;
  /** Klartext nur im Speicher dieses Aufrufs. */
  apiKey: string | null;
  timeoutMs: number;
  maxOutputTokens: number;
};

/** Bild für Endpunkte mit Bildverständnis (Stufe 2, lib/llm/vision.ts) — Base64 ohne Präfix. */
export type LlmImage = { mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/gif"; data: string };

export type LlmRequest = {
  system: string;
  user: string;
  /** Bilder vor dem Nutzertext (nur `complete`). */
  images?: readonly LlmImage[];
  maxTokens?: number;
  signal?: AbortSignal;
};

export type LlmUsageInfo = { inputTokens: number; outputTokens: number; estimated: boolean };
export type LlmResult = { text: string; usage: LlmUsageInfo; stopReason: string | null };
export type LlmTestResult = { ok: boolean; message: string; models: string[] | null; modelListed: boolean | null; latencyMs: number };

export type LlmClientDeps = { fetch?: typeof fetch };

/**
 * Hörte das Modell an einer Längengrenze auf, statt fertig zu werden?
 * OpenAI-kompatibel meldet `finish_reason: "length"` (Ollama reicht sein
 * `done_reason` unverändert durch, auch bei vollem Kontext), Anthropic
 * `stop_reason: "max_tokens"` bzw. `"model_context_window_exceeded"`.
 * Ohne Angabe (null) gilt die Antwort als vollständig.
 */
export function stoppedAtLimit(stopReason: string | null): boolean {
  return stopReason === "length" || stopReason === "max_tokens" || stopReason === "model_context_window_exceeded";
}

/** Grobe Schätzung, wenn der Dienst keine Token-Zahlen liefert. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function retryAfterMs(res: Response): number | null {
  const h = res.headers.get("retry-after");
  if (!h) return null;
  const s = Number(h);
  if (Number.isFinite(s) && s >= 0) return Math.min(s * 1000, 3_600_000);
  const d = Date.parse(h);
  return Number.isFinite(d) ? Math.max(0, Math.min(d - Date.now(), 3_600_000)) : null;
}

function kindForStatus(status: number): LlmErrorKind {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 429 || status === 529) return "rate_limited";
  if (status === 413) return "too_large";
  if (status === 408) return "timeout";
  if (status >= 500) return "server";
  if (status >= 300 && status < 400) return "invalid";
  return "rejected";
}

/** Fehlertext aus der Antwort des Dienstes (beide Formate: {error:{message}} bzw. {error:"…"}). */
function errorDetail(json: unknown): string | undefined {
  if (!json || typeof json !== "object") return undefined;
  const e = (json as { error?: unknown }).error;
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") return (e as { message: string }).message;
  return undefined;
}

/** Liest den Rumpf höchstens bis `max` Bytes (sonst too_large). */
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

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

type Signals = { signal: AbortSignal; timeout: AbortSignal; external?: AbortSignal };

function signals(timeoutMs: number, external?: AbortSignal): Signals {
  const timeout = AbortSignal.timeout(timeoutMs);
  return { signal: external ? AbortSignal.any([timeout, external]) : timeout, timeout, external };
}

function mapThrown(err: unknown, s: Signals): LlmError {
  if (err instanceof LlmError) return err;
  if (s.external?.aborted) return new LlmError("aborted");
  if (s.timeout.aborted) return new LlmError("timeout");
  const name = err instanceof Error ? err.name : "";
  if (name === "AbortError" || name === "TimeoutError") return new LlmError("timeout");
  return new LlmError("unreachable");
}

export function createLlmClient(target: LlmTarget, deps: LlmClientDeps = {}) {
  const doFetch = deps.fetch ?? fetch;
  const anthropic = target.provider === "ANTHROPIC";

  function headers(json = true): Record<string, string> {
    const h: Record<string, string> = { Accept: "application/json, text/event-stream" };
    if (json) h["Content-Type"] = "application/json";
    if (anthropic) {
      h["anthropic-version"] = ANTHROPIC_VERSION;
      if (target.apiKey) h["x-api-key"] = target.apiKey;
    } else if (target.apiKey) {
      h.Authorization = `Bearer ${target.apiKey}`;
    }
    return h;
  }

  function body(req: LlmRequest, stream: boolean): string {
    const maxTokens = req.maxTokens ?? target.maxOutputTokens;
    const images = req.images ?? [];
    if (anthropic) {
      // Bilder als Inhaltsblöcke vor dem Text (Messages API, source.type "base64").
      const content = images.length
        ? [...images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mediaType, data: i.data } })), { type: "text", text: req.user }]
        : req.user;
      return JSON.stringify({
        model: target.model,
        max_tokens: maxTokens,
        system: req.system,
        messages: [{ role: "user", content }],
        ...(stream ? { stream: true } : {}),
      });
    }
    // OpenAI-kompatibel: Bilder als data:-Adressen (`image_url`), wie Ollama und LM Studio sie annehmen.
    const userContent = images.length
      ? [{ type: "text", text: req.user }, ...images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mediaType};base64,${i.data}` } }))]
      : req.user;
    return JSON.stringify({
      model: target.model,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: userContent },
      ],
      ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
    });
  }

  async function post(req: LlmRequest, stream: boolean, s: Signals): Promise<Response> {
    const res = await doFetch(chatUrl(target.provider, target.baseUrl), {
      method: "POST",
      headers: headers(),
      body: body(req, stream),
      redirect: "manual",
      signal: s.signal,
      cache: "no-store",
    });
    if (res.status >= 200 && res.status < 300) return res;
    const text = await readLimited(res, 64 * 1024).catch(() => "");
    const kind = kindForStatus(res.status);
    throw new LlmError(kind, kind === "invalid" ? `Weiterleitung (HTTP ${res.status}) wird nicht verfolgt` : (errorDetail(parseJson(text)) ?? `HTTP ${res.status}`), retryAfterMs(res));
  }

  function finish(text: string, usage: Partial<LlmUsageInfo>, stopReason: string | null, req: LlmRequest): LlmResult {
    if (stopReason === "refusal") throw new LlmError("rejected", "Das Modell hat die Antwort verweigert");
    const estimated = usage.inputTokens === undefined || usage.outputTokens === undefined;
    return {
      text,
      stopReason,
      usage: {
        inputTokens: usage.inputTokens ?? estimateTokens(req.system + req.user),
        outputTokens: usage.outputTokens ?? estimateTokens(text),
        estimated,
      },
    };
  }

  return {
    /** Ganze Antwort auf einmal (Hintergrund-Jobs). */
    async complete(req: LlmRequest): Promise<LlmResult> {
      const s = signals(target.timeoutMs, req.signal);
      try {
        const res = await post(req, false, s);
        const json = parseJson(await readLimited(res, MAX_RESPONSE_BYTES)) as Record<string, unknown> | null;
        if (!json || typeof json !== "object") throw new LlmError("invalid", "kein JSON");
        if (anthropic) {
          const content = Array.isArray(json.content) ? (json.content as Array<{ type?: string; text?: unknown }>) : null;
          if (!content) throw new LlmError("invalid", "Feld content fehlt");
          const text = content.filter((b) => b.type === "text" && typeof b.text === "string").map((b) => b.text as string).join("");
          const u = (json.usage ?? {}) as { input_tokens?: number; output_tokens?: number };
          return finish(text, { inputTokens: u.input_tokens, outputTokens: u.output_tokens }, typeof json.stop_reason === "string" ? json.stop_reason : null, req);
        }
        const choice = Array.isArray(json.choices) ? (json.choices[0] as { message?: { content?: unknown }; finish_reason?: unknown } | undefined) : undefined;
        if (!choice?.message) throw new LlmError("invalid", "Feld choices fehlt");
        const text = typeof choice.message.content === "string" ? choice.message.content : "";
        const u = (json.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number };
        return finish(text, { inputTokens: u.prompt_tokens, outputTokens: u.completion_tokens }, typeof choice.finish_reason === "string" ? choice.finish_reason : null, req);
      } catch (err) {
        throw mapThrown(err, s);
      }
    },

    /** Antwort Stück für Stück; `onText` bekommt jedes neue Textstück. */
    async stream(req: LlmRequest, onText: (delta: string) => void): Promise<LlmResult> {
      const s = signals(target.timeoutMs, req.signal);
      try {
        const res = await post(req, true, s);
        if (!res.body) throw new LlmError("invalid", "leere Antwort");
        const parser = new SseParser();
        const decoder = new TextDecoder();
        const reader = res.body.getReader();
        let text = "";
        let stopReason: string | null = null;
        let inputTokens: number | undefined;
        let outputTokens: number | undefined;
        let done = false;
        const handle = (ev: { event: string | null; data: string }) => {
          if (ev.data === "[DONE]") {
            done = true;
            return;
          }
          const json = parseJson(ev.data) as Record<string, unknown> | null;
          if (!json) return;
          if (json.type === "error" || (json.error && !anthropic)) {
            const detail = errorDetail(json);
            const type = (json.error as { type?: string } | undefined)?.type;
            throw new LlmError(type === "overloaded_error" || type === "rate_limit_error" ? "rate_limited" : "rejected", detail);
          }
          let delta = "";
          if (anthropic) {
            if (json.type === "content_block_delta") {
              const d = json.delta as { type?: string; text?: unknown } | undefined;
              if (d?.type === "text_delta" && typeof d.text === "string") delta = d.text;
            } else if (json.type === "message_start") {
              const u = ((json.message as { usage?: { input_tokens?: number } } | undefined)?.usage ?? {}) as { input_tokens?: number };
              if (typeof u.input_tokens === "number") inputTokens = u.input_tokens;
            } else if (json.type === "message_delta") {
              const d = json.delta as { stop_reason?: unknown } | undefined;
              if (typeof d?.stop_reason === "string") stopReason = d.stop_reason;
              const u = (json.usage ?? {}) as { output_tokens?: number; input_tokens?: number };
              if (typeof u.output_tokens === "number") outputTokens = u.output_tokens;
              if (typeof u.input_tokens === "number") inputTokens = u.input_tokens;
            } else if (json.type === "message_stop") {
              done = true;
            }
          } else {
            const choice = Array.isArray(json.choices) ? (json.choices[0] as { delta?: { content?: unknown }; finish_reason?: unknown } | undefined) : undefined;
            if (choice?.delta && typeof choice.delta.content === "string") delta = choice.delta.content;
            if (typeof choice?.finish_reason === "string") stopReason = choice.finish_reason;
            const u = json.usage as { prompt_tokens?: number; completion_tokens?: number } | null | undefined;
            if (u && typeof u.prompt_tokens === "number") inputTokens = u.prompt_tokens;
            if (u && typeof u.completion_tokens === "number") outputTokens = u.completion_tokens;
          }
          if (delta) {
            if (text.length + delta.length > MAX_STREAM_CHARS) throw new LlmError("too_large", "Antwort zu lang");
            text += delta;
            onText(delta);
          }
        };
        while (!done) {
          const { done: end, value } = await reader.read();
          if (end) {
            for (const ev of parser.end()) handle(ev);
            break;
          }
          for (const ev of parser.push(decoder.decode(value, { stream: true }))) {
            handle(ev);
            if (done) break;
          }
        }
        await reader.cancel().catch(() => undefined);
        return finish(text, { inputTokens, outputTokens }, stopReason, req);
      } catch (err) {
        throw mapThrown(err, s);
      }
    },

    /**
     * „Verbindung testen“: Modellliste (wenn der Dienst sie anbietet) und
     * eine winzige Anfrage. Liefert eine Meldung für die Oberfläche statt
     * zu werfen.
     */
    async test(): Promise<LlmTestResult & { result: LlmResult | null; error: LlmError | null }> {
      const started = Date.now();
      let models: string[] | null = null;
      const s = signals(Math.min(target.timeoutMs, 15_000));
      try {
        const res = await doFetch(endpointUrl(target.baseUrl, "models"), { headers: headers(false), redirect: "manual", signal: s.signal, cache: "no-store" });
        if (res.ok) {
          const json = parseJson(await readLimited(res, MAX_RESPONSE_BYTES)) as { data?: Array<{ id?: unknown }>; models?: Array<{ id?: unknown; name?: unknown }> } | null;
          const list = json?.data ?? json?.models ?? [];
          models = list.map((m) => (typeof m.id === "string" ? m.id : typeof (m as { name?: unknown }).name === "string" ? ((m as { name: string }).name) : "")).filter(Boolean).slice(0, 200);
        } else {
          await res.body?.cancel().catch(() => undefined);
          if (res.status === 401 || res.status === 403) throw new LlmError("unauthorized", `HTTP ${res.status}`);
        }
      } catch (err) {
        const e = mapThrown(err, s);
        if (e.kind === "unreachable" || e.kind === "timeout" || e.kind === "unauthorized") {
          return { ok: false, message: e.message, models: null, modelListed: null, latencyMs: Date.now() - started, result: null, error: e };
        }
      }
      const modelListed = models ? models.some((m) => m === target.model || m.split(":")[0] === target.model || m === `${target.model}:latest`) : null;
      try {
        const result = await this.complete({ system: "Du bist ein Verbindungstest.", user: "Antworte nur mit dem Wort OK.", maxTokens: 400 });
        const note = modelListed === false ? ` Hinweis: Das Modell „${target.model}“ steht nicht in der Modellliste des Dienstes.` : "";
        return { ok: true, message: `Verbindung in Ordnung (${Date.now() - started} ms).${note}`, models, modelListed, latencyMs: Date.now() - started, result, error: null };
      } catch (err) {
        const e = err instanceof LlmError ? err : new LlmError("invalid");
        const note = modelListed === false ? ` Das Modell „${target.model}“ steht nicht in der Modellliste des Dienstes.` : "";
        return { ok: false, message: `${e.message}${note}`, models, modelListed, latencyMs: Date.now() - started, result: null, error: e };
      }
    },
  };
}

export type LlmClient = ReturnType<typeof createLlmClient>;
