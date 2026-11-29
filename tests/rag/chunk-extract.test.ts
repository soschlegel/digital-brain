import { describe, expect, it } from "vitest";

import { chunkCode, chunkDocument, chunkMarkdown, markdownSections, passageText, splitText, TEXT_CHUNK } from "@/lib/rag/chunk";
import { decodeText, extractFromBuffer, htmlToMarkdownText, looksBinary } from "@/lib/rag/extract";

import { makeBrokenPdf, makeDocx, makePdf } from "../support/fixtures";

const para = (n: number, word = "Wort") => Array.from({ length: n }, (_, i) => `${word}${i}`).join(" ") + ".";

describe("Chunking", () => {
  it("kurzer Text bleibt ein Chunk", () => {
    expect(splitText("Hallo Welt.\n\nZweiter Absatz.")).toEqual(["Hallo Welt.\n\nZweiter Absatz."]);
  });

  it("langer Text: Chunks unter max, überlappend, nichts geht verloren", () => {
    const paragraphs = Array.from({ length: 40 }, (_, i) => para(25, `p${i}w`));
    const chunks = splitText(paragraphs.join("\n\n"));
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(TEXT_CHUNK.max);
    for (const p of paragraphs) expect(chunks.some((c) => c.includes(p))).toBe(true);
    // Überlappung: der letzte Absatz eines Chunks steht am Anfang des nächsten
    for (let i = 1; i < chunks.length; i++) {
      const lastOfPrev = chunks[i - 1].split("\n\n").pop()!;
      expect(chunks[i].includes(lastOfPrev.slice(-50))).toBe(true);
    }
  });

  it("überlanger Absatz wird an Sätzen bzw. Wörtern geteilt", () => {
    const sentences = Array.from({ length: 60 }, (_, i) => `Das ist Satz Nummer ${i} mit etwas Inhalt.`).join(" ");
    const chunks = splitText(sentences);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(TEXT_CHUNK.max);
    const noSpaces = "x".repeat(5000);
    for (const c of splitText(noSpaces)) expect(c.length).toBeLessThanOrEqual(TEXT_CHUNK.max);
  });

  it("Markdown: Überschriftenpfad, Code-Blöcke zählen nicht als Überschrift", () => {
    const md = [
      "Einleitung ohne Überschrift.",
      "# Kapitel A",
      "Text A.",
      "## Abschnitt A1",
      "Text A1.",
      "```bash",
      "# kein Heading",
      "```",
      "# Kapitel B",
      "## Abschnitt B1",
      "Text B1.",
    ].join("\n");
    const sections = markdownSections(md);
    expect(sections.map((s) => s.heading)).toEqual([[], ["Kapitel A"], ["Kapitel A", "Abschnitt A1"], ["Kapitel B"], ["Kapitel B", "Abschnitt B1"]]);
    const chunks = chunkMarkdown(md);
    // „Kapitel B“ hat keinen eigenen Text → kein Chunk
    expect(chunks.map((c) => c.heading ?? [])).toEqual([[], ["Kapitel A"], ["Kapitel A", "Abschnitt A1"], ["Kapitel B", "Abschnitt B1"]]);
    expect(chunks[2].content).toContain("# kein Heading");
    expect(passageText("Notiz", chunks[2])).toBe(`passage: Notiz > Kapitel A > Abschnitt A1\n${chunks[2].content}`);
  });

  it("Code: Zeilenbereiche, Überlappung, lückenlos", () => {
    const code = Array.from({ length: 300 }, (_, i) => (i % 20 === 19 ? "" : `const v${i} = compute(${i}); // Zeile ${i + 1}`)).join("\n");
    const chunks = chunkCode(code);
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks[0].lineStart).toBe(1);
    expect(chunks.at(-1)!.lineEnd).toBe(299);
    for (let i = 1; i < chunks.length; i++) {
      expect(chunks[i].lineStart!).toBeLessThanOrEqual(chunks[i - 1].lineEnd! + 1); // lückenlos
      expect(chunks[i].lineStart!).toBeGreaterThan(chunks[i - 1].lineStart!); // Fortschritt
    }
    for (const c of chunks) {
      const first = Number(/Zeile (\d+)/.exec(c.content)![1]);
      expect(first).toBeGreaterThanOrEqual(c.lineStart!);
    }
  });

  it("PDF-Seiten tragen ihre Seitennummer", () => {
    const chunks = chunkDocument({ format: "pages", pages: ["Seite eins.", "", "Seite drei."] });
    expect(chunks).toEqual([
      { content: "Seite eins.", page: 1 },
      { content: "Seite drei.", page: 3 },
    ]);
  });
});

