/**
 * Übersicht (Startseite): Ziel nach der Anmeldung, „Zuletzt geändert“ nur
 * mit Leserecht, Schnellnotiz, Suchfeld in der Kopfzeile, leerer Zustand.
 */
import { expect, test } from "@playwright/test";

import { createProject, HOME_URL, inviteUser, loggedInPage, loginAsAdmin, uid, expand } from "./support/helpers";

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
  // Art als Symbol mit zugänglichem Namen, relative Zeit (genau im Tooltip),
  // eigene Änderung ohne Namen.
  await expect(item.getByRole("img", { name: "Notiz" })).toBeVisible();
  await expect(item).toContainText(project);
  await expect(item).toContainText(/angelegt (gerade eben|vor \d+ Min\.)/);
  await expect(item.getByTestId("recent-when")).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}T/);
  await expect(item.getByTestId("recent-when")).toHaveAttribute("title", /\d{4}/);
  await expect(item).not.toContainText(" von ");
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
  // Eigene Rolle als kompaktes Etikett auf der Projektkarte
  await expect(other.getByTestId("overview-projects").getByTestId("project-card-role")).toHaveText("Rolle: Verwalten");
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
  await expand(page, "new-project");
  await page.locator("#new-project-name").fill("a/b");
  await expect(page.locator("#new-project-name")).toHaveValue("a/b");
  await expect(page.getByTestId("header-search").getByRole("searchbox")).not.toBeFocused();

  // Breit kein zweites Suchfeld auf der Übersicht
  await page.goto("/");
  await expect(page.getByTestId("overview-search")).toBeHidden();

  // Mobil: kein Feld in der Kopfzeile (unten gibt es „Suche“), dafür auf der Übersicht
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await expect(page.getByTestId("header-search")).toBeHidden();
  await expect(page.getByTestId("overview-search").getByRole("searchbox")).toBeVisible();
});

test("Kopfzeile bleibt einzeilig bis zur Handy-Breite; Konto-Menü mit Tastatur", async ({ page }) => {
  await loginAsAdmin(page);
  for (const width of [1280, 1024, 768, 640]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const nav = (await page.getByRole("navigation", { name: "Hauptnavigation", exact: true }).boundingBox())!;
    const search = (await page.getByTestId("header-search").boundingBox())!;
    const account = (await page.getByTestId("account-menu").locator("summary").boundingBox())!;
    // Alle in derselben Zeile (Mitten höchstens wenige Pixel auseinander) und innerhalb des Fensters
    for (const box of [search, account]) expect(Math.abs(box.y + box.height / 2 - (nav.y + nav.height / 2)), `Breite ${width}`).toBeLessThan(6);
    expect(account.x + account.width, `Breite ${width}`).toBeLessThanOrEqual(width);
    const header = (await page.locator("header").boundingBox())!;
    expect(header.height, `Breite ${width}`).toBeLessThan(70);
  }
  // Tastatur: Fokus auf den Knopf, Enter öffnet, Escape schließt und lässt den Fokus dort
  const summary = page.getByTestId("account-menu").locator("summary");
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("account-menu")).toHaveAttribute("open", "");
  await expect(summary).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("account-menu").getByRole("button", { name: "Abmelden" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(summary).toHaveAttribute("aria-expanded", "false");
  await expect(summary).toBeFocused();
  // Klick daneben schließt ebenfalls
  await summary.click();
  await page.getByRole("heading", { name: "Übersicht", exact: true }).click();
  await expect(page.getByTestId("account-menu")).not.toHaveAttribute("open", "");
});
