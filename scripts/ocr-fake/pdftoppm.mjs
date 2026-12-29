#!/usr/bin/env node
// Schein-pdftoppm — NUR für Tests (PDFTOPPM_BIN=scripts/ocr-fake/pdftoppm.mjs).
// Erwartet `-f N -l N -r DPI -gray -png -singlefile <pdf> <ausgabe>` und legt
// `<ausgabe>.png` an. Enthält das PDF die Markierung „OCR-TEST“, steht sie
// auch im Bild (der Schein-tesseract „erkennt“ nur dann Text).
// Steht „OCR-ERST-KAPUTT“ im PDF, scheitert der erste Aufruf für diesen Inhalt,
// jeder weitere gelingt (E2E für „Erneut lesen“; nur für einseitige PDFs).
// „OCR-ERST-UNLESBAR <kennung>“ reicht es ins Bild weiter (siehe tesseract.mjs).
//   OCR_TEST_RASTER_FAIL_PAGES  bei diesen Seiten Fehler (z. B. „2,4“; „alle“ = immer)
//   OCR_TEST_RASTER_NO_FILE_PAGES  bei diesen Seiten Exit 0, aber kein Bild
//   OCR_TEST_RASTER_DAMAGED_PAGES  bei diesen Seiten Exit 0, Fehlermeldung und leeres Bild (wie das echte Programm bei zerstörten Bilddaten)
//   OCR_TEST_PAGES  Seitenzahl des „PDFs“ (Standard 100): darüber Fehler wie beim echten Programm
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const args = process.argv.slice(2);
if (args.includes("-v")) {
  console.error("pdftoppm version 22.02.0 (Schein)");
  process.exit(0);
}
const page = Number(args[args.indexOf("-f") + 1]);
const input = args[args.length - 2];
const outBase = args[args.length - 1];
if (!args.includes("-singlefile") || !args.includes("-png") || !Number.isInteger(page) || !input || !outBase) {
  console.error("Schein-pdftoppm: unerwartete Argumente");
  process.exit(2);
}
if (!existsSync(input)) {
  console.error("Schein-pdftoppm: PDF fehlt");
  process.exit(1);
}
if (page > Number(process.env.OCR_TEST_PAGES ?? 100)) {
  console.error("Wrong page range given: the first page (" + page + ") can not be after the last page.");
  process.exit(99);
}
if (readFileSync(input).includes("OCR-ERST-KAPUTT")) {
  // Merker im Arbeitsordner der Texterkennung (DATA_DIR der Tests), je Inhalt.
  const marker = join(dirname(dirname(outBase)), `schein-${basename(input)}`);
  if (!existsSync(marker)) {
    writeFileSync(marker, "");
    console.error("Syntax Error: Couldn't read page (Schein, erster Versuch)");
    process.exit(1);
  }
}
const listed = (name) => (process.env[name] ?? "").split(",").some((p) => p === "alle" || p === String(page));
if (listed("OCR_TEST_RASTER_FAIL_PAGES")) {
  console.error("Syntax Error: Couldn't read page (Schein)");
  process.exit(1);
}
if (listed("OCR_TEST_RASTER_NO_FILE_PAGES")) process.exit(0);
if (listed("OCR_TEST_RASTER_DAMAGED_PAGES")) {
  console.error("Corrupt JPEG data: 331 extraneous bytes before marker 0x2a");
  writeFileSync(`${outBase}.png`, `Seite ${page} leer`);
  process.exit(0);
}
const pdf = readFileSync(input, "latin1");
writeFileSync(`${outBase}.png`, `Seite ${page}${pdf.includes("OCR-TEST") ? " OCR-TEST" : ""} ${/OCR-ERST-UNLESBAR [\w-]+/.exec(pdf)?.[0] ?? ""}`);
