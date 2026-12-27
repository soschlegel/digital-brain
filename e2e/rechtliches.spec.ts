import { expect, test } from "@playwright/test";

import { loginAsAdmin } from "./support/helpers";

test("Datenschutz und Nutzungsbedingungen sind ohne Anmeldung erreichbar und von der Anmeldeseite verlinkt", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Datenschutz" }).click();
  await expect(page).toHaveURL(/\/datenschutz$/);
  await expect(page.getByRole("heading", { level: 1, name: "Datenschutzerklärung" })).toBeVisible();
  await expect(page.getByTestId("legal-page")).toContainText("Welche Daten verarbeitet werden");

  await page.getByRole("link", { name: "Nutzungsbedingungen" }).click();
  await expect(page).toHaveURL(/\/nutzungsbedingungen$/);
  await expect(page.getByRole("heading", { level: 1, name: "Nutzungsbedingungen" })).toBeVisible();

  // Kein horizontaler Überlauf am Handy
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/datenschutz");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("Betreiberangaben aus der Verwaltung erscheinen auf den öffentlichen Seiten @pflicht", async ({ page, browser }) => {
  await loginAsAdmin(page);
  await page.goto("/verwaltung");
  const box = page.getByTestId("operator-settings");
  await box.getByLabel("Name").fill("Anna Beispiel");
  await box.getByLabel("Kontaktadresse").fill("anna@example.org");
  try {
    await box.getByRole("button", { name: "Speichern" }).click();
    await expect(box).toContainText("Angaben gespeichert.");

    // Ohne Sitzung lesen
    const anon = await browser.newContext();
    const p = await anon.newPage();
    await p.goto("/datenschutz");
    await expect(p.getByTestId("legal-page")).toContainText("Anna Beispiel");
    await expect(p.getByTestId("legal-page")).toContainText("anna@example.org");
    await anon.close();
  } finally {
    // Aufräumen, auch nach einem Fehlschlag: Angaben wieder entfernen (instanzweite Einstellung).
    // Seite neu laden: Die Meldung vom ersten Speichern stünde sonst noch da, und der Test endete vor dem Zurückstellen.
    await page.goto("/verwaltung");
    await box.getByLabel("Name").fill("");
    await box.getByLabel("Kontaktadresse").fill("");
    await box.getByRole("button", { name: "Speichern" }).click();
    await expect(box).toContainText("Angaben gespeichert.");
  }
});
