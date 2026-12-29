import { describe, expect, it } from "vitest";

import { contentDisposition, childFolders, normalizeFileName, normalizeFolder } from "@/lib/content/names";
import { fileKind, guessMimeType, inlineContentType, previewKind } from "@/lib/content/mime";
import { ValidationError } from "@/lib/errors";
import { makeSnippet, queryTokens, toTsQuery } from "@/lib/rag/query";
import { reciprocalRankFusion } from "@/lib/rag/rrf";
import { formatPosition } from "@/lib/rag/search";

describe("Reciprocal Rank Fusion", () => {
  it("summiert 1/(k+Rang) über die Listen", () => {
    const fused = reciprocalRankFusion([
      ["a", "b", "c"],
      ["c", "a"],
    ]);
    expect(fused.map((f) => f.id)).toEqual(["a", "c", "b"]);
    expect(fused[0].score).toBeCloseTo(1 / 61 + 1 / 62);
    expect(fused[0].ranks).toEqual([1, 2]);
    expect(fused[2].ranks).toEqual([2, null]);
  });

  it("Treffer in beiden Listen schlagen Einzeltreffer auf gleichem Rang", () => {
    const fused = reciprocalRankFusion([["x", "both"], ["both"]]);
    expect(fused[0].id).toBe("both");
  });

  it("leere Listen und Doppelte", () => {
    expect(reciprocalRankFusion([[], []])).toEqual([]);
    const f = reciprocalRankFusion([["a", "a", "b"]]);
    expect(f.map((x) => [x.id, x.ranks[0]])).toEqual([
      ["a", 1],
      ["b", 3],
    ]);
  });
});

describe("Anfrage und Ausschnitt", () => {
  it("Tokens ohne Füllwörter, tsquery nur aus Buchstaben/Ziffern", () => {
    expect(queryTokens("Wie war das mit der Datensicherung 2024?")).toEqual(["datensicherung", "2024"]);
    expect(toTsQuery(queryTokens("x' | !foo & (bar):*"))).toBe("foo | bar");
    expect(toTsQuery([])).toBeNull();
  });

  it("Ausschnitt um den ersten Treffer", () => {
    const text = `${"Vorspann ".repeat(60)}Hier steht die Datensicherung erklärt. ${"Nachspann ".repeat(60)}`;
    const s = makeSnippet(text, ["datensicherung"], 120);
    expect(s).toContain("Datensicherung");
    expect(s.startsWith("…")).toBe(true);
    expect(s.length).toBeLessThanOrEqual(124);
    expect(makeSnippet("kurz", ["x"])).toBe("kurz");
  });

  it("Positionsangabe", () => {
    expect(formatPosition({ index: 0, heading: ["A", "B"] })).toBe("A › B");
    expect(formatPosition({ index: 0, lineStart: 3, lineEnd: 9 })).toBe("Zeilen 3–9");
    expect(formatPosition({ index: 0, page: 2 })).toBe("Seite 2");
    expect(formatPosition({ index: 0 })).toBeNull();
  });
});

describe("Dateinamen, Ordner, Typen", () => {
  it("Namen: keine Pfade, keine Steuerzeichen", () => {
    expect(normalizeFileName("  bericht.pdf ")).toBe("bericht.pdf");
    for (const bad of ["", "a/b", "a\\b", "..", ".", "x\u0000y", "a".repeat(201)]) {
      expect(() => normalizeFileName(bad)).toThrow(ValidationError);
    }
  });

  it("Ordner: normalisiert, ohne . und ..", () => {
    expect(normalizeFolder("/a//b/ ")).toBe("a/b");
    expect(normalizeFolder("a\\b")).toBe("a/b");
    expect(normalizeFolder("")).toBe("");
    expect(() => normalizeFolder("a/../b")).toThrow(ValidationError);
    expect(childFolders(["a", "a/b", "a/c/d", "x"], "a")).toEqual(["b", "c"]);
    expect(childFolders(["a", "a/b", "x"], "")).toEqual(["a", "x"]);
  });

  it("Inline nur für harmlose Typen; HTML/SVG nie als solche", () => {
    expect(inlineContentType("bild.png", "image/png")).toBe("image/png");
    // TIFF ist ein Bild (Texterkennung), aber Browser zeigen es nicht: kein Inline, keine Vorschau, kein Einbetten.
    expect(guessMimeType("scan.tif")).toBe("image/tiff");
    expect(fileKind("scan.tiff", "image/tiff")).toBe("image");
    expect(previewKind("scan.tiff", "image/tiff")).toBe("other");
    expect(previewKind("bild.png", "image/png")).toBe("image");
    expect(inlineContentType("scan.tiff", "image/tiff")).toBeNull();
    expect(inlineContentType("doku.pdf", "application/pdf")).toBe("application/pdf");
    expect(inlineContentType("notiz.md", "text/markdown")).toBe("text/plain; charset=utf-8");
    expect(inlineContentType("seite.html", "text/html")).toBe("text/plain; charset=utf-8");
    expect(inlineContentType("logo.svg", "image/svg+xml")).toBe("text/plain; charset=utf-8");
    expect(inlineContentType("setup.exe", "application/octet-stream")).toBeNull();
    expect(inlineContentType("archiv.zip", "application/zip")).toBeNull();
    // Browserangabe wird nicht vertraut
    expect(guessMimeType("x.png", "text/html")).toBe("image/png");
    expect(guessMimeType("x.unbekannt", "text/html; charset=utf-8")).toBe("text/html");
    expect(inlineContentType("x.unbekannt", "text/html")).toBe("text/plain; charset=utf-8");
  });

  it("Content-Disposition mit UTF-8-Namen", () => {
    expect(contentDisposition("attachment", 'Grüße "x".txt')).toBe(
      `attachment; filename="Gr__e _x_.txt"; filename*=UTF-8''Gr%C3%BC%C3%9Fe%20%22x%22.txt`,
    );
  });
});
