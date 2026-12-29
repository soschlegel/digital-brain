/**
 * LLM-Client gegen den Schein-Server (scripts/llm-fake.mjs): beide
 * Schnittstellen mit und ohne Streaming, Kopfzeilen (Schlüssel,
 * anthropic-version, keine Sampling-Parameter), Fehlerarten (401, 429, 500,
 * nicht erreichbar, Zeitlimit, Abbruch), Verbindungstest.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ANTHROPIC_VERSION, createLlmClient, stoppedAtLimit, type LlmTarget } from "@/lib/llm/client";
import { LlmError } from "@/lib/llm/errors";

import { startLlmFake } from "../../scripts/llm-fake.mjs";

let fake: Awaited<ReturnType<typeof startLlmFake>>;
beforeAll(async () => {
  fake = await startLlmFake();
});
afterAll(() => fake.close());
beforeEach(() => {
  fake.log.length = 0;
});

const target = (mode: string, provider: LlmTarget["provider"], extra: Partial<LlmTarget> = {}): LlmTarget => ({
  provider,
  baseUrl: `${fake.url}/${mode}${provider === "ANTHROPIC" ? "" : "/v1"}`,
  model: "fake-model",
  apiKey: "geheimer-schluessel",
  timeoutMs: 5000,
  maxOutputTokens: 256,
  ...extra,
});

const req = { system: "System", user: "<<<DATEN k Auszug [1]>>>\nDer Brenner wird im Oktober gewartet.\n<<<ENDE DATEN k>>>\n\nFrage: Wann?" };

describe.each(["OPENAI_COMPATIBLE", "ANTHROPIC"] as const)("Client %s", (provider) => {
  it("complete: Text und Token-Zahlen, Schlüssel nur in der Kopfzeile, keine Sampling-Parameter", async () => {
    const r = await createLlmClient(target("ok", provider)).complete(req);
    expect(r.text).toContain("Brenner");
    expect(r.usage.estimated).toBe(false);
    expect(r.usage.inputTokens).toBeGreaterThan(0);
    const entry = fake.log.at(-1)!;
    expect(entry.auth).toBe(true);
    expect(entry.model).toBe("fake-model");
    expect(entry.bodyKeys).not.toContain("temperature");
    expect(entry.bodyKeys).not.toContain("tools");
    expect(entry.bodyKeys).not.toContain("top_p");
    expect(JSON.stringify(entry)).not.toContain("geheimer-schluessel");
    if (provider === "ANTHROPIC") expect(entry.anthropicVersion).toBe(ANTHROPIC_VERSION);
  });

  it("stream: liefert Stücke in Reihenfolge und die Token-Zahlen am Ende", async () => {
    const parts: string[] = [];
    const r = await createLlmClient(target("ok", provider)).stream(req, (d) => parts.push(d));
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.join("")).toBe(r.text);
    expect(r.text).toMatch(/\[1\]$/);
    expect(r.usage.outputTokens).toBeGreaterThan(0);
    expect(fake.log.at(-1)!.stream).toBe(true);
  });

  it("Abbruch am Ausgabelimit ist erkennbar, mit und ohne Streaming (Issue #180)", async () => {
    const cut = createLlmClient(target("cut", provider));
    expect(stoppedAtLimit((await cut.complete(req)).stopReason)).toBe(true);
    expect(stoppedAtLimit((await cut.stream(req, () => undefined)).stopReason)).toBe(true);
    expect(stoppedAtLimit((await createLlmClient(target("ok", provider)).complete(req)).stopReason)).toBe(false);
    expect(stoppedAtLimit(null)).toBe(false);
  });

  it("Fehlerarten: 401, 429 (mit Retry-After), 500", async () => {
    const kind = async (mode: string) => createLlmClient(target(mode, provider)).complete(req).then(() => null, (e: LlmError) => e);
    const e401 = await kind("401");
    expect(e401?.kind).toBe("unauthorized");
    expect(e401?.message).not.toContain("geheimer-schluessel");
    const e429 = await kind("429");
    expect(e429?.kind).toBe("rate_limited");
    expect(e429?.retryAfterMs).toBe(1000);
    expect((await kind("500"))?.kind).toBe("server");
  });

  it("nicht erreichbar, Zeitlimit, Abbruch", async () => {
    const down = await createLlmClient({ ...target("ok", provider), baseUrl: "http://127.0.0.1:9" }).complete(req).catch((e: LlmError) => e);
    expect(down).toBeInstanceOf(LlmError);
    expect((down as LlmError).kind).toBe("unreachable");
    expect((down as LlmError).endpointLevel).toBe(true);
    const slow = await createLlmClient(target("slow", provider, { timeoutMs: 300 })).complete(req).catch((e: LlmError) => e);
    expect((slow as LlmError).kind).toBe("timeout");
    const ctrl = new AbortController();
    const p = createLlmClient(target("slow", provider)).stream({ ...req, signal: ctrl.signal }, () => undefined).catch((e: LlmError) => e);
    setTimeout(() => ctrl.abort(), 100);
    expect(((await p) as LlmError).kind).toBe("aborted");
  });

  it("Verbindungstest: Modellliste und Mini-Anfrage; Fehler als Meldung", async () => {
    const ok = await createLlmClient(target("ok", provider)).test();
    expect(ok.ok).toBe(true);
    expect(ok.models).toContain("fake-model");
    expect(ok.modelListed).toBe(true);
    const other = await createLlmClient(target("ok", provider, { model: "anderes" })).test();
    expect(other.ok).toBe(true);
    expect(other.message).toContain("nicht in der Modellliste");
    const bad = await createLlmClient(target("401", provider)).test();
    expect(bad.ok).toBe(false);
    expect(bad.message).toContain("abgelehnt");
  });
});
