import { describe, expect, it } from "vitest";

import { highlightCode } from "@/components/git/highlight";

describe("Codeblöcke in Notizen hervorheben", () => {
  it("kennt Kurzformen der Sprache und liefert Tokens mit hellen und dunklen Farben", async () => {
    const r = await highlightCode("const a: number = 1;\nexport { a };\n", "ts");
    expect(r.highlighted).toBe(true);
    expect(r.lines).toHaveLength(2);
    expect(r.lines[0].some((t) => t.style && "--shiki-dark" in t.style)).toBe(true);
  });

  it("unbekannte oder unsinnige Sprachen bleiben reiner Text", async () => {
    for (const lang of [null, "", "gibtsnicht", "__proto__", "constructor", "a b", "x".repeat(41)]) {
      const r = await highlightCode("x <script>", lang);
      expect(r.highlighted).toBe(false);
      expect(r.lines).toEqual([[{ content: "x <script>" }]]);
    }
  });
});
