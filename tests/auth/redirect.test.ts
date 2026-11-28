import { describe, expect, it } from "vitest";

import { isSafeInternalPath, safeInternalPath, zielQuery } from "@/lib/auth/redirect";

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
