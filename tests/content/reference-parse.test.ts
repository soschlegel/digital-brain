import { describe, expect, it } from "vitest";

import { extractReferences, referenceHref, referenceMarkdown, referenceOfUrl, stripCode } from "@/lib/content/reference-parse";

describe("Verweis-Parser: einzelne Adressen", () => {
  it("erkennt die stabilen Adressen aller vier Arten", () => {
    expect(referenceOfUrl("/verweis/notiz/n1")).toEqual({ type: "NOTE", id: "n1" });
    expect(referenceOfUrl("/verweis/datei/f1")).toEqual({ type: "FILE", id: "f1" });
    expect(referenceOfUrl("/verweis/link/b1")).toEqual({ type: "BOOKMARK", id: "b1" });
    expect(referenceOfUrl("/verweis/grafik/d1#oben")).toEqual({ type: "DIAGRAM", id: "d1" });
    expect(referenceHref({ type: "BOOKMARK", id: "b1" })).toBe("/verweis/link/b1");
  });

  it("erkennt Datei-Inhalte und Grafik-Vorschauen (eingebettete Bilder)", () => {
    expect(referenceOfUrl("/api/files/cmabc123/content")).toEqual({ type: "FILE", id: "cmabc123" });
    expect(referenceOfUrl("/api/files/cmabc123/content?version=2&download=1")).toEqual({ type: "FILE", id: "cmabc123" });
    expect(referenceOfUrl("/api/grafiken/g7/vorschau")).toEqual({ type: "DIAGRAM", id: "g7" });
    expect(referenceOfUrl("/api/files/cmabc123")).toBeNull();
    expect(referenceOfUrl("/api/files/cmabc123/contentx")).toBeNull();
  });

  it("erkennt Detailseiten am Projekt und im Topic, auch mit Unterseiten", () => {
    expect(referenceOfUrl("/projekte/p/notizen/n2")).toEqual({ type: "NOTE", id: "n2" });
    expect(referenceOfUrl("/projekte/p/topics/t/dateien/f2?x=1")).toEqual({ type: "FILE", id: "f2" });
    expect(referenceOfUrl("/projekte/p/topics/t/links/b2")).toEqual({ type: "BOOKMARK", id: "b2" });
    expect(referenceOfUrl("/projekte/p/grafiken/d2")).toEqual({ type: "DIAGRAM", id: "d2" });
    expect(referenceOfUrl("/projekte/p/notizen/n2/versionen")).toEqual({ type: "NOTE", id: "n2" });
    expect(referenceOfUrl("/projekte/m%C3%BCll/notizen/n3")).toEqual({ type: "NOTE", id: "n3" });
  });

  it("ignoriert Listen, Neu-Seiten, Unbekanntes und Tricks", () => {
    expect(referenceOfUrl("/projekte/p/notizen")).toBeNull();
    expect(referenceOfUrl("/projekte/p/notizen/neu")).toBeNull();
    expect(referenceOfUrl("/projekte/p/dateien?ordner=a")).toBeNull();
    expect(referenceOfUrl("/projekte/p/repos/r1")).toBeNull();
    expect(referenceOfUrl("/verweis/repo/x")).toBeNull();
    expect(referenceOfUrl("//evil.example/verweis/notiz/n1")).toBeNull();
    expect(referenceOfUrl("/verweis/notiz/../datei/f1")).toBeNull();
    expect(referenceOfUrl("/verweis\\notiz\\n1")).toBeNull();
    expect(referenceOfUrl("javascript:alert(1)")).toBeNull();
  });

  it("absolute Adressen nur mit erlaubter Herkunft", () => {
    expect(referenceOfUrl("https://brain.example.org/verweis/datei/f1")).toBeNull();
    expect(referenceOfUrl("https://brain.example.org/verweis/datei/f1", { origins: ["https://brain.example.org"] })).toEqual({ type: "FILE", id: "f1" });
    expect(referenceOfUrl("https://BRAIN.example.org/api/files/f1/content", { origins: ["https://brain.example.org/"] })).toEqual({ type: "FILE", id: "f1" });
    expect(referenceOfUrl("https://evil.example/verweis/datei/f1", { origins: ["https://brain.example.org"] })).toBeNull();
    expect(referenceOfUrl("http://brain.example.org/verweis/datei/f1", { origins: ["https://brain.example.org"] })).toBeNull();
  });
});

