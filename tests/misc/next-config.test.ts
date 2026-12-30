import { describe, expect, it } from "vitest";

import { HTML_PREVIEW_HEADERS } from "@/lib/csp";

import nextConfig from "../../next.config.mjs";

describe("next.config.mjs", () => {
  // Ohne die Freigabe lehnt der Entwicklungsserver die HMR-Verbindung unter
  // 127.0.0.1 ab, und jede Seite lädt rund alle 40 s neu (Issue #144).
  it("lässt HMR auch unter 127.0.0.1 zu, aber keine fremden Adressen", () => {
    expect(nextConfig.allowedDevOrigins).toEqual(["127.0.0.1"]);
  });

  // Next setzt diese Werte vor dem Route-Handler und lässt sie stehen; die letzte passende Regel gilt.
  it("HTML-Vorschau: eigene Kopfzeilen nach den globalen, gleich mit lib/csp.ts", async () => {
    const rules = await nextConfig.headers!();
    const globalAt = Math.max(...["/:path*", "/s/:path*"].map((s) => rules.findIndex((r) => r.source === s)));
    for (const source of ["/api/files/:fileId/vorschau", "/s/:token/vorschau/:fileId", "/s/vorschau/:ticket"]) {
      const at = rules.findIndex((r) => r.source === source);
      expect(at, source).toBeGreaterThan(globalAt);
      expect(rules[at].headers).toEqual((["X-Frame-Options", "Referrer-Policy"] as const).map((key) => ({ key, value: HTML_PREVIEW_HEADERS[key] })));
    }
  });
});
