/**
 * Erstauswertung ohne KI (docs/komponenten/erstauswertung.md): PDF
 * hochladen → Kurzauszug „regelbasiert, ohne KI“, Eckdaten, Betrag, IBAN,
 * erkannter Termin → .ics laden → „Im Kalender“. Gescanntes PDF ohne
 * Textebene → Texterkennung (Schein-Programme scripts/ocr-fake/, vom
 * E2E-Lauf gesetzt) → erkannter Text in Erstauswertung und Suche. Schalter in
 * der Administration (instanzweit → @pflicht).
 *
 * Zielseiten von Links abrufen ist instanzweit und hat eine eigene Spec
 * (links-abruf.spec.ts); die Eckdaten von Links prüft tests/db/insights.db.test.ts.
 */
import { expect, test, type Page } from "@playwright/test";

import { makePdf, makeTiff } from "../tests/support/fixtures";

import { acceptDialogs, createProject, loginAsAdmin, uid, setSwitch } from "./support/helpers";

// Zeilen kurz genug für die Seitenbreite des Test-PDFs; das Test-PDF kennt kein €-Zeichen.
const LETTER = [
  "Die Stadtwerke Musterstadt erhöhen zum 1. März die Preise",
  "für Strom und Gas um durchschnittlich zwölf Prozent.",
  "Grund seien die gestiegenen Beschaffungskosten am Markt,",
  "teilte das Unternehmen am Montag mit.",
  "Die Eigentümerversammlung findet am 12.01.2099 um 18 Uhr statt.",
  "Der Abschlag beträgt künftig EUR 84,50 im Monat,",
  "zahlbar auf DE89 3704 0044 0532 0130 00.",
];

async function upload(page: Page, name: string, buffer: Buffer) {
  await page.getByRole("link", { name: "Dateien", exact: true }).click();
  await page.getByTestId("file-dropzone").locator("input[type=file]:not([capture])").setInputFiles([{ name, mimeType: "application/pdf", buffer }]);
  await page.getByTestId(`file-row-${name}`).getByRole("link").click();
  await expect(page).toHaveURL(/\/dateien\/[^/?]+$/);
}

/** Wartet (mit Neuladen), bis der Worker die Datei ausgewertet hat. */
async function waitFor(page: Page, testId: string, timeout = 60_000) {
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId(testId)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout });
}

test("PDF: Kurzauszug ohne KI, Eckdaten, Betrag, IBAN und Termin in den Kalender", async ({ page }) => {
  test.setTimeout(120_000);
  acceptDialogs(page);
  await loginAsAdmin(page);
  await createProject(page, `E2E Erstauswertung ${uid()}`);
  await upload(page, "stadtwerke.pdf", makePdf([LETTER, ["Seite zwei der Stadtwerke zum Strom."]]));

  await waitFor(page, "insight-panel");
  const summary = page.getByTestId("llm-summary");
  await expect(summary.getByTestId("llm-summary-badge")).toHaveText("regelbasiert, ohne KI");
  await expect(summary.getByTestId("llm-summary-text")).toContainText("Die Stadtwerke Musterstadt erhöhen");
  await expect(summary.getByTestId("llm-summary-keywords")).toContainText("Stadtwerke");

  const panel = page.getByTestId("insight-panel");
  await expect(panel.getByTestId("insight-fact-Seiten")).toHaveText("2");
  await expect(panel.getByTestId("insight-fact-Sprache")).toHaveText("Deutsch");
  await expect(panel.getByTestId("insight-amount")).toHaveText(["EUR 84,50"]);
  await expect(panel.getByTestId("insight-iban")).toHaveText(["DE89 3704 0044 0532 0130 00"]);

  // Termin: aufklappen, Dialog, .ics laden → „Im Kalender“.
  await panel.getByTestId("insight-dates-summary").click();
  const row = panel.getByTestId("insight-date").filter({ hasText: "Eigentümerversammlung" });
  await expect(row.getByTestId("insight-date-when")).toContainText("12.1.2099 18:00");
  await row.getByTestId("calendar-open").click();
  const dialog = row.getByTestId("calendar-dialog");
  await expect(dialog).toBeVisible();
  const download = page.waitForEvent("download");
  await dialog.getByTestId("calendar-ics").click();
  expect((await download).suggestedFilename()).toMatch(/\.ics$/);
  await expect(dialog.getByTestId("calendar-message")).toContainText(".ics-Datei geladen");
  await dialog.getByRole("button", { name: "Schließen" }).click();
  await page.reload();
  await page.getByTestId("insight-dates-summary").click();
  await expect(page.getByTestId("insight-date").filter({ hasText: "Eigentümerversammlung" }).getByTestId("insight-date-mark")).toContainText("als .ics geladen");
});

test("Scan ohne Textebene: Texterkennung liest den Text, Suche findet ihn", async ({ page }) => {
  test.setTimeout(180_000);
  await loginAsAdmin(page);
  await createProject(page, `E2E Texterkennung ${uid()}`);
  // Zwei leere Seiten (nur Bild, keine Textebene); die Markierung lässt den Schein-tesseract Text „erkennen“.
  await upload(page, "scan.pdf", Buffer.concat([makePdf([[], []]), Buffer.from("\n% OCR-TEST\n")]));

  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("insight-ocr")).toHaveAttribute("data-state", "DONE", { timeout: 1000 });
  }).toPass({ timeout: 120_000 });
  await expect(page.getByTestId("insight-ocr")).toContainText("Text per Texterkennung gelesen (2 Seiten");
  await waitFor(page, "insight-amounts");
  await expect(page.getByTestId("insight-amount")).toHaveText(["249,90 €"]);

  // Der erkannte Text ist durchsuchbar.
  await expect(async () => {
    await page.goto(`/suche?q=${encodeURIComponent("Werkstatt Rechnungsbetrag")}`);
    await expect(page.getByRole("link", { name: /scan\.pdf/ }).first()).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 60_000 });
});

