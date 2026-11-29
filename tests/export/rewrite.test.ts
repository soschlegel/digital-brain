import { describe, expect, it } from "vitest";

import { findReferenceSpans } from "@/lib/content/reference-parse";
import { rewriteReferences, type ExportTarget } from "@/lib/export/rewrite";

const targets: Record<string, ExportTarget> = {
  "FILE:f1": { zipPath: "dateien/Notizen-Anhänge/bild 1.png" },
  "NOTE:n2": { zipPath: "topics/t/notizen/Zweite.md" },
  "DIAGRAM:d1": { zipPath: "grafiken/Ablauf.excalidraw" },
  "BOOKMARK:b1": { externalUrl: "https://example.org/a b(c)" },
};
const resolve = (ref: { type: string; id: string }, raw: string): ExportTarget => {
  if (ref.type === "DIAGRAM" && raw.includes("/vorschau")) return { zipPath: "grafiken/Ablauf.png" };
  return targets[`${ref.type}:${ref.id}`] ?? null;
};

describe("Verweise im Export umschreiben", () => {
  it("findet Fundstellen mit Position (auch Doppelte), Codeblöcke nicht", () => {
    const md = "a [x](/verweis/datei/f1) `/verweis/datei/f1`\n```\n/verweis/datei/f1\n```\n![b](/api/files/f1/content)";
    const spans = findReferenceSpans(md);
    expect(spans.map((s) => md.slice(s.start, s.end))).toEqual(["/verweis/datei/f1", "/api/files/f1/content"]);
  });

  it("schreibt Bilder, Notizen, Grafiken relativ und Links als Adresse um", () => {
    const md = [
      "![Bild](/api/files/f1/content)",
      "[Notiz](/verweis/notiz/n2) und [alt](/projekte/p/topics/t/notizen/n2)",
      "[Grafik](/verweis/grafik/d1) ![Vorschau](/api/grafiken/d1/vorschau)",
      "[Link](/verweis/link/b1)",
    ].join("\n");
    const r = rewriteReferences(md, "notizen/Erste.md", resolve);
    expect(r.text).toBe(
      [
        "![Bild](../dateien/Notizen-Anh%C3%A4nge/bild%201.png)",
        "[Notiz](../topics/t/notizen/Zweite.md) und [alt](../topics/t/notizen/Zweite.md)",
        "[Grafik](../grafiken/Ablauf.excalidraw) ![Vorschau](../grafiken/Ablauf.png)",
        "[Link](https://example.org/a%20b%28c%29)",
      ].join("\n"),
    );
    expect(r.rewritten).toBe(6);
    expect(r.unresolved).toBe(0);
  });

  it("lässt Verweise auf Nicht-Exportiertes unverändert und zählt sie", () => {
    const md = "[geheim](/verweis/datei/zz) und [extern](https://example.org/verweis/datei/f1) `[c](/verweis/datei/zz)`";
    const r = rewriteReferences(md, "notizen/a.md", resolve);
    expect(r.text).toBe(md);
    expect(r.unresolved).toBe(1);
    expect(r.rewritten).toBe(0);
  });

  it("absolute Adressen der eigenen App zählen als intern", () => {
    const r = rewriteReferences("[x](https://brain.example.de/verweis/datei/f1?version=2)", "a.md", resolve, { origins: ["https://brain.example.de"] });
    expect(r.text).toBe("[x](dateien/Notizen-Anh%C3%A4nge/bild%201.png)");
  });

  it("Windows-Zeilenenden werden normalisiert", () => {
    const r = rewriteReferences("a\r\n[x](/verweis/datei/f1)\r\n", "n/a.md", resolve);
    expect(r.text).toBe("a\n[x](../dateien/Notizen-Anh%C3%A4nge/bild%201.png)\n");
  });
});
