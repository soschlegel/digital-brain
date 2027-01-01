/**
 * KI-Auswertung Stufe 2 (docs/komponenten/llm.md, Funktion D und E) gegen
 * den Schein-Server scripts/llm-fake.mjs. Endpunkte sind instanzweit (und
 * ändern die Datenschutzerklärung) → @pflicht, läuft allein.
 *
 * Ablauf: Endpunkt mit Bildverständnis anlegen; Projekt zuweisen — die neuen
 * Schalter „Termine und Aufgaben vorschlagen“ und „Scans und Fotos lesen“
 * erscheinen; Notiz mit Frist → KI-Vorschlag mit Beleg in der Zeile „…
 * erkannt“, gleicher Tag wie die Regel nur einmal; Aufgabe übernehmen →
 * Checkbox-Zeile in derselben Notiz; Verbrauch je Funktion in der
 * Verwaltung, Kosten-/Datenhinweis nur bei fremdem Dienst; mobil ohne
 * Überlauf.
 */
import { expect, test, type Page } from "@playwright/test";

import { fillNote } from "./support/editor";
import { acceptDialogs, createProject, loginAsAdmin, openSettings, uid } from "./support/helpers";

const FAKE = process.env.LLM_FAKE_URL ?? "";
/** Nächstes Jahr: Im laufenden Jahr lässt die App die Jahreszahl weg, feste Jahre brechen also am 1. Januar. */
const YEAR = new Date().getFullYear() + 1;

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

