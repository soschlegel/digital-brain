import { describe, expect, it } from "vitest";

import {
  EXCALIDRAW_MAX_ELEMENTS,
  MERMAID_MAX_CHARS,
  PREVIEW_MAX_EDGE,
  checkPreviewPng,
  normalizeDiagramContent,
  previewFromDataUrl,
} from "@/lib/diagrams/content";
import { diagramIndexText, excalidrawTexts } from "@/lib/diagrams/index-text";
import { MERMAID_TEMPLATES } from "@/lib/diagrams/templates";
import { ValidationError } from "@/lib/errors";

const PNG_1x1_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("diagramIndexText", () => {
  it("Mermaid: Titel + Quelltext", () => {
    expect(diagramIndexText({ title: " Ablauf ", kind: "MERMAID", content: "flowchart TD\r\n  A --> B\n" })).toEqual({
      title: "Ablauf",
      text: "Ablauf\n\nflowchart TD\n  A --> B",
    });
  });

  it("Excalidraw: Titel + Texte der Textelemente (ohne gelöschte)", () => {
    const content = JSON.stringify({
      type: "excalidraw",
      elements: [
        { id: "1", type: "rectangle" },
        { id: "2", type: "text", text: "Hallo\nWelt", originalText: "Hallo Welt" },
        { id: "3", type: "text", text: "weg", isDeleted: true },
        { id: "4", type: "frame", name: "Rahmen A" },
        { id: "5", type: "text", text: "  " },
      ],
    });
    expect(excalidrawTexts(content)).toEqual(["Hallo Welt", "Rahmen A"]);
    expect(diagramIndexText({ title: "Skizze", kind: "EXCALIDRAW", content })).toEqual({ title: "Skizze", text: "Skizze\n\nHallo Welt\nRahmen A" });
  });

  it("kaputtes JSON → nur Titel; gar nichts → null", () => {
    expect(diagramIndexText({ title: "T", kind: "EXCALIDRAW", content: "{" })).toEqual({ title: "T", text: "T" });
    expect(diagramIndexText({ title: " ", kind: "EXCALIDRAW", content: "{}" })).toBeNull();
    expect(diagramIndexText({ title: "", kind: "MERMAID", content: "" })).toBeNull();
  });
});

describe("normalizeDiagramContent", () => {
  it("Mermaid: Zeilenenden, Länge", () => {
    expect(normalizeDiagramContent("MERMAID", "a\r\nb\rc")).toBe("a\nb\nc");
    expect(() => normalizeDiagramContent("MERMAID", "x".repeat(MERMAID_MAX_CHARS + 1))).toThrow(ValidationError);
  });

  it("Excalidraw: Format, Elementzahl, Bilder", () => {
    const base = { type: "excalidraw", version: 2, elements: [], appState: { theme: "dark", gridSize: 20 } };
    expect(JSON.parse(normalizeDiagramContent("EXCALIDRAW", JSON.stringify(base)))).toEqual({
      type: "excalidraw",
      version: 2,
      source: "digital-brain",
      elements: [],
      appState: { gridSize: 20 },
      files: {},
    });
    expect(() => normalizeDiagramContent("EXCALIDRAW", "[]")).toThrow(ValidationError);
    const many = { ...base, elements: Array.from({ length: EXCALIDRAW_MAX_ELEMENTS + 1 }, (_, i) => ({ id: `e${i}`, type: "line" })) };
    expect(() => normalizeDiagramContent("EXCALIDRAW", JSON.stringify(many))).toThrow(ValidationError);
    const badFile = { ...base, files: { f: { id: "f", mimeType: "text/html", dataURL: "data:text/html;base64,PGI+" } } };
    expect(() => normalizeDiagramContent("EXCALIDRAW", JSON.stringify(badFile))).toThrow(ValidationError);
    const goodFile = { ...base, files: { f: { id: "f", mimeType: "image/png", dataURL: `data:image/png;base64,${PNG_1x1_B64}`, created: 1 } } };
    expect(JSON.parse(normalizeDiagramContent("EXCALIDRAW", JSON.stringify(goodFile))).files.f.id).toBe("f");
  });
});

describe("Vorschaubild", () => {
  it("nimmt nur echte, kleine PNGs", () => {
    expect(previewFromDataUrl(`data:image/png;base64,${PNG_1x1_B64}`).length).toBeGreaterThan(30);
    expect(() => previewFromDataUrl("data:image/svg+xml;base64,PHN2Zy8+")).toThrow(ValidationError);
    expect(() => checkPreviewPng(new TextEncoder().encode("<svg onload=alert(1)>".padEnd(40, " ")))).toThrow(ValidationError);
    const big = new Uint8Array(Buffer.from(PNG_1x1_B64, "base64"));
    new DataView(big.buffer).setUint32(16, PREVIEW_MAX_EDGE + 1);
    expect(() => checkPreviewPng(big)).toThrow(/Abmessungen/);
  });
});

describe("Vorlagen", () => {
  it("decken die gängigen Arten ab", () => {
    expect(MERMAID_TEMPLATES.map((t) => t.id)).toEqual(["flowchart", "sequence", "er", "mindmap", "gantt", "state"]);
  });
});
