/**
 * Schutzhelfer der Route-Handler (lib/http): Herkunftsregeln, Inhaltstyp,
 * begrenztes Lesen des Rumpfs, Fehlerantworten und Weiterleitungsziele. Beschreibt das
 * heutige Verhalten — Änderungen daran sollen hier auffallen.
 */
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { z } from "zod";

import { UploadTooLargeError } from "@/lib/content/storage";
import {
  AccessDeniedError,
  AppError,
  ArchivedTopicError,
  ConflictError,
  NotFoundError,
  PayloadTooLargeError,
  RateLimitError,
  UnauthenticatedError,
  UnsupportedMediaTypeError,
  ValidationError,
} from "@/lib/errors";
import { declaresMoreThan, readBodyLimited, readJsonLimited } from "@/lib/http/body";
import { assertNoForeignOrigin, assertPublicFormOrigin, assertSameOrigin, assertSameOriginJson, dropCookiesInForeignFrame, rejectCrossSite } from "@/lib/http/origin";
import { publicOrigin, relativeRedirect } from "@/lib/http/relative-redirect";
import { apiError } from "@/lib/http/response";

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

type Rule = (r: Request) => void;
const outcome = (rule: Rule, headers: Record<string, string>): number | "ok" => {
  try {
    rule(req(headers));
    return "ok";
  } catch (err) {
    if (err instanceof AppError) return err.status;
    throw err;
  }
};

describe("Herkunftsregeln", () => {
  const host = { host: "app.example" };
  const proxied = { host: "intern:3000", "x-forwarded-host": "app.example" };
  // Spalten: Sitzungs-Cookie (Grundregel) · Upload-Ticket · Passwortformular öffentlicher Links
  const table: Array<[string, Record<string, string>, 403 | "ok", 403 | "ok", 403 | "ok"]> = [
    ["gleiche Herkunft", { ...host, origin: "http://app.example" }, "ok", "ok", "ok"],
    ["gleiche Herkunft über https", { ...host, origin: "https://app.example" }, "ok", "ok", "ok"],
    ["gleiche Herkunft hinter dem Proxy", { ...proxied, origin: "https://app.example" }, "ok", "ok", "ok"],
    ["mehrere Proxys: der erste Eintrag zählt", { ...proxied, "x-forwarded-host": "app.example, proxy2", origin: "https://app.example" }, "ok", "ok", "ok"],
    ["Standardport ausgeschrieben", { host: "app.example:443", origin: "https://app.example" }, "ok", "ok", "ok"],
    ["fehlend (curl, kein Browser)", { ...host }, 403, "ok", "ok"],
    ["fehlend, mit Bearer-Key ohne Cookie", { ...host, authorization: "Bearer dbk_x" }, 403, "ok", "ok"],
    ["leer", { ...host, origin: "" }, 403, 403, 403],
    ["fremd", { ...host, origin: "https://evil.example" }, 403, 403, 403],
    ["Subdomain", { ...host, origin: "https://sub.app.example" }, 403, 403, 403],
    ["eigener Name als Anfang eines fremden", { ...host, origin: "https://app.example.evil.example" }, 403, 403, 403],
    ["anderer Port", { ...host, origin: "http://app.example:8080" }, 403, 403, 403],
    ["interne Adresse hinter dem Proxy", { ...proxied, origin: "http://intern:3000" }, 403, 403, 403],
    ["keine Adresse", { ...host, origin: "kein url" }, 403, 403, 403],
    ["anderes Schema", { ...host, origin: "file://app.example" }, 403, 403, 403],
    ["null ohne Sec-Fetch-Site", { ...host, origin: "null" }, 403, 403, 403],
    ["null von fremder Seite", { ...host, origin: "null", "sec-fetch-site": "cross-site" }, 403, 403, 403],
    ["null von eigener Seite (no-referrer)", { ...host, origin: "null", "sec-fetch-site": "same-origin" }, 403, 403, "ok"],
  ];

  it.each(table)("%s", (_name, headers, session, ticket, form) => {
    expect(outcome(assertSameOrigin, headers), "Sitzung").toBe(session);
    expect(outcome(assertSameOriginJson, { ...headers, "content-type": "application/json" }), "Sitzung, JSON").toBe(session);
    expect(outcome(assertNoForeignOrigin, headers), "Ticket").toBe(ticket);
    expect(outcome(assertPublicFormOrigin, headers), "Formular").toBe(form);
  });

  it("assertSameOriginJson verlangt JSON (415), aber erst nach der Herkunft", () => {
    const own = { ...host, origin: "http://app.example" };
    expect(outcome(assertSameOriginJson, { ...own, "content-type": "Application/JSON; charset=utf-8" })).toBe("ok");
    expect(outcome(assertSameOriginJson, { ...own, "content-type": "text/plain" })).toBe(415);
    expect(outcome(assertSameOriginJson, own)).toBe(415);
    expect(outcome(assertSameOriginJson, { ...host, origin: "https://evil.example", "content-type": "text/plain" })).toBe(403);
  });
});

