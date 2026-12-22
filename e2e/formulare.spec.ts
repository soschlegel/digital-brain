/**
 * Formulare mit Server Action (components/action-form.tsx): Nach einer
 * Fehlermeldung bleiben die Eingaben stehen, nach Erfolg wird geleert bzw.
 * weitergeleitet. Ohne JavaScript bleiben sie absendbar (gewöhnliches POST).
 */
import { expect, test } from "@playwright/test";

import { createProject, formAlert, loginAsAdmin, uid, expand } from "./support/helpers";

test("abgelehnte Eingaben bleiben stehen, nach Erfolg geht es weiter", async ({ page }) => {
  await loginAsAdmin(page);
  const taken = `Formular ${uid()}`;
  await createProject(page, taken);
  const takenSlug = page.url().split("/projekte/")[1];

  await page.goto("/projekte");
  // Eingeklappt, „+ Projekt“ öffnet das Formular; nach dem Fehler bleibt es offen.
  await expect(page.locator("#new-project-name")).toBeHidden();
  await expand(page, "new-project");
  const name = page.locator("#new-project-name");
  const slug = page.locator("#new-project-slug");
  const description = page.locator("#new-project-description");
  await name.fill("Zweites Projekt");
  // Der Kurzname steht beim Anlegen unter „Erweitert“.
  await expand(page, "new-project-advanced");
  await slug.fill(takenSlug);
  await description.fill("Diese Beschreibung darf nicht verloren gehen.");
  await page.getByRole("button", { name: "Projekt anlegen" }).click();
  await expect(formAlert(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Projekt anlegen" })).toBeEnabled();
  await expect(page.getByTestId("new-project")).toHaveAttribute("open", "");
  await expect(name).toHaveValue("Zweites Projekt");
  await expect(slug).toHaveValue(takenSlug);
  await expect(description).toHaveValue("Diese Beschreibung darf nicht verloren gehen.");

  // Nur den Kurznamen berichtigen — der Rest steht noch da
  const fresh = `zweites-${uid()}`;
  await slug.fill(fresh);
  await page.getByRole("button", { name: "Projekt anlegen" }).click();
  await expect(page).toHaveURL(new RegExp(`/projekte/${fresh}$`));
  await expect(page.getByTestId("project-title")).toHaveText("Zweites Projekt");
});

test("ohne JavaScript absendbar: Fehler und Erfolg", async ({ browser, page }) => {
  await loginAsAdmin(page);
  const taken = `Ohne JS ${uid()}`;
  await createProject(page, taken);
  const takenSlug = page.url().split("/projekte/")[1];

  const ctx = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
  const plain = await ctx.newPage();
  try {
    await plain.goto("/projekte");
    await expand(plain, "new-project");
    await plain.locator("#new-project-name").fill("Doppelt");
    await expand(plain, "new-project-advanced");
    await plain.locator("#new-project-slug").fill(takenSlug);
    await plain.getByRole("button", { name: "Projekt anlegen" }).click();
    // Ohne JavaScript lädt die Seite neu und das Formular ist wieder
    // eingeklappt — aufgeklappt steht die Fehlermeldung darin.
    await expand(plain, "new-project");
    await expect(formAlert(plain)).toBeVisible();

    const name = `Ohne Skript ${uid()}`;
    await expand(plain, "new-project");
    await plain.locator("#new-project-name").fill(name);
    await plain.getByRole("button", { name: "Projekt anlegen" }).click();
    await expect(plain.getByTestId("project-title")).toHaveText(name);
  } finally {
    await ctx.close();
  }
});
