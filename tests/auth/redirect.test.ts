import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { REQUEST_PATH_HEADER, isSafeInternalPath, loginHref, requestTarget, safeInternalPath, zielQuery } from "@/lib/auth/redirect";
import { middleware } from "@/middleware";

describe("Rücksprungziel nach der Anmeldung (kein Open Redirect)", () => {
  it("lässt interne, relative Ziele durch", () => {
    for (const p of ["/", "/projekte", "/projekte/a/notizen/x?v=2#oben", "/suche?q=a%2Fb", "/projekte/%C3%A4"]) {
      expect(isSafeInternalPath(p), p).toBe(true);
      expect(safeInternalPath(p)).toBe(p);
    }
  });

  it("weist fremde und trickreiche Ziele ab", () => {
    for (const p of [
      "//evil.example",
      "//evil.example/projekte",
      "/\\evil.example",
      "\\\\evil.example",
      "/projekte\\..\\x",
      "https://evil.example",
      "http:evil.example",
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,x",
      "evil.example",
      "projekte",
      "./projekte",
      "/\t/evil.example",
      "/\n/evil.example",
      "/ /evil.example",
      "/\u00a0/evil.example",
      "/\u2028x",
      "",
      "/" + "a".repeat(2100),
    ]) {
      expect(isSafeInternalPath(p), JSON.stringify(p)).toBe(false);
      expect(safeInternalPath(p)).toBe("/");
    }
    for (const v of [undefined, null, 42, ["/projekte"], { href: "/" }]) expect(safeInternalPath(v)).toBe("/");
    expect(safeInternalPath("//evil.example", "/projekte")).toBe("/projekte");
  });

  it("baut den Query-Anhang für die MFA-Seiten", () => {
    expect(zielQuery("/")).toBe("");
    expect(zielQuery(undefined)).toBe("");
    expect(zielQuery("//evil.example")).toBe("");
    expect(zielQuery("/projekte/a?x=1")).toBe("?ziel=%2Fprojekte%2Fa%3Fx%3D1");
  });
});

describe("Rücksprung bei ungültigem Cookie bzw. halber Sitzung (Ziel aus der Anfrage)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("requestTarget: Pfad + Query, ohne den internen _rsc-Parameter, nur sichere Ziele", () => {
    expect(requestTarget("/projekte/a/notizen", "?x=1")).toBe("/projekte/a/notizen?x=1");
    expect(requestTarget("/projekte/a", "")).toBe("/projekte/a");
    expect(requestTarget("/projekte/a", "?_rsc=abc")).toBe("/projekte/a");
    expect(requestTarget("/projekte/a", "?x=1&_rsc=abc")).toBe("/projekte/a?x=1");
    expect(requestTarget("//evil.example", "")).toBeNull();
    expect(requestTarget("/\\evil.example", "")).toBeNull();
  });

  it("loginHref: Ziel als callbackUrl, Übersicht und Fremdes ohne", () => {
    expect(loginHref("/projekte/a?x=1")).toBe("/login?callbackUrl=%2Fprojekte%2Fa%3Fx%3D1");
    expect(loginHref("/")).toBe("/login");
    expect(loginHref(null)).toBe("/login");
    expect(loginHref("//evil.example")).toBe("/login");
    expect(loginHref("https://evil.example/")).toBe("/login");
  });

  it("Middleware reicht die aufgerufene Seite weiter und verwirft eine mitgeschickte Kopfzeile", () => {
    // Die Weiterleitung geht auf die öffentliche Adresse (AUTH_URL). Fest
    // setzen, damit der Test nicht von der AUTH_URL der jeweiligen .env abhängt.
    vi.stubEnv("AUTH_URL", "http://localhost:3000");
    const req = new NextRequest("http://localhost:3000/projekte/a/notizen?x=1", {
      headers: { cookie: "authjs.session-token=irgendwas", [REQUEST_PATH_HEADER]: "//evil.example" },
    });
    const res = middleware(req);
    expect(res.headers.get(`x-middleware-request-${REQUEST_PATH_HEADER}`)).toBe("/projekte/a/notizen?x=1");
    // Ohne Cookie: direkt zur Anmeldung mit Ziel
    const anon = middleware(new NextRequest("http://localhost:3000/projekte/a?_rsc=1", { headers: { [REQUEST_PATH_HEADER]: "/x" } }));
    expect(anon.status).toBe(307);
    expect(anon.headers.get("location")).toBe("http://localhost:3000/login?callbackUrl=%2Fprojekte%2Fa");
    // CSP bleibt erhalten
    expect(res.headers.get("content-security-policy") ?? res.headers.get("content-security-policy-report-only")).toMatch(/nonce-/);
  });
});