describe("readJsonLimited", () => {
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

describe("readBodyLimited, declaresMoreThan", () => {
  it("liefert die Bytes unverändert", async () => {
    expect((await readBodyLimited(req({}, { body: streamOf("a", "ü") }), 3)).toString("utf8")).toBe("aü");
    await expect(readBodyLimited(req({}, { body: streamOf("a", "ü") }), 2)).rejects.toBeInstanceOf(PayloadTooLargeError);
  });

  it("fehlende oder unlesbare Content-Length sagt nichts aus", () => {
    expect(declaresMoreThan(req({ "content-length": "11" }), 10)).toBe(true);
    expect(declaresMoreThan(req({ "content-length": "10" }), 10)).toBe(false);
    expect(declaresMoreThan(req({}), 10)).toBe(false);
    expect(declaresMoreThan(req({ "content-length": "viel" }), 10)).toBe(false);
  });
});

describe("apiError", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each<[string, AppError, number]>([
    ["nicht angemeldet", new UnauthenticatedError(), 401],
    ["keine Berechtigung", new AccessDeniedError(), 403],
    ["archiviert", new ArchivedTopicError(), 403],
    ["nicht gefunden", new NotFoundError(), 404],
    ["ungültig", new ValidationError("Falsch."), 400],
    ["Konflikt", new ConflictError("Veraltet."), 409],
    ["Rumpf zu groß", new PayloadTooLargeError(), 413],
    ["Datei zu groß", new UploadTooLargeError(10), 413],
    ["Inhaltstyp", new UnsupportedMediaTypeError("Erwartet application/json."), 415],
    ["zu viele Anfragen", new RateLimitError(5), 429],
  ])("%s → Status und Meldung, nie zwischengespeichert", async (_name, err, status) => {
    const res = apiError(err);
    expect(res.status).toBe(status);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: err.message });
  });

  it("zod → 400 mit den Meldungen", async () => {
    const parsed = z.object({ a: z.string("A fehlt."), b: z.string("B fehlt.") }).safeParse({});
    const res = apiError(parsed.error);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "A fehlt. B fehlt." });
  });

  it("Unerwartetes → 500 ohne Einzelheiten, im Log mit", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const err = new Error("Passwort der Datenbank falsch");
    const res = apiError(err);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Interner Fehler." });
    expect(log).toHaveBeenCalledWith("[api]", err);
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

describe("dropCookiesInForeignFrame", () => {
  it.each([
    ["cross-site", "iframe", false],
    ["cross-site", "embed", false],
    ["same-origin", "iframe", true], // Vorschau auf der Dateiseite
    ["cross-site", "document", true], // Link von außen: wie SameSite=Lax
    ["cross-site", "empty", true],
    [undefined, undefined, true], // ältere Browser, curl
  ])("Sec-Fetch-Site %s, -Dest %s: Cookie bleibt = %s", (site, dest, kept) => {
    const headers = { cookie: "a=1", "sec-fetch-site": site, "sec-fetch-dest": dest };
    dropCookiesInForeignFrame(headers);
    expect(headers.cookie).toBe(kept ? "a=1" : undefined);
  });
});
