#!/usr/bin/env node
// Schein-tesseract — NUR für Tests (TESSERACT_BIN=scripts/ocr-fake/tesseract.mjs).
// Erwartet `<bild> stdout -l deu+eng --psm 3` und schreibt einen festen,
// selbst ausgedachten Text mit dem Dateinamen des Bildes auf stdout — aber
// nur, wenn das Bild die Markierung „OCR-TEST“ enthält (sonst „nichts
// erkannt“). So erkennt der E2E-Gesamtlauf nicht plötzlich Text in den
// Bildern anderer Specs.
// Steht „OCR-ERST-UNLESBAR <kennung>“ im Seitenbild eines PDFs, scheitert der
// erste Aufruf für diese Kennung, jeder weitere gelingt (E2E für „Erneut lesen“).
// Steuerung (nur mit Test-Datenbank an Kindprozesse weitergereicht):
//   OCR_TEST_DELAY_MS   Laufzeit je Seite (Standard 50 ms)
//   OCR_TEST_EMPTY=1    nichts erkannt
//   OCR_TEST_FAIL=1     Fehler (Exit 1)
//   OCR_TEST_FAIL_PAGES Fehler nur bei diesen Seiten eines PDFs bzw. mehrseitigen TIFF (z. B. „2,4“)
//   OCR_TEST_UNREADABLE_PAGES  Bilddaten dieser TIFF-Seiten unlesbar: wie das echte Programm Meldung auf stderr, kein Text, Exit 0
//   OCR_TEST_IMAGE_PAGES  so viele Seiten im Bild (mehrseitiges TIFF), getrennt mit Seitenvorschub
// Mit `-c tessedit_page_number=N` (ab 0) liest es nur diese Seite und meldet wie
// das echte Programm „Page N+1“ auf stderr (nicht für die erste); Seiten hinter
// OCR_TEST_IMAGE_PAGES enden dann ohne Meldung und ohne Text mit Exit 0.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("tesseract 5.3.0 (Schein)");
  process.exit(0);
}
const [input, out] = args;
if (!input || out !== "stdout" || args[args.indexOf("-l") + 1] !== "deu+eng") {
  console.error("Schein-tesseract: <bild> stdout -l deu+eng erwartet");
  process.exit(2);
}
if (!existsSync(input)) {
  console.error("Schein-tesseract: Bild fehlt");
  process.exit(2);
}
await new Promise((r) => setTimeout(r, Number(process.env.OCR_TEST_DELAY_MS ?? 50)));
const once = /OCR-ERST-UNLESBAR ([\w-]+)/.exec(readFileSync(input, "latin1"))?.[1];
if (once) {
  // Merker im Ordner der Texterkennung (DATA_DIR der Tests), über dem Arbeitsordner des Laufs.
  const marker = path.join(path.dirname(path.dirname(input)), `schein-${once}`);
  if (!existsSync(marker)) {
    writeFileSync(marker, "");
    console.error("Schein-tesseract: erster Versuch scheitert");
    process.exit(1);
  }
}
const pageArg = args.find((a) => a.startsWith("tessedit_page_number="));
const page = pageArg ? Number(pageArg.split("=")[1]) + 1 : null;
const failPages = (process.env.OCR_TEST_FAIL_PAGES ?? "").split(",").filter(Boolean);
if (process.env.OCR_TEST_FAIL === "1" || failPages.some((p) => path.basename(input) === `seite-${p}.png` || p === String(page))) {
  console.error("Schein-tesseract: Fehler");
  process.exit(1);
}
if ((process.env.OCR_TEST_UNREADABLE_PAGES ?? "").split(",").includes(String(page ?? 1))) {
  console.error("Error in pixReadFromTiffStream: spp = 2, read fail at line 0");
  process.exit(0);
}
if (page && process.env.OCR_TEST_IMAGE_PAGES && page > Number(process.env.OCR_TEST_IMAGE_PAGES)) process.exit(0);
if (page && page > 1) console.error(`Page ${page}`);
if (process.env.OCR_TEST_EMPTY === "1" || !readFileSync(input).includes("OCR-TEST")) process.exit(0);
const name = page ? `Seite ${page}` : path.basename(input);
const more = page ? "" : "\fWeitere Seite des Bildes mit genug Buchstaben.\n".repeat(Math.max(0, Number(process.env.OCR_TEST_IMAGE_PAGES ?? 1) - 1));
process.stdout.write(
  `Erkannter Text aus ${name}.\n\nSehr geehrte Damen und Herren, wir bestätigen Ihren Termin am 14.01.2099 um 10 Uhr in der Werkstatt.\nDer Rechnungsbetrag von 249,90 € ist zahlbar auf DE89 3704 0044 0532 0130 00.\n${more}`,
);
