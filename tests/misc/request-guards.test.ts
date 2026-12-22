/**
 * Schutzhelfer der Route-Handler: Herkunftsprüfung, Inhaltstyp, begrenztes
 * Lesen des Rumpfs, Sec-Fetch-Site und Weiterleitungsziele. Beschreibt das
 * heutige Verhalten — Änderungen daran sollen hier auffallen.
 */
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { assertSameOrigin } from "@/lib/content/http";
import { checkWriteRequest, readJsonLimited } from "@/lib/diagrams/http";
import { AccessDeniedError, AppError, ValidationError } from "@/lib/errors";
import { rejectCrossSite } from "@/lib/export/http";
import { publicOrigin, relativeRedirect } from "@/lib/http/relative-redirect";

const URL_ = "http://app.example/api/x";

function req(headers: Record<string, string>, init: { body?: BodyInit; method?: string } = {}): Request {
  return new Request(URL_, { method: init.method ?? "POST", headers, body: init.body, ...(init.body instanceof ReadableStream ? { duplex: "half" } : {}) } as RequestInit);
}

/** Rumpf als Strom in Stücken — ohne Content-Length, wie bei chunked Uploads. */
function streamOf(...parts: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const p of parts) c.enqueue(enc.encode(p));
      c.close();
    },
  });
}

async function statusOf(p: Promise<unknown>): Promise<number | "ok"> {
  try {
    await p;
    return "ok";
  } catch (err) {
    if (err instanceof AppError) return err.status;
    throw err;
  }
}

describe("checkWriteRequest (Grafiken)", () => {
  const json = { "content-type": "application/json" };

  it("lässt gleiche Herkunft mit JSON durch", () => {
    expect(checkWriteRequest(req({ ...json, host: "app.example", origin: "http://app.example" }))).toBeNull();
    expect(checkWriteRequest(req({ "content-type": "Application/JSON; charset=utf-8", host: "app.example", origin: "https://app.example" }))).toBeNull();
  });

  it("lehnt fremdes, fehlendes und kaputtes Origin mit 403 ab", () => {
    expect(checkWriteRequest(req({ ...json, host: "app.example", origin: "https://evil.example" }))?.status).toBe(403);
    expect(checkWriteRequest(req({ ...json, host: "app.example" }))?.status).toBe(403);
    expect(checkWriteRequest(req({ ...json, host: "app.example", origin: "null" }))?.status).toBe(403);
    expect(checkWriteRequest(req({ ...json, host: "app.example", origin: "kein url" }))?.status).toBe(403);
    // Port gehört zum Host: anderer Port = andere Herkunft.
    expect(checkWriteRequest(req({ ...json, host: "app.example", origin: "http://app.example:8080" }))?.status).toBe(403);
  });

  it("x-forwarded-host hat Vorrang vor host", () => {
    const proxied = { ...json, host: "intern:3000", "x-forwarded-host": "app.example" };
    expect(checkWriteRequest(req({ ...proxied, origin: "https://app.example" }))).toBeNull();
    expect(checkWriteRequest(req({ ...proxied, origin: "http://intern:3000" }))?.status).toBe(403);
  });

  it("verlangt JSON: text/plain und fehlender Inhaltstyp → 415", async () => {
    const plain = checkWriteRequest(req({ "content-type": "text/plain", host: "app.example", origin: "http://app.example" }));
    expect(plain?.status).toBe(415);
    expect(await plain?.json()).toEqual({ error: "Erwartet application/json." });
    expect(checkWriteRequest(req({ host: "app.example", origin: "http://app.example" }))?.status).toBe(415);
  });

  it("prüft die Herkunft vor dem Inhaltstyp", () => {
    expect(checkWriteRequest(req({ "content-type": "text/plain", host: "app.example", origin: "https://evil.example" }))?.status).toBe(403);
  });
});

describe("readJsonLimited (Grafiken)", () => {
  it("liest gültiges JSON bis genau zur Grenze", async () => {
    const body = JSON.stringify({ a: "x".repeat(20) });
    expect(await readJsonLimited(req({}, { body: streamOf(body) }), body.length)).toEqual({ a: "x".repeat(20) });
  });

  it("zu große Content-Length → 413, ohne den Rumpf zu lesen", async () => {
    const r = req({ "content-length": "1000" }, { body: streamOf("{}") });
    expect(await statusOf(readJsonLimited(r, 100))).toBe(413);
    expect(r.bodyUsed).toBe(false);
  });

  it("Rumpf ohne Content-Length über der Grenze → 413 beim Lesen", async () => {
    const r = req({}, { body: streamOf("[", "1,".repeat(60), "1]") });
    expect(r.headers.get("content-length")).toBeNull();
    expect(await statusOf(readJsonLimited(r, 100))).toBe(413);
  });

  it("zu kleine Content-Length schützt nicht: die Grenze gilt für die gelesenen Bytes", async () => {
    const r = req({ "content-length": "2" }, { body: streamOf("x".repeat(200)) });
    expect(await statusOf(readJsonLimited(r, 100))).toBe(413);
  });

  it("eigene Meldung bei Überschreitung", async () => {
    await expect(readJsonLimited(req({}, { body: streamOf("x".repeat(200)) }), 100, "Zu groß!")).rejects.toThrow("Zu groß!");
  });

  it("leerer Rumpf und kaputtes JSON → 400", async () => {
    await expect(readJsonLimited(req({}, { method: "POST" }), 100)).rejects.toBeInstanceOf(ValidationError);
    await expect(readJsonLimited(req({}, { body: streamOf("{kaputt") }), 100)).rejects.toThrow("Ungültiges JSON.");
  });
});

