/**
 * Erstauswertung ohne KI: reine Teile neben analyze.ts — Eckdaten der
 * Zielseite, Texterkennung (Argumente, Bereinigung, Zusammenführen mit der
 * Textebene), Eingaben je Quellart, Kalender-Gegenstand.
 */
import path from "node:path";

import { describe, expect, it } from "vitest";

import { htmlToPageText, isoDate } from "@/lib/bookmarks/page-text";
import { parseSubject, subjectOf } from "@/lib/calendar/source-entries";
import { mergeOcr } from "@/lib/content/sources";
import { bookmarkAnalysisInput, languageCode } from "@/lib/insights/service";
import { cutOffNote, shortenedNote } from "@/lib/ocr/notes";
import { cleanOcrText, ocrCandidate, pdftoppmArgs, tesseractArgs } from "@/lib/ocr/run";
import { dataDir } from "@/lib/data-dir";

describe("Eckdaten der Zielseite", () => {
  it("liest Website-Name, Veröffentlichung, Sprache und Autor", () => {
    const html = `<!doctype html><html lang="de-DE"><head><title>Preise steigen</title>
      <meta property="og:site_name" content="Beispiel-Zeitung">
      <meta property="article:published_time" content="2026-11-30T08:00:00+01:00">
      <meta name="author" content="Erika Muster"></head>
      <body><article><p>Text des Artikels.</p></article></body></html>`;
    expect(htmlToPageText(html).meta).toEqual({ siteName: "Beispiel-Zeitung", published: "2026-11-30T07:00:00.000Z", language: "de-DE", author: "Erika Muster" });
  });

  it("nimmt das Datum aus JSON-LD oder <time> im Artikel, verwirft Unsinn", () => {
    const ld = `<html><head><script type="application/ld+json">{"@type":"NewsArticle","datePublished":"2026-10-01T12:00:00Z"}</script></head><body>x</body></html>`;
    expect(htmlToPageText(ld).meta?.published).toBe("2026-10-01T12:00:00.000Z");
    const time = `<html><body><article><time datetime="2025-05-04">4. Mai</time><p>Text</p></article></body></html>`;
    expect(htmlToPageText(time).meta?.published).toBe("2025-05-04T00:00:00.000Z");
    expect(isoDate("gestern")).toBeUndefined();
    expect(isoDate("1890-01-01")).toBeUndefined();
    expect(htmlToPageText(`<html lang="javascript:alert(1)"><body>x</body></html>`).meta).toBeUndefined();
    expect(htmlToPageText(`<html><head><meta name="author" content="https://example.org/profil"></head><body>x</body></html>`).meta).toBeUndefined();
  });

  it("Link ohne Angaben: Host als Website, Bezug für Termine ist der Abruf", () => {
    const fetchedAt = new Date("2026-11-01T00:00:00Z");
    const input = bookmarkAnalysisInput({ url: "https://www.example.org/a", finalUrl: null, title: "A", createdAt: new Date(0), fetchedAt, contentTitle: null, contentDescription: null, contentText: "Text", contentMeta: null });
    expect(input.facts).toEqual({ kind: "link", site: "example.org" });
    expect(input.reference).toBe(fetchedAt);
    expect(languageCode("de-DE")).toBe("de");
    expect(languageCode("<script>")).toBeUndefined();
  });
});

