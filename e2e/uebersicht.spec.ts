/**
 * Übersicht (Startseite): Ziel nach der Anmeldung, „Zuletzt geändert“ nur
 * mit Leserecht, Schnellnotiz, Kacheln, Suche aus der Seitenleiste, leerer
 * Zustand.
 */
import { expect, test } from "@playwright/test";

import { createProject, HOME_URL, inviteUser, loggedInPage, loginAsAdmin, pickPlace, uid, untilLive, expand } from "./support/helpers";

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
  // Ohne festen Eingang (Schnelleingang) wie bisher: Titel und Ortswahl, kein „Landet in“.
  // (Diktieren gibt es auch ohne Eingang, wo der Browser es kann — e2e/diktieren.spec.ts.)
  await expect(form.getByTestId("quick-note-inbox")).toHaveCount(0);
  await form.getByLabel("Text").fill(`Gedanke aus der Übersicht ${title}`);
  await form.getByLabel("Titel").fill(title);
  await pickPlace(form, "Ablegen in", project);
  await form.getByRole("button", { name: "Notiz anlegen" }).click();
  await expect(page.getByTestId("quick-note-done")).toContainText(`Notiz „${title}“ angelegt.`);
  // Formular geleert, Ziel bleibt
  await expect(form.getByLabel("Text")).toHaveValue("");
  await expect(form.getByTestId("quick-note-target-button")).toContainText(project);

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
  await expect(page.getByTestId("quick-note-target-button")).toContainText(project);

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
  // Das neue Projekt steht in der Seitenleiste; die Projektliste zeigt die eigene Rolle.
  await expect(other.getByTestId("sidebar").getByTestId("sidebar-projects")).toContainText(own);
  await expect(other.getByTestId("recent-empty")).toBeVisible();
  await other.goto("/projekte");
  await expect(other.getByTestId("project-list").getByTestId("project-card-role")).toHaveText("Rolle: Verwalten");
  await expect(other.getByText(title)).toHaveCount(0);
  await other.context().close();
});

test("Suchen aus der Seitenleiste: Knopf, „/“ und Strg+K öffnen den Schnellwechsler, „Suche“ führt zur Suche", async ({ page }) => {
  await loginAsAdmin(page);
  await expect(page).toHaveURL(HOME_URL);
  const switcher = page.getByTestId("quick-switcher");
  await page.getByTestId("sidebar-search").click();
  await expect(switcher).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(switcher).toBeHidden();

  await page.getByRole("navigation", { name: "Hauptnavigation", exact: true }).getByRole("link", { name: "Suche" }).click();
  await expect(page).toHaveURL(/\/suche$/);
  const box = page.getByRole("searchbox", { name: "Suchanfrage" });
  await expect(box).toBeFocused();
  await box.fill("Datensicherung");
  await box.press("Enter");
  await expect(page).toHaveURL(/\/suche\?q=Datensicherung/);
  await expect(box).toHaveValue("Datensicherung");

  await untilLive(page, () => page.goto("/"));
  await page.getByRole("heading", { name: "Übersicht", exact: true }).click();
  await page.keyboard.press("/");
  await expect(switcher).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await expect(switcher).toBeVisible();
  await page.keyboard.press("Escape");

  // „/“ in einem Eingabefeld bleibt ein Zeichen
  await page.goto("/projekte");
  await expand(page, "new-project");
  await page.locator("#new-project-name").fill("a/b");
  await expect(page.locator("#new-project-name")).toHaveValue("a/b");
  await expect(page).toHaveURL(/\/projekte$/);

  // Mobil: keine Seitenleiste, oben der Knopf zur Suche
  await page.setViewportSize({ width: 390, height: 800 });
  // Ohne JavaScript führte die Lupe zur Suchseite.
  await untilLive(page, () => page.goto("/"));
  await expect(page.getByTestId("sidebar")).toBeHidden();
  await page.getByTestId("mobile-search").click();
  await expect(switcher).toBeVisible();
});

test("Kacheln und Konto-Menü in der Seitenleiste per Tastatur", async ({ page }) => {
  await loginAsAdmin(page);
  await expect(page.getByTestId("tile-today")).toHaveAttribute("href", "#heute");
  await expect(page.getByTestId("overview-drops")).toHaveAttribute("href", "/transfer");
  const summary = page.getByTestId("account-menu").locator("summary");
  // Das Menü (<details>) klappt schon ohne JavaScript auf, Escape schließt es aber erst danach: Zu früh
  // bedient blieb es offen, und das Enter weiter unten schloss es, statt es zu öffnen (Issue #142).
  // Darauf wartet loginAsAdmin (untilLive).
  // Das Menü öffnet nach oben und bleibt im Fenster.
  await summary.click();
  await expect(summary).toHaveAttribute("aria-expanded", "true");
  const panel = (await page.getByTestId("account-menu").locator("summary + div").boundingBox())!;
  expect(panel.y).toBeGreaterThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(summary).toHaveAttribute("aria-expanded", "false");
  // Tastatur: Fokus auf den Knopf, Enter öffnet, Escape schließt und lässt den Fokus dort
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