test("KI Stufe 2: Termine und Aufgaben vorschlagen, übernehmen, Verbrauch je Funktion @pflicht", async ({ page }) => {
  test.setTimeout(240_000);
  expect(FAKE).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  acceptDialogs(page);
  await loginAsAdmin(page);
  const id = uid();
  const name = `E2E Stufe2 ${id}`;

  try {
    // 1. Endpunkt mit Bildverständnis
    await page.goto("/verwaltung/ki");
    const box = page.getByTestId("llm-new");
    await box.getByLabel("Name").fill(name);
    await box.getByLabel("Schnittstelle").selectOption("OPENAI_COMPATIBLE");
    await box.getByLabel("Adresse").fill(`${FAKE}/ok/v1`);
    await box.getByLabel("Modell", { exact: true }).fill("fake-model");
    await box.getByLabel(/Im eigenen Netz/).check();
    await box.getByLabel(/Versteht Bilder/).check();
    await box.getByRole("button", { name: "Endpunkt anlegen" }).click();
    await expect(box.getByRole("status")).toContainText("KI-Endpunkt angelegt");
    const card = page.locator(`[data-testid=llm-endpoint][data-name="${name}"]`);
    await expect(card.getByTestId("llm-vision")).toContainText("ja");
    // Lokal: kein Kostenhinweis
    await expect(card.getByTestId("llm-external-note")).toHaveCount(0);

    // 2. Projekt zuweisen: die neuen Schalter erscheinen und sind für eine neue Zuweisung vorbelegt
    await createProject(page, `E2E Vorschlag ${id}`);
    const projectUrl = page.url();
    await openSettings(page, "KI-Auswertung");
    const settings = page.getByTestId("llm-place-settings");
    await settings.getByTestId("llm-place-mode").selectOption({ label: `${name} — im eigenen Netz` });
    await expect(settings.getByTestId("llm-place-suggestions")).toBeChecked();
    await expect(settings.getByTestId("llm-place-read-images")).toBeVisible();
    await settings.getByRole("button", { name: "Speichern" }).click();
    await expect(settings.getByRole("status")).toContainText("Gespeichert");
    await expect(page.getByTestId("llm-place-effective")).toContainText("Termine und Aufgaben vorschlagen");

    // 3. Notiz mit Frist: KI ergänzt die Regeln
    await page.goto(`${projectUrl}/notizen/neu`);
    await page.getByLabel("Titel").fill("Schule");
    await fillNote(page, `Antrag bis Heiligabend ${YEAR} einreichen.\n\nElternabend am 15.02.${YEAR} in der Aula.`);
    await page.getByRole("button", { name: "Anlegen" }).click();
    await expect(page.getByTestId("note-title")).toHaveText("Schule");
    const noteUrl = page.url();
    await expect(async () => {
      await page.goto(noteUrl);
      await expect(page.getByTestId("ai-task")).toHaveCount(1, { timeout: 2000 });
    }).toPass({ timeout: 90_000 });

    const box2 = page.getByTestId("date-suggestions");
    await expect(page.getByTestId("date-suggestions-summary")).toContainText("1 Aufgabe");
    await page.getByTestId("date-suggestions-summary").click();
    // Regel-Termin (15.02.) einmal, ohne KI-Kennzeichen; KI-Termin (Heiligabend) mit Beleg
    const rows = box2.getByTestId("date-suggestion");
    await expect(rows.filter({ hasText: `15.2.${YEAR}` })).toHaveCount(1);
    await expect(rows.filter({ hasText: `15.2.${YEAR}` }).getByTestId("ai-badge")).toHaveCount(0);
    const aiRow = box2.locator("[data-testid=date-suggestion][data-ai='1']");
    await expect(aiRow).toHaveCount(1);
    await expect(aiRow.getByTestId("date-suggestion-when")).toContainText(`24.12.${YEAR}`);
    await expect(aiRow.getByTestId("ai-badge")).toHaveText("KI-Vorschlag");
    await expect(aiRow.getByTestId("ai-evidence")).toContainText(`Heiligabend ${YEAR}`);
    await expect(box2.getByTestId("ai-footnote")).toContainText(name);

    // Termin-Dialog wie bei Regel-Vorschlägen
    await aiRow.getByTestId("calendar-open").click();
    const dialog = aiRow.getByTestId("calendar-dialog");
    await expect(dialog.getByLabel("Datum")).toHaveValue(`${YEAR}-12-24`);
    await expect(dialog.getByLabel("Beschreibung")).toHaveValue(/Vorschlag eines KI-Endpunkts/);
    await dialog.getByRole("button", { name: "Schließen" }).click();

    // 4. Aufgabe übernehmen → Checkbox-Zeile in derselben Notiz
    const task = box2.getByTestId("ai-task");
    await expect(task.getByTestId("ai-task-text")).toHaveText("Antrag einreichen");
    await expect(task.getByTestId("ai-evidence")).toContainText(`Antrag bis Heiligabend ${YEAR} einreichen.`);
    await task.getByTestId("ai-task-take").click();
    await expect(page.getByTestId("ai-task")).toHaveCount(0, { timeout: 15_000 });
    await page.reload();
    // Die Frist steht markiert da: Nur ein Datum mit @ macht die Aufgabe fällig (#154).
    await expect(page.locator("main")).toContainText(`Antrag einreichen bis @24.12.${YEAR}`);

    // Mobil ohne Überlauf
    await page.setViewportSize({ width: 375, height: 800 });
    await page.getByTestId("date-suggestions-summary").click();
    await noOverflow(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    // 5. Verbrauch je Funktion in der Verwaltung
    await page.goto("/verwaltung/ki");
    const usageCard = page.locator(`[data-testid=llm-endpoint][data-name="${name}"]`);
    await expect(usageCard.getByTestId("llm-usage")).toContainText("7 Tage");
    await usageCard.getByText("30 Tage je Funktion").click();
    await expect(usageCard.getByTestId("llm-usage-suggest")).toContainText("Termine/Aufgaben");
  } finally {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/verwaltung/ki");
    const c = page.locator(`[data-testid=llm-endpoint][data-name="${name}"]`);
    if ((await c.count()) > 0) {
      await c.getByRole("button", { name: "Endpunkt löschen" }).click();
      await expect(c).toHaveCount(0);
    }
  }
});