test("TIFF: keine Vorschau, aber gelesen", async ({ page }) => {
  test.setTimeout(180_000);
  await loginAsAdmin(page);
  await createProject(page, `E2E TIFF ${uid()}`);
  await upload(page, "fax.tif", Buffer.from(`II*\u0000 OCR-TEST ${uid()}`, "latin1"));
  await expect(page.getByText("Für diesen Dateityp gibt es keine Vorschau.")).toBeVisible();
  await expect(page.getByTestId("file-preview-image")).toHaveCount(0);
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("insight-ocr")).toContainText("Text per Texterkennung gelesen (1 Seite", { timeout: 1000 });
  }).toPass({ timeout: 120_000 });
});

// Nur drei Seiten: je Seite ein Prozess mit niedrigster Priorität, unter Last Sekunden. Die Seitengrenze prüft tests/db/insights.db.test.ts.
test("Mehrseitiges TIFF: Seite für Seite gelesen", async ({ page }) => {
  test.setTimeout(180_000);
  await loginAsAdmin(page);
  await createProject(page, `E2E TIFF lang ${uid()}`);
  await upload(page, "faxe.tif", makeTiff(3, `OCR-TEST ${uid()}`));
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("insight-ocr")).toContainText("Text per Texterkennung gelesen (3 Seiten", { timeout: 1000 });
  }).toPass({ timeout: 120_000 });
});

test("Texterkennung fehlgeschlagen: „Erneut lesen“ startet sie neu", async ({ page }) => {
  test.setTimeout(240_000);
  await loginAsAdmin(page);
  await createProject(page, `E2E Erneut lesen ${uid()}`);
  // Der Schein-pdftoppm scheitert für diesen Inhalt nur beim ersten Mal.
  await upload(page, "kaputt.pdf", Buffer.concat([makePdf([[]]), Buffer.from(`\n% OCR-TEST OCR-ERST-KAPUTT ${uid()}\n`)]));
  const status = page.getByTestId("insight-ocr");
  await expect(async () => {
    await page.reload();
    await expect(status).toHaveAttribute("data-state", "FAILED", { timeout: 1000 });
  }).toPass({ timeout: 120_000 });
  await expect(status).toContainText("Texterkennung fehlgeschlagen");

  const retry = page.getByRole("button", { name: "Erneut lesen", exact: true });
  await retry.click();
  await expect(retry).toHaveCount(0);
  // Die Seite lädt den Stand selbst nach.
  await expect(status).toContainText("Text per Texterkennung gelesen (1 Seite", { timeout: 120_000 });
  await expect(retry).toHaveCount(0);
});

test("Keine Seite lesbar: „Erneut lesen“ auch bei „kein Text erkannt“, nicht beim leeren Bild", async ({ page }) => {
  test.setTimeout(240_000);
  await loginAsAdmin(page);
  await createProject(page, `E2E Unlesbar ${uid()}`);
  const status = page.getByTestId("insight-ocr");
  const retry = page.getByRole("button", { name: "Erneut lesen", exact: true });
  const read = async (text: string) =>
    expect(async () => {
      await page.reload();
      await expect(status).toContainText(text, { timeout: 1000 });
    }).toPass({ timeout: 120_000 });

  // Sauberer Lauf ohne Fund (ohne Markierung „erkennt“ der Schein-tesseract nichts).
  await upload(page, "leer.pdf", Buffer.concat([makePdf([[]]), Buffer.from(`\n% ${uid()}\n`)]));
  await read("Texterkennung: kein Text erkannt.");
  await expect(retry).toHaveCount(0);

  await createProject(page, `E2E Unlesbar ${uid()}`);
  // Der Schein-tesseract scheitert für diese Kennung nur beim ersten Mal — derselbe Weg wie beim Zeitlimit.
  await upload(page, "unlesbar.pdf", Buffer.concat([makePdf([[]]), Buffer.from(`\n% OCR-TEST OCR-ERST-UNLESBAR ${uid()}\n`)]));
  await read("kein Text erkannt. Seite 1 ließ sich nicht lesen");
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(status).toContainText("Text per Texterkennung gelesen (1 Seite", { timeout: 120_000 });
  await expect(retry).toHaveCount(0);
});

test("Administration: Texterkennung aus- und wieder einschalten @pflicht", async ({ page }) => {
  acceptDialogs(page);
  await loginAsAdmin(page);
  await page.goto("/verwaltung");
  const box = page.getByTestId("ocr-settings");
  const status = box.getByTestId("ocr-settings-status");
  await expect(status).toContainText("Eingeschaltet.");
  // Schein-Programme des E2E-Laufs: beide „vorhanden“.
  await expect(status).toContainText("Tesseract und pdftoppm sind verfügbar.");
  try {
    await setSwitch(box, false);
    await expect(status).toContainText("Ausgeschaltet");
  } finally {
    await setSwitch(box, true);
    await expect(status).toContainText("Eingeschaltet.");
  }
});
