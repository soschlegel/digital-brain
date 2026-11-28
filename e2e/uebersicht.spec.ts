/**
 * Übersicht (Startseite): Ziel nach der Anmeldung, „Zuletzt geändert“ nur
 * mit Leserecht, Schnellnotiz, Suchfeld in der Kopfzeile, leerer Zustand.
 */
import { expect, test } from "@playwright/test";

import { createProject, HOME_URL, inviteUser, loggedInPage, loginAsAdmin, uid } from "./support/helpers";

test("Schnellnotiz legt Notiz an, zuletzt geändert zeigt sie — fremder Nutzer sieht sie nicht", async ({ page, browser }) => {
  const project = `E2E Übersicht ${uid()}`;
  const title = `Schnell ${uid()}`;
  const email = `ohne-recht-${uid()}@example.test`;

  await loginAsAdmin(page);
  await inviteUser(page, email);
  await createProject(page, project);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Übersicht", exact: true })).toBeVisible();
  const form = page.getByTestId("quick-note");
  await form.getByLabel("Text").fill(`Gedanke aus der Übersicht ${title}`);
  await form.getByLabel("Titel").fill(title);
  await form.getByLabel("Ablegen in").selectOption({ label: project });
  await form.getByRole("button", { name: "Notiz anlegen" }).click();
  await expect(page.getByTestId("quick-note-done")).toContainText(`Notiz „${title}“ angelegt.`);
  // Formular geleert, Ziel bleibt
  await expect(form.getByLabel("Text")).toHaveValue("");
  await expect(form.getByLabel("Ablegen in").locator("option:checked")).toHaveText(project);

  const item = page.getByTestId("recent-item").filter({ hasText: title });
  await expect(item).toContainText("Notiz");
  await expect(item).toContainText(project);
  await expect(item).toContainText("angelegt");
  await item.getByRole("link", { name: title }).click();
  await expect(page.getByTestId("note-title")).toHaveText(title);

  // Ziel wird gemerkt (auch nach Neuladen)
  await page.goto("/");
  await expect(page.getByTestId("quick-note").getByLabel("Ablegen in").locator("option:checked")).toHaveText(project);

  // Zweiter Nutzer ohne Recht: leerer Zustand, nichts Fremdes
  const other = await loggedInPage(browser, email);
  await expect(other.getByTestId("overview-empty")).toBeVisible();
  await expect(other.getByText(title)).toHaveCount(0);
  await expect(other.getByText(project)).toHaveCount(0);
  // Erstes Projekt direkt aus dem leeren Zustand anlegen
  const own = `E2E Erstes ${uid()}`;
  await other.locator("#first-project-name").fill(own);
  await other.getByRole("button", { name: "Erstes Projekt anlegen" }).click();
  await expect(other.getByTestId("project-title")).toHaveText(own);
  await other.goto("/");
  await expect(other.getByTestId("overview-projects")).toContainText(own);
  await expect(other.getByTestId("recent-empty")).toBeVisible();
  await expect(other.getByText(title)).toHaveCount(0);
  await other.context().close();
});

test("Suchfeld in der Kopfzeile: „/“ und Strg+K fokussieren, Enter sucht", async ({ page }) => {
  await loginAsAdmin(page);
  await expect(page).toHaveURL(HOME_URL);
  const box = page.getByTestId("header-search").getByRole("searchbox");
  await page.locator("body").click();
  await page.keyboard.press("/");
  await expect(box).toBeFocused();
  await page.getByRole("heading", { name: "Übersicht", exact: true }).click();
  await page.keyboard.press("Control+k");
  await expect(box).toBeFocused();
  await box.fill("Datensicherung");
  await box.press("Enter");
  await expect(page).toHaveURL(/\/suche\?q=Datensicherung$/);
  await expect(page.getByRole("searchbox", { name: "Suchanfrage" })).toHaveValue("Datensicherung");

  // „/“ in einem Eingabefeld bleibt ein Zeichen
  await page.goto("/projekte");
  await page.locator("#new-project-name").fill("a/b");
  await expect(page.locator("#new-project-name")).toHaveValue("a/b");
  await expect(page.getByTestId("header-search").getByRole("searchbox")).not.toBeFocused();

  // Mobil: Feld bleibt sichtbar und bedienbar
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await expect(page.getByTestId("header-search").getByRole("searchbox")).toBeVisible();
});
