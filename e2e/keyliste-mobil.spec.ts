import { devices, expect, test } from "@playwright/test";

import { createProject, createTopic, loginAsAdmin, topicAccess, uid } from "./support/helpers";

const pixel = devices["Pixel 7"];
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true, userAgent: pixel.userAgent });

/**
 * Key-Liste am Handy: Die Angaben eines Keys nutzen die volle Breite, die
 * Knöpfe stehen darunter — nicht daneben, wo sie den Text in eine schmale
 * Spalte drückten.
 */
test("API-Key-Liste schmal: Angaben über die volle Breite, Knöpfe darunter", async ({ page }) => {
  await loginAsAdmin(page);
  const project = `E2E Keyliste ${uid()}`;
  await createProject(page, project);
  const topic = `Thema ${uid()}`;
  await createTopic(page, topic);
  await page.goto("/einstellungen/api-keys");

  const name = `Handy ${uid()}`;
  await page.getByLabel("Name", { exact: true }).fill(name);
  await (await topicAccess(page, project, topic)).selectOption("WRITE");
  // Die Auswahl selbst passt aufgeklappt in die Breite
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.getByRole("button", { name: "Key anlegen" }).click();

  const row = page.getByTestId(`api-key-${name}`);
  await expect(row).toBeVisible();
  const rowBox = (await row.boundingBox())!;
  const details = (await row.locator(":scope > div").first().boundingBox())!;
  const buttons = (await row.locator(":scope > div").last().boundingBox())!;
  // Angaben über (fast) die ganze Zeilenbreite …
  expect(details.width).toBeGreaterThan(rowBox.width * 0.9);
  // … und die Knöpfe darunter.
  expect(buttons.y).toBeGreaterThanOrEqual(details.y + details.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await row.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/keyliste-mobil.png" });
});
