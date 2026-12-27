import { expect, test } from "@playwright/test";

import { fillNote } from "./support/editor";
import { createProject, loginAsAdmin, sections, uid } from "./support/helpers";

/** Gemeinsame Bausteine (docs/komponenten/oberflaeche.md): Filterzeile, Kästchen, Kachel, Etikett und Hinweis je Breite. */
test("Suchfilter auf einer Grundlinie, Kästchen in der Akzentfarbe", async ({ page }) => {
  await loginAsAdmin(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/suche?q=test");
  const middle = async (l: ReturnType<typeof page.locator>) => {
    const b = (await l.boundingBox())!;
    return b.y + b.height / 2;
  };
  const place = await middle(page.getByTestId("search-place-button"));
  const archive = page.getByTestId("search-include-archive");
  expect(Math.abs((await middle(archive)) - place)).toBeLessThan(3);
  expect(Math.abs((await middle(page.locator('input[name="typ"]').first())) - place)).toBeLessThan(3);
  expect(await archive.evaluate((el) => getComputedStyle(el).accentColor)).not.toBe("auto");
});

test("Versionen: Hinweis passt zur Breite; Projektkachel mit Buchstabe", async ({ page }) => {
  await loginAsAdmin(page);
  await createProject(page, `Quitte ${uid()}`);
  await expect(page.locator("h1").locator("..").getByTestId("project-color")).toHaveAttribute("data-letter", "Q");
  await sections(page).getByRole("link", { name: "Notizen", exact: true }).click();
  await page.getByRole("link", { name: "+ Notiz" }).click();
  await page.getByLabel("Titel").fill("Stände");
  await fillNote(page, "Inhalt");
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(page.getByTestId("note-title")).toHaveText("Stände");
  await page.goto(`${page.url()}/versionen`);
  await expect(page.getByTestId("version-list")).toContainText("aktuell");
  const hint = page.getByTestId("version-hint");
  await expect(hint.getByText("links", { exact: true })).toBeVisible();
  await expect(hint.getByText("oben", { exact: true })).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(hint.getByText("oben", { exact: true })).toBeVisible();
  await expect(hint.getByText("links", { exact: true })).toBeHidden();
});