describe("Extraktion", () => {
  it("Kodierungen: UTF-8, UTF-8-BOM, UTF-16LE, Windows-1252", () => {
    expect(decodeText(Buffer.from("Grüße\r\naus Köln", "utf8"))).toBe("Grüße\naus Köln");
    expect(decodeText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("Bär", "utf8")]))).toBe("Bär");
    expect(decodeText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Öl", "utf16le")]))).toBe("Öl");
    expect(decodeText(Buffer.from([0x47, 0x72, 0xfc, 0xdf, 0x65]))).toBe("Grüße"); // latin1/cp1252
  });

  it("Binärerkennung", () => {
    expect(looksBinary(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1]))).toBe(true);
    expect(looksBinary(Buffer.from("ganz normaler Text\n"))).toBe(false);
    expect(decodeText(Buffer.from([1, 2, 3, 0, 5]))).toBeNull();
  });

  it("Text, Markdown, Code nach Endung", async () => {
    const md = await extractFromBuffer(Buffer.from("# T\nx"), { name: "a.md", mimeType: "text/markdown" });
    expect(md).toMatchObject({ ok: true, document: { format: "markdown" } });
    const ts = await extractFromBuffer(Buffer.from("const a = 1;"), { name: "a.ts", mimeType: "text/plain" });
    expect(ts).toMatchObject({ ok: true, document: { format: "code", language: "typescript" } });
    const unknownText = await extractFromBuffer(Buffer.from("nur Text"), { name: "LIESMICH", mimeType: "application/octet-stream" });
    expect(unknownText).toMatchObject({ ok: true, document: { format: "text", text: "nur Text" } });
  });

  it("Nicht Unterstütztes ist „nicht indexierbar“, kein Fehler", async () => {
    const png = await extractFromBuffer(Buffer.from([0x89, 0x50, 0x4e, 0x47]), { name: "bild.png", mimeType: "image/png" });
    expect(png.ok).toBe(false);
    const zip = await extractFromBuffer(Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0]), { name: "a.zip", mimeType: "application/zip" });
    expect(zip).toMatchObject({ ok: false });
  });

  it("PDF: Text je Seite", async () => {
    const pdf = makePdf([["Erste Seite über Datensicherung."], ["Zweite Seite: Grüße aus Köln."]]);
    const res = await extractFromBuffer(pdf, { name: "doku.pdf", mimeType: "application/pdf" });
    expect(res.ok).toBe(true);
    if (!res.ok || res.document.format !== "pages") throw new Error("erwartet Seiten");
    expect(res.document.pages).toHaveLength(2);
    expect(res.document.pages[0]).toContain("Datensicherung");
    expect(res.document.pages[1]).toContain("Grüße aus Köln");
  });

  it("Defekte und passwortgeschützte PDFs sind nicht indexierbar, kein Fehler", async () => {
    const meta = { name: "kaputt.pdf", mimeType: "application/pdf" };
    expect(await extractFromBuffer(makeBrokenPdf(), meta)).toEqual({ ok: false, reason: "PDF ist beschädigt oder kein gültiges PDF." });
    expect(await extractFromBuffer(Buffer.alloc(0), meta)).toMatchObject({ ok: false });
    expect(await extractFromBuffer(Buffer.from("kein PDF"), meta)).toMatchObject({ ok: false });
    const locked = makePdf([["Geheimer Text"]], { passwordProtected: true });
    expect(await extractFromBuffer(locked, { name: "geheim.pdf", mimeType: "application/pdf" })).toEqual({
      ok: false,
      reason: "PDF ist passwortgeschützt.",
    });
  });

  it("Defektes DOCX ist nicht indexierbar, kein Fehler", async () => {
    const res = await extractFromBuffer(Buffer.from("PK\u0003\u0004kaputt"), { name: "a.docx", mimeType: "" });
    expect(res).toEqual({ ok: false, reason: "Word-Dokument ist beschädigt oder kein gültiges DOCX." });
  });

  it("DOCX: Absätze und Überschriften", async () => {
    const docx = makeDocx([{ heading: 1, text: "Projektplan" }, "Erster Absatz mit Inhalt & mehr.", { heading: 2, text: "Termine" }, "Zweiter Absatz."]);
    const res = await extractFromBuffer(docx, { name: "plan.docx", mimeType: "" });
    expect(res.ok).toBe(true);
    if (!res.ok || res.document.format !== "markdown") throw new Error("erwartet Markdown");
    expect(res.document.text).toBe("# Projektplan\n\nErster Absatz mit Inhalt & mehr.\n\n## Termine\n\nZweiter Absatz.");
    const chunks = chunkDocument(res.document);
    expect(chunks.at(-1)!.heading).toEqual(["Projektplan", "Termine"]);
  });

  it("HTML von mammoth → Markdown-Text", () => {
    expect(htmlToMarkdownText("<h2>Titel</h2><p>A &amp; B</p><ul><li>eins</li><li>zwei</li></ul>")).toBe("## Titel\n\nA & B\n\n- eins\n\n- zwei");
  });
});
