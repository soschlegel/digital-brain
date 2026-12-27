import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config.mjs";

describe("next.config.mjs", () => {
  // Ohne die Freigabe lehnt der Entwicklungsserver die HMR-Verbindung unter
  // 127.0.0.1 ab, und jede Seite lädt rund alle 40 s neu (Issue #144).
  it("lässt HMR auch unter 127.0.0.1 zu, aber keine fremden Adressen", () => {
    expect(nextConfig.allowedDevOrigins).toEqual(["127.0.0.1"]);
  });
});
