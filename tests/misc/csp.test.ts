import { describe, expect, it } from "vitest";

import {
  createNonce,
  cspHeaderName,
  cspMode,
  cspReportEnabled,
  HTML_PREVIEW_HEADERS,
  hstsHeader,
  isHttpsUrl,
  pagePolicy,
  summarizeCspReport,
  websocketSource,
} from "@/lib/csp";

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split(";").map((d) => {
      const [name, ...values] = d.trim().split(/\s+/);
      return [name, values] as [string, string[]];
    }),
  );
}

describe("Content-Security-Policy", () => {
  it("Skripte nur mit Nonce (strict-dynamic), kein unsafe-inline/eval in Produktion", () => {
    const d = directives(pagePolicy({ nonce: "abc", host: "brain.example.de", https: true }));
    expect(d.get("script-src")).toEqual(["'self'", "'nonce-abc'", "'strict-dynamic'", "'wasm-unsafe-eval'"]);
    expect(d.get("object-src")).toEqual(["'none'"]);
    expect(d.get("base-uri")).toEqual(["'none'"]);
    expect(d.get("frame-ancestors")).toEqual(["'none'"]);
    expect(d.get("frame-src")).toEqual(["'self'"]);
    expect(d.get("connect-src")).toContain("wss://brain.example.de");
    expect(d.has("upgrade-insecure-requests")).toBe(true);
  });

  it("Entwicklung: eval und HMR-WebSocket, http ohne upgrade", () => {
    const d = directives(pagePolicy({ nonce: "n", dev: true, host: "localhost:3470" }));
    expect(d.get("script-src")).toContain("'unsafe-eval'");
    expect(d.get("connect-src")).toEqual(expect.arrayContaining(["ws://localhost:3470", "ws:", "wss:"]));
    expect(d.has("upgrade-insecure-requests")).toBe(false);
  });

  it("Host aus der Anfrage wird streng geprüft (keine Einschleusung)", () => {
    expect(websocketSource("brain.example.de", true)).toBe("wss://brain.example.de");
    expect(websocketSource("[::1]:3000", false)).toBe("ws://[::1]:3000");
    expect(websocketSource("evil.de; script-src *", true)).toBeNull();
    expect(websocketSource("a b", false)).toBeNull();
    expect(websocketSource("", false)).toBeNull();
    const p = pagePolicy({ nonce: "n", host: "x.de; script-src 'unsafe-inline'" });
    expect(p).not.toContain("x.de");
    expect(p.split(";").filter((d) => d.trim().startsWith("script-src"))).toHaveLength(1);
    expect(directives(p).get("script-src")).not.toContain("'unsafe-inline'");
  });

  it("Berichte nur mit Schalter; Zusammenfassung gekürzt und einzeilig", () => {
    expect(pagePolicy({ nonce: "n" })).not.toContain("report-uri");
    expect(pagePolicy({ nonce: "n", report: true })).toContain("report-uri /api/csp-report");
    expect(cspReportEnabled("log")).toBe(true);
    expect(cspReportEnabled(undefined)).toBe(false);
    const line = summarizeCspReport(
      JSON.stringify({
        "csp-report": { "effective-directive": "script-src-elem", "blocked-uri": "inline", "document-uri": "http://x/a\nb", "source-file": "http://x/s.js", "line-number": 3 },
      }),
    );
    expect(line).toBe("script-src-elem blockiert inline auf http://x/a b (http://x/s.js:3)");
    expect(summarizeCspReport("kein json")).toBeNull();
    expect(summarizeCspReport("{}")).toBeNull();
  });

  it("Modus, HSTS, Nonce", () => {
    expect(cspMode(undefined)).toBe("enforce");
    expect(cspMode("Report-Only")).toBe("report-only");
    expect(cspMode("off")).toBe("off");
    expect(cspMode("quatsch")).toBe("enforce");
    expect(cspHeaderName("enforce")).toBe("Content-Security-Policy");
    expect(cspHeaderName("report-only")).toBe("Content-Security-Policy-Report-Only");
    expect(cspHeaderName("off")).toBeNull();
    expect(hstsHeader(true)).toMatch(/^max-age=\d+$/);
    expect(hstsHeader(false)).toBeNull();
    expect(isHttpsUrl("https://brain.example.de")).toBe(true);
    expect(isHttpsUrl("http://localhost:3000")).toBe(false);
    const a = createNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(createNonce()).not.toBe(a);
  });

  it("HTML-Vorschau: genau die vereinbarten Kopfzeilen, Sandbox nur mit Skripten", () => {
    expect(HTML_PREVIEW_HEADERS).toEqual({
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy":
        "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "private, no-store",
      "X-Frame-Options": "SAMEORIGIN",
    });
    expect(directives(HTML_PREVIEW_HEADERS["Content-Security-Policy"]).get("sandbox")).toEqual(["allow-scripts"]);
  });
});
