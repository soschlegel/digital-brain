import { describe, expect, it } from "vitest";

import { headingAnchor } from "@/lib/content/heading-anchor";
import { groupHits, highlightParts, isMarkdownSource, markdownToPlain, readableExcerpt } from "@/lib/rag/excerpt";

describe("markdownToPlain", () => {
  it("entfernt Überschriften, Betonung, Listen und Aufgabenboxen", () => {
    const md = "## Einkauf\n\n- [ ] **Milch** kaufen\n- [x] _Brot_ holen\n1. ~~alt~~ neu\n> Zitat mit `code`";
    expect(markdownToPlain(md)).toBe("Einkauf Milch kaufen Brot holen alt neu Zitat mit code");
  });

  it("macht Links und Bilder zu ihrem Text", () => {
    expect(markdownToPlain("Siehe [Handbuch](https://example.org/x) und ![Plan](/a.png) <https://example.org>")).toBe(
      "Siehe Handbuch und Plan https://example.org",
    );
  });

  it("kennzeichnet Codeblöcke und Mermaid statt sie auszuschreiben", () => {
    const md = "Vorher\n\n```mermaid\ngraph TD\n  A-->B\n```\n\n```ts\nconst x = 1;\n```\n```sh\nls\n```\nNachher";
    expect(markdownToPlain(md)).toBe("Vorher [Diagramm] [Code] Nachher");
  });

  it("Tabellen werden zu Zeilen mit Trennpunkt, Trennlinien verschwinden", () => {
    expect(markdownToPlain("| Raum | Farbe |\n|---|:---:|\n| Bad | Blau |\n\n---\nEnde")).toBe("Raum · Farbe Bad · Blau Ende");
  });

  it("lässt snake_case, Rechenzeichen und maskierte Zeichen heil", () => {
    expect(markdownToPlain("my_var_name und 2 * 3 * 4 sowie \\*kein\\* Fett")).toBe("my_var_name und 2 * 3 * 4 sowie *kein* Fett");
  });

  it("entfernt HTML-Tags, ohne den Text zu verlieren", () => {
    expect(markdownToPlain("Text <b>fett</b> <script>x</script>")).toBe("Text fett x");
  });
});

describe("readableExcerpt", () => {
  it("bereinigt nur Markdown-Quellen; Überschriften fallen weg (stehen als Position darüber)", () => {
    expect(readableExcerpt("**a** b", [], { markdown: true })).toBe("a b");
    expect(readableExcerpt("## Ablauf\n\n```mermaid\nA-->B\n```", [], { markdown: true })).toBe("[Diagramm]");
    expect(readableExcerpt("**a** b", [], { markdown: false })).toBe("**a** b");
  });

  it("kürzt um das erste Suchwort", () => {
    const md = `# Titel\n\n${"Füllwort ".repeat(60)}Katze frisst ${"Ende ".repeat(60)}`;
    const ex = readableExcerpt(md, ["katze"], { markdown: true, max: 80 });
    expect(ex.startsWith("…")).toBe(true);
    expect(ex).toContain("Katze frisst");
    expect(ex.length).toBeLessThanOrEqual(82);
  });

  it("Markdown-Quellen", () => {
    expect(isMarkdownSource("NOTE", "x")).toBe(true);
    expect(isMarkdownSource("FILE", "ordner/liesmich.md")).toBe(true);
    expect(isMarkdownSource("FILE", "skript.ts")).toBe(false);
    expect(isMarkdownSource("REPO", "repo: README.md")).toBe(false);
  });
});

describe("highlightParts", () => {
  it("markiert Suchwörter am Wortanfang, ohne Groß-/Kleinschreibung", () => {
    expect(highlightParts("Die Rechnungen und die rechnung", ["rechnung"])).toEqual([
      { text: "Die ", hit: false },
      { text: "Rechnung", hit: true },
      { text: "en und die ", hit: false },
      { text: "rechnung", hit: true },
    ]);
  });

  it("nicht mitten im Wort, Umlaute und mehrere Wörter", () => {
    const parts = highlightParts("Überweisung, Gebühr, Ausweis", ["überweisung", "weis", "gebühr"]);
    expect(parts.filter((p) => p.hit).map((p) => p.text)).toEqual(["Überweisung", "Gebühr"]);
  });

  it("Sonderzeichen im Suchwort werden nicht als Regex gelesen; ohne Wörter bleibt der Text", () => {
    expect(highlightParts("aab (c)", ["a+b"])).toEqual([{ text: "aab (c)", hit: false }]);
    expect(highlightParts("x (c)", ["(c)"]).filter((p) => p.hit).map((p) => p.text)).toEqual(["(c)"]);
    expect(highlightParts("Text", [])).toEqual([{ text: "Text", hit: false }]);
    expect(highlightParts("", ["x"])).toEqual([]);
  });

  it("HTML im Text bleibt Text (die Darstellung erzeugt nur <mark>)", () => {
    expect(highlightParts("<img src=x> Katze", ["katze"])).toEqual([
      { text: "<img src=x> ", hit: false },
      { text: "Katze", hit: true },
    ]);
  });
});

describe("groupHits", () => {
  it("bündelt je Quelle, bester Treffer zuerst, Reihenfolge nach dem besten", () => {
    const h = (sourceId: string, title: string, n: number) => ({ sourceType: "NOTE", sourceId, title, n });
    const groups = groupHits([h("a", "A", 1), h("b", "B", 2), h("a", "A", 3), h("a", "A", 4)]);
    expect(groups.map((g) => [g.best.n, g.more.map((m) => m.n)])).toEqual([
      [1, [3, 4]],
      [2, []],
    ]);
  });

  it("Repo-Dateien (eigener Titel) bleiben getrennt", () => {
    const groups = groupHits([
      { sourceType: "REPO", sourceId: "r", title: "r: a.ts" },
      { sourceType: "REPO", sourceId: "r", title: "r: b.ts" },
    ]);
    expect(groups).toHaveLength(2);
  });

  it("Kurzfassung weicht der eigentlichen Textstelle derselben Quelle, bleibt sonst Hauptfundstelle", () => {
    const hit = (id: string, summary: boolean, n: number) => ({ sourceType: "FILE", sourceId: id, title: id, summary, n });
    const groups = groupHits([hit("a", true, 1), hit("b", true, 2), hit("a", true, 3), hit("a", false, 4), hit("a", false, 5)], (h) => h.summary);
    expect(groups.map((g) => g.key)).toEqual(["FILE:a:a", "FILE:b:b"]);
    expect(groups[0].best.n).toBe(4);
    expect(groups[0].more.map((h) => h.n)).toEqual([1, 3, 5]);
    // Nur die Kurzfassung trifft: sie bleibt.
    expect(groups[1].best.n).toBe(2);
  });
});

describe("headingAnchor", () => {
  it("bildet lesbare Anker mit Vorsatz", () => {
    expect(headingAnchor("Größe & Gewicht")).toBe("abschnitt-groesse-gewicht");
    expect(headingAnchor("!!!")).toBe("abschnitt-x");
  });
});
