import { devices, expect, test } from "@playwright/test";

import { fillNote } from "./support/editor";
import { createProject, loginAsAdmin, sections, uid } from "./support/helpers";

const pixel = devices["Pixel 7"];
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: pixel.deviceScaleFactor, isMobile: true, hasTouch: true, userAgent: pixel.userAgent });

/**
 * Notizliste am Handy: Der Titel steht in voller Länge (umbrechend) in der
 * ersten Zeile, Indexstatus und Stand rechtsbündig darunter — nicht mehr
 * abgeschnitten neben dem Status.
 */
test("Notizliste schmal: Titel ungekürzt, Angaben in zweiter Zeile", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E Liste ${uid()}`);
  await sections(page).getByRole("link", { name: "Notizen", exact: true }).click();

  const title = "Geschenk- und Wunschliste für Geburtstag und Weihnachten";
  await page.getByRole("link", { name: "Neue Notiz" }).click();
  await page.getByLabel("Titel").fill(title);
  await fillNote(page, "Inhalt");
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);
  await page.getByRole("link", { name: "← Notizen" }).click();

  const row = page.getByTestId("note-list").locator("li").first();
  const link = row.getByRole("link");
  await expect(link).toHaveText(title);
  // Nicht abgeschnitten: Der sichtbare Kasten ist so breit wie sein Inhalt.
  expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  // Zweite Zeile: Der Status liegt unter dem Titel und endet am rechten Rand der Zeile.
  const linkBox = (await link.boundingBox())!;
  const statusBox = (await row.getByTestId("index-status").boundingBox())!;
  expect(statusBox.y).toBeGreaterThanOrEqual(linkBox.y + linkBox.height - 1);
  const meta = row.locator("div").last();
  const metaBox = (await meta.boundingBox())!;
  const rowBox = (await row.boundingBox())!;
  const lastChild = (await meta.locator(":scope > *").last().boundingBox())!;
  expect(Math.abs(lastChild.x + lastChild.width - (metaBox.x + metaBox.width))).toBeLessThan(2);
  expect(metaBox.x + metaBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
  // Kein seitlicher Überlauf der Seite.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({ path: "test-results/notizliste-mobil.png" });
});