describe("assertSameOrigin (Inhalte, Suche)", () => {
  it("ohne Origin durch (ältere Clients, Formulare mit SameSite=Lax-Cookie)", () => {
    expect(() => assertSameOrigin(req({ host: "app.example" }))).not.toThrow();
  });

  it("gleiche Herkunft durch, auch hinter dem Proxy", () => {
    expect(() => assertSameOrigin(req({ host: "app.example", origin: "https://app.example" }))).not.toThrow();
    expect(() => assertSameOrigin(req({ host: "intern:3000", "x-forwarded-host": "app.example", origin: "https://app.example" }))).not.toThrow();
  });

  it("fremdes und kaputtes Origin → AccessDeniedError", () => {
    expect(() => assertSameOrigin(req({ host: "app.example", origin: "https://evil.example" }))).toThrow(AccessDeniedError);
    expect(() => assertSameOrigin(req({ host: "app.example", origin: "null" }))).toThrow("Ungültige Herkunft.");
    expect(() => assertSameOrigin(req({ host: "intern:3000", "x-forwarded-host": "app.example", origin: "http://intern:3000" }))).toThrow(AccessDeniedError);
  });
});

describe("rejectCrossSite (Export)", () => {
  it("same-origin, none (eingetippte Adresse) und fehlende Kopfzeile sind erlaubt", () => {
    expect(() => rejectCrossSite(req({ "sec-fetch-site": "same-origin" }))).not.toThrow();
    expect(() => rejectCrossSite(req({ "sec-fetch-site": "none" }))).not.toThrow();
    expect(() => rejectCrossSite(req({}))).not.toThrow();
  });

  it("cross-site und same-site → AccessDeniedError", () => {
    expect(() => rejectCrossSite(req({ "sec-fetch-site": "cross-site" }))).toThrow(AccessDeniedError);
    expect(() => rejectCrossSite(req({ "sec-fetch-site": "same-site" }))).toThrow(AccessDeniedError);
  });
});

describe("relativeRedirect", () => {
  it("interne Pfade bleiben relativ, Status wählbar", () => {
    const r = relativeRedirect("/einstellungen/kalender?verbunden=1", 303);
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/einstellungen/kalender?verbunden=1");
    expect(relativeRedirect("/x").status).toBe(307);
  });

  it("absolute, protokoll-relative und Backslash-Ziele → /", () => {
    for (const p of ["https://evil.example/x", "http:evil.example", "//evil.example", "//evil.example/x", "/\\evil.example", "\\\\evil.example", "/a\\b", "javascript:alert(1)", "relativ", ""]) {
      expect(relativeRedirect(p).headers.get("location"), p).toBe("/");
    }
  });

  it("Steuerzeichen und Leerraum → / (Browser entfernen Tab und Zeilenumbruch: /\\t/host würde //host)", () => {
    for (const p of ["/\t/evil.example", "/\n/evil.example", "/\r\n/evil.example", "/\u0000/evil.example", "/ /evil.example", "/\t\\evil.example", "/x\ty"]) {
      expect(relativeRedirect(p).headers.get("location"), JSON.stringify(p)).toBe("/");
    }
  });
});

describe("publicOrigin", () => {
  afterEach(() => vi.unstubAllEnvs());
  const nr = (headers: Record<string, string>) => new NextRequest("http://0.0.0.0:3000/x", { headers });

  it("eingestellte Adresse (AUTH_URL) hat Vorrang", () => {
    vi.stubEnv("AUTH_URL", "https://brain.example/pfad");
    expect(publicOrigin(nr({ host: "evil.example" }))).toBe("https://brain.example");
  });

  it("ohne AUTH_URL: erster Eintrag von x-forwarded-host/-proto, sonst host", () => {
    vi.stubEnv("AUTH_URL", "");
    expect(publicOrigin(nr({ host: "intern:3000", "x-forwarded-host": "app.example, proxy2", "x-forwarded-proto": "https, http" }))).toBe("https://app.example");
    expect(publicOrigin(nr({ host: "app.example:8080" }))).toBe("http://app.example:8080");
  });

  it("ungültige Host-Angabe → Lauschadresse der Anfrage", () => {
    vi.stubEnv("AUTH_URL", "");
    expect(publicOrigin(nr({ host: "evil.example/@x" }))).toBe("http://0.0.0.0:3000");
  });
});