describe("Verweis-Parser: Markdown", () => {
  it("findet Links, Bilder, Referenzdefinitionen und Autolinks — ohne Doppelte, in Reihenfolge", () => {
    const md = [
      "Siehe [Plan](/verweis/datei/f1) und ![Foto](/api/files/f2/content).",
      "Noch einmal [Plan](/verweis/datei/f1 \"Titel\") und <https://brain.example.org/verweis/link/b1>.",
      "[ref]: /projekte/p/topics/t/grafiken/d1",
      "[Notiz](</projekte/p/notizen/n1>)",
    ].join("\n");
    expect(extractReferences(md, { origins: ["https://brain.example.org"] })).toEqual([
      { type: "FILE", id: "f1" },
      { type: "FILE", id: "f2" },
      { type: "BOOKMARK", id: "b1" },
      { type: "DIAGRAM", id: "d1" },
      { type: "NOTE", id: "n1" },
    ]);
  });

  it("ignoriert externe Adressen, auch wenn ihr Pfad wie ein interner aussieht", () => {
    const md = "[x](https://evil.example/verweis/datei/f1) https://evil.example/api/files/f2/content [y](https://evil.example:/api/files/f3/content)";
    expect(extractReferences(md, { origins: ["https://brain.example.org"] })).toEqual([]);
    expect(extractReferences("[a](https://example.org) www.example.org/projekte/p/notizen/n1")).toEqual([]);
  });

  it("ignoriert umzäunte und eingerückte Codeblöcke sowie Inline-Code", () => {
    const md = [
      "Text mit `[a](/verweis/datei/c1)` Code.",
      "``Doppelt `/verweis/datei/c2` Backtick``",
      "```markdown",
      "[b](/verweis/datei/c3)",
      "```",
      "~~~~",
      "![c](/api/files/c4/content)",
      "```",
      "noch im Block /verweis/datei/c5",
      "~~~~",
      "",
      "    [eingerückt](/verweis/datei/c6)",
      "",
      "[echt](/verweis/datei/ok)",
    ].join("\n");
    expect(extractReferences(md)).toEqual([{ type: "FILE", id: "ok" }]);
  });

  it("eingerückte Listenfortsetzungen sind kein Code", () => {
    const md = ["- Punkt", "", "    [weiter](/verweis/notiz/n9)"].join("\n");
    expect(extractReferences(md)).toEqual([{ type: "NOTE", id: "n9" }]);
  });

  it("ein nicht geschlossener Codeblock reicht bis zum Ende", () => {
    expect(extractReferences("```\n[a](/verweis/datei/x)\n")).toEqual([]);
  });

  it("stripCode behält die Zeilenzahl", () => {
    const md = "a\n```\nb\n```\nc";
    expect(stripCode(md).split("\n")).toHaveLength(5);
  });

  it("Windows-Zeilenenden", () => {
    expect(extractReferences("```\r\n[a](/verweis/datei/x)\r\n```\r\n[b](/verweis/datei/y)")).toEqual([{ type: "FILE", id: "y" }]);
  });
});

describe("Verweis einfügen: fertiges Markdown", () => {
  it("Bilder eingebettet, alles andere als stabiler Link; Klammern entschärft", () => {
    expect(referenceMarkdown({ type: "FILE", id: "f1", title: "foto.png", fileKind: "image" })).toBe("![foto.png](/api/files/f1/content)");
    expect(referenceMarkdown({ type: "FILE", id: "f2", title: "Plan [v2].pdf", fileKind: "pdf" })).toBe("[Plan \\[v2\\].pdf](/verweis/datei/f2)");
    expect(referenceMarkdown({ type: "NOTE", id: "n1", title: "Zeile\nzwei" })).toBe("[Zeile zwei](/verweis/notiz/n1)");
    expect(referenceMarkdown({ type: "DIAGRAM", id: "d1", title: "Ablauf" })).toBe("[Ablauf](/verweis/grafik/d1)");
    // Das Ergebnis erkennt der Parser wieder.
    expect(extractReferences(referenceMarkdown({ type: "BOOKMARK", id: "b1", title: "x" }))).toEqual([{ type: "BOOKMARK", id: "b1" }]);
  });
});