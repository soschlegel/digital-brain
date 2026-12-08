/**
 * Grenzen und Programme der Texterkennung aus der Umgebung (alle optional,
 * leer oder ungültig = Standard; docs/betrieb/variablen.md).
 */
import { positiveIntFromEnv } from "@/lib/env-number";

type Env = Record<string, string | undefined>;

export type OcrTool = "tesseract" | "pdftoppm";

const DEFAULT_BIN: Record<OcrTool, string> = { tesseract: "tesseract", pdftoppm: "pdftoppm" };
const ENV_BIN: Record<OcrTool, string> = { tesseract: "TESSERACT_BIN", pdftoppm: "PDFTOPPM_BIN" };

/** Programmpfad (TESSERACT_BIN, PDFTOPPM_BIN; leer = aus PATH). `.mjs` = Schein-Programm der Tests. */
export function ocrBin(tool: OcrTool, env: Env = process.env): string {
  return env[ENV_BIN[tool]]?.trim() || DEFAULT_BIN[tool];
}

/** Höchstens so viele Seiten je Datei (OCR_MAX_PAGES, Standard 20). */
export function ocrMaxPages(env: Env = process.env): number {
  return positiveIntFromEnv(env.OCR_MAX_PAGES, 20);
}

/** Zeitlimit je Datei in Sekunden (OCR_TIMEOUT_SECONDS, Standard 900). Danach bleibt, was bis dahin erkannt ist. */
export function ocrTimeoutMs(env: Env = process.env): number {
  return positiveIntFromEnv(env.OCR_TIMEOUT_SECONDS, 900) * 1000;
}

/** Zeitlimit je Seite (Rastern bzw. Erkennen): ein Hänger hält nicht die ganze Datei auf. */
export const OCR_PAGE_TIMEOUT_MS = 180_000;

/** Auflösung der Seitenbilder (dpi): Kompromiss aus Erkennungsgüte und Rechenzeit auf schwacher CPU. */
export const OCR_DPI = 200;

/** Größte Bilddatei für die Texterkennung (Fotos): größere wären auf dem NAS minutenlang beschäftigt. */
export const OCR_MAX_IMAGE_BYTES = 20 * 1024 * 1024;

/** Bildformate, die tesseract (leptonica) liest. SVG, ICO, AVIF nicht. */
export const OCR_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/tiff", "image/webp", "image/bmp", "image/gif"]);

/** Sprachen der Erkennung (tesseract-Kürzel). Sprachdaten: Debian-Pakete tesseract-ocr-deu/-eng (klein, im Image). */
export const OCR_LANGUAGES = "deu+eng";
