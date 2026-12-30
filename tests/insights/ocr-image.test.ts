/** Prüfung der Bilder vor und nach tesseract (lib/ocr/image.ts, Issue #187). */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasImageSignature, imageReadProblem, UNSUPPORTED_TIFF } from "@/lib/ocr/image";
import { DAMAGED_PAGE } from "@/lib/ocr/raster";

import { makeTiff } from "../support/fixtures";

describe("Bildkennung", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "bild-"));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));
  const check = async (content: Buffer) => {
    const file = path.join(dir, "bild");
    await writeFile(file, content);
    return hasImageSignature(file);
  };

  it("erkennt alle lesbaren Formate", async () => {
    for (const s of ["\x89PNG\r\n\x1a\nxx", "\xff\xd8\xff\xe0xx", "GIF89axx", "GIF87axx", "BMxxxx", "RIFFxxxxWEBPVP8 "]) expect(await check(Buffer.from(s, "latin1"))).toBe(true);
    for (const opts of [{}, { bigEndian: true }, { big: true }, { big: true, bigEndian: true }]) expect(await check(makeTiff(1, "", opts))).toBe(true);
  });

  it("lehnt Pfadlisten, Adressen und Leeres ab", async () => {
    for (const s of ["", "II", "/srv/data/app/files/ab/abcdef\n", "https://example.com/a.png\n", "RIFFxxxxWAVE", "%PDF-1.7"]) expect(await check(Buffer.from(s))).toBe(false);
  });
});

it("Fehlerausgabe von tesseract: unlesbar, nicht unterstützt oder nur leer", () => {
  // Wortlaute von Tesseract 5.3.0 mit Leptonica 1.82.0 (Fassung im Image).
  expect(imageReadProblem("Error in pixReadFromTiffStream: spp = 2, read fail at line 1216\n")).toBe(DAMAGED_PAGE);
  expect(imageReadProblem("tesseract beendet mit Code 1: Error in pixRead: image file not found: II* Image file II* cannot be read! Error during processing.")).toBe(DAMAGED_PAGE);
  expect(imageReadProblem("Error in pixReadFromTiffStream: tiled format is not supported\n")).toBe(UNSUPPORTED_TIFF);
  expect(imageReadProblem("Page 2\nEstimating resolution as 200\nEmpty page!!\nError in boxClipToRectangle: box outside rectangle\n")).toBeNull();
  expect(imageReadProblem("")).toBeNull();
});
