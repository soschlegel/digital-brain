import { describe, expect, it } from "vitest";

import { dirOf, inlineRasterType, rasterTypeByName, resolveRepoUrl, sniffRasterType } from "@/lib/git/markdown-links";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const GIF = new TextEncoder().encode("GIF89a......");
const WEBP = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

describe("README: relative Pfade auflösen", () => {
  it("relativ zum Ordner der Datei und zur Wurzel", () => {
    expect(resolveRepoUrl("bilder/logo.png", "")).toEqual({ type: "repo", path: "bilder/logo.png", directory: false, hash: "" });
    expect(resolveRepoUrl("./a.md", "docs")).toMatchObject({ path: "docs/a.md" });
    expect(resolveRepoUrl("../src/x.ts#L3", "docs/teil")).toMatchObject({ path: "docs/src/x.ts", hash: "L3" });
    expect(resolveRepoUrl("/LICENSE", "docs/tief")).toMatchObject({ path: "LICENSE" });
    expect(resolveRepoUrl("docs/", "")).toMatchObject({ path: "docs", directory: true });
    expect(resolveRepoUrl("..", "docs")).toMatchObject({ path: "", directory: true });
    expect(resolveRepoUrl("bild%20eins.png?raw=true", "")).toMatchObject({ path: "bild eins.png" });
    expect(dirOf("docs/a/README.md")).toBe("docs/a");
    expect(dirOf("README.md")).toBe("");
  });

  it("Externes, Anker und Schemata bleiben unverändert", () => {
    for (const u of ["https://example.org/x.png", "mailto:a@b.c", "#abschnitt", "//cdn.example/x.png", "javascript:alert(1)", "data:image/png;base64,AA", ""]) {
      expect(resolveRepoUrl(u, "docs"), u).toEqual({ type: "keep" });
    }
  });

  it("lehnt Ausbrüche und Tricks ab", () => {
    for (const u of [
      "../x.png",
      "../../etc/passwd",
      "/../x",
      "a/../../x",
      "..%2F..%2Fx",
      "%2e%2e/x",
      "a%2Fb",
      "a\\b.png",
      "a%5Cb.png",
      "a%00.png",
      "bild\u0001.png",
      "%E0%A4%A",
      ":rev.png",
    ]) {
      expect(resolveRepoUrl(u, ""), u).toEqual({ type: "invalid" });
    }
  });

  it("Bilder nur als Rasterformat mit passender Signatur, nie SVG", () => {
    expect(rasterTypeByName("a/b.PNG")).toBe("image/png");
    expect(rasterTypeByName("x.svg")).toBeNull();
    expect(rasterTypeByName(".png")).toBeNull();
    expect(sniffRasterType(PNG)).toBe("image/png");
    expect(sniffRasterType(JPEG)).toBe("image/jpeg");
    expect(sniffRasterType(GIF)).toBe("image/gif");
    expect(sniffRasterType(WEBP)).toBe("image/webp");
    expect(inlineRasterType("logo.png", PNG)).toBe("image/png");
    expect(inlineRasterType("foto.jpeg", JPEG)).toBe("image/jpeg");
    // Endung und Inhalt passen nicht zusammen → kein Inline
    expect(inlineRasterType("logo.png", SVG)).toBeNull();
    expect(inlineRasterType("logo.png", JPEG)).toBeNull();
    expect(inlineRasterType("logo.svg", SVG)).toBeNull();
    expect(inlineRasterType("seite.html", PNG)).toBeNull();
  });
});
