/**
 * Bilder vor und nach tesseract prüfen (Issue #187, mit den Programmen im Image
 * nachgestellt).
 *
 * Vorher: Hält tesseract eine Datei nicht für ein Bild, liest es sie als
 * LISTE VON BILDPFADEN. Eine hochgeladene Textdatei „x.png“ könnte so andere
 * Bilder auf dem Server lesen lassen, an Rechten und Seitengrenze vorbei.
 * Deshalb kommt nur an tesseract, was mit einer Bildkennung beginnt.
 *
 * Nachher: Kann es die Bilddaten eines TIFF nicht lesen, endet es mit Exit 0 und
 * ohne Text, wie bei einer leeren Seite. Nur stderr verrät den Unterschied.
 */
import { open } from "node:fs/promises";

import { DAMAGED_PAGE } from "./raster";

/** Anfänge der Formate aus `OCR_IMAGE_TYPES`; TIFF und BigTIFF in beiden Bytefolgen. */
const SIGNATURES = ["\x89PNG\r\n\x1a\n", "\xff\xd8\xff", "II*\0", "MM\0*", "II+\0", "MM\0+", "GIF87a", "GIF89a", "BM"];

/** Beginnt die Datei wie eines der lesbaren Bildformate? */
export async function hasImageSignature(filePath: string): Promise<boolean> {
  const file = await open(filePath, "r");
  try {
    const buf = Buffer.alloc(12);
    const { bytesRead } = await file.read(buf, 0, buf.length, 0);
    const head = buf.toString("latin1", 0, bytesRead);
    return SIGNATURES.some((s) => head.startsWith(s)) || (head.startsWith("RIFF") && head.slice(8) === "WEBP");
  } finally {
    await file.close();
  }
}

/** Grund für eine Datei ohne Bildkennung. */
export const NOT_AN_IMAGE = "Die Datei ist kein Bild oder beschädigt";

/** Heile, aber seltene TIFF: gekachelt oder nach Farben getrennt gespeichert. */
export const UNSUPPORTED_TIFF = "Diese Art von TIFF wird nicht unterstützt";

/** Grund in Anwendersprache, wenn tesseract laut Fehlerausgabe das Bild nicht lesen konnte; sonst null. */
export function imageReadProblem(stderr: string): string | null {
  if (/^Error in pixReadFromTiffStream: (?:tiled format is not supported|invalid tiffbpl)/m.test(stderr)) return UNSUPPORTED_TIFF;
  return /Error in pixRead\w*:|cannot be read!/.test(stderr) ? DAMAGED_PAGE : null;
}