describe("Texterkennung (rein)", () => {
  const inData = (p: string) => path.join(dataDir(), p);

  it("feste Argumente, nur Pfade im Datenordner", () => {
    const pdf = inData("files/abc");
    const out = inData("texterkennung/x/seite-3");
    expect(pdftoppmArgs({ input: pdf, page: 3, outBase: out })).toEqual(["-f", "3", "-l", "3", "-r", "200", "-gray", "-png", "-singlefile", pdf, out]);
    expect(tesseractArgs(`${out}.png`)).toEqual([`${out}.png`, "stdout", "-l", "deu+eng", "--psm", "3"]);
    expect(() => tesseractArgs("/etc/passwd")).toThrow();
    expect(() => tesseractArgs("-l")).toThrow();
    // Eine Seite eines mehrseitigen TIFF; tesseract zählt ab 0 (Issue #180).
    expect(tesseractArgs(`${out}.png`, 3).slice(-2)).toEqual(["-c", "tessedit_page_number=2"]);
    for (const bad of [0, 1.5, Number.NaN]) expect(() => tesseractArgs(`${out}.png`, bad)).toThrow();
    expect(() => pdftoppmArgs({ input: pdf, page: 0, outBase: out })).toThrow();
  });

  it("bereinigt den Text; Fotos ohne Schrift ergeben nichts", () => {
    expect(cleanOcrText("Sehr geehrte Damen und Herren,\u0007 \n\n\n\nvielen Dank.")).toBe("Sehr geehrte Damen und Herren,\n\nvielen Dank.");
    expect(cleanOcrText("| ~ = _ ' ,\n.. a")).toBe("");
  });

  it("Kandidaten: PDF und Rasterbilder bis 20 MB, kein SVG", () => {
    expect(ocrCandidate({ name: "scan.pdf", mimeType: "application/pdf", size: 10 })).toBe(true);
    expect(ocrCandidate({ name: "foto.jpg", mimeType: "image/jpeg", size: 1000 })).toBe(true);
    expect(ocrCandidate({ name: "fax.TIFF", mimeType: "image/tiff", size: 1000 })).toBe(true);
    expect(ocrCandidate({ name: "riesig.png", mimeType: "image/png", size: 50 * 1024 * 1024 })).toBe(false);
    expect(ocrCandidate({ name: "logo.svg", mimeType: "image/svg+xml", size: 10 })).toBe(false);
    expect(ocrCandidate({ name: "notiz.txt", mimeType: "text/plain", size: 10 })).toBe(false);
  });

  it("Hinweis auf gekürzten Text je Seite", () => {
    expect(shortenedNote([], 20_000, true)).toBeNull();
    expect(shortenedNote([1], 20_000, false)).toBe("Sehr viel Text: Nur die ersten 20.000 Zeichen sind übernommen.");
    expect(shortenedNote([1, 4], 20_000, true)).toBe("Sehr viel Text auf 2 Seiten (Seiten 1, 4): Je Seite sind nur die ersten 20.000 Zeichen übernommen.");
    expect(shortenedNote([1, 4, 5, 6], 20_000, true)).toContain("(Seiten 1, 4, 5 und weitere)");
  });

  it("setzt erkannten Text nur in leere Seiten ein", () => {
    const res = { ok: true as const, document: { format: "pages" as const, pages: ["Echte Textebene mit genug Zeichen auf Seite eins.", "", " "] }, truncated: false, meta: { pageCount: 3 }, scan: true };
    const doc = mergeOcr(res, [{ page: 1, text: "OCR eins" }, { page: 3, text: "OCR drei" }], "pdf");
    expect(doc).toEqual({ format: "pages", pages: ["Echte Textebene mit genug Zeichen auf Seite eins.", "", "OCR drei"] });
    expect(mergeOcr({ ok: false, reason: "x", scan: true }, [{ page: 1, text: "Foto-Text" }], "image")).toEqual({ format: "text", text: "Foto-Text" });
    expect(mergeOcr({ ok: false, reason: "x", scan: true, meta: { pageCount: 2 } }, [{ page: 2, text: "Zwei" }], "pdf")).toEqual({ format: "pages", pages: ["", "Zwei"] });
  });
});

describe("Hinweis auf vorzeitiges Ende des Bildmodells (Issue #180)", () => {
  it("nennt die Seiten, Bilder haben keine", () => {
    expect(cutOffNote([], true)).toBeNull();
    expect(cutOffNote([3], true)).toBe("Auf Seite 3 hat die KI vorzeitig aufgehört; der Text ist vermutlich unvollständig.");
    expect(cutOffNote([1, 2, 4, 7], true)).toBe("Auf 4 Seiten (Seiten 1, 2, 4 und weitere) hat die KI vorzeitig aufgehört; der Text ist vermutlich unvollständig.");
    expect(cutOffNote([1], false)).toBe("Die KI hat vorzeitig aufgehört; der Text ist vermutlich unvollständig.");
  });
});

describe("Gegenstand im Kalender-Dialog", () => {
  it("Notiz-Id unverändert, Dateien und Links mit Präfix", () => {
    expect(parseSubject("cmabc123")).toEqual({ kind: "NOTE", id: "cmabc123" });
    expect(parseSubject(subjectOf("FILE", "f1"))).toEqual({ kind: "FILE", id: "f1" });
    expect(parseSubject("bookmark:b1")).toEqual({ kind: "BOOKMARK", id: "b1" });
    expect(() => parseSubject("repo:x")).toThrow();
    expect(() => parseSubject("file:a:b")).toThrow();
  });
});
