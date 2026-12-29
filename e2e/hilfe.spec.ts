/**
 * Anwender-Hilfe und „Was ist neu?“ (docs/komponenten/hilfe.md): Hilfe
 * erreichbar (Desktop und Handy über „Mehr“), Kontextlinks führen zum
 * richtigen Abschnitt, das Admin-Thema nur für Admins, Neuigkeiten aus dem
 * CHANGELOG, der einmalige Hinweis und die Betreiberhinweise nur für Admins,
 * die laufende Version (nur angemeldet).
 *
 * Der Dev-Login merkt das neueste Release schon als gesehen; die Tests zum
 * Hinweis löschen dieses Cookie, um einen Nutzer „nach dem Update“ zu spielen.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { devices, expect, test, type Page } from "@playwright/test";

import { createProject, inviteUser, loggedInPage, loginAsAdmin, openAccountMenu, sections, uid } from "./support/helpers";

/** Titel des neuesten Release aus der echten CHANGELOG.md. */
function latestTitle(): string {
  const text = readFileSync(path.join(process.cwd(), "CHANGELOG.md"), "utf8");
  const m = /^## \d{4}-\d{2}-\d{2}\.\d+ — (.+?)(?: \(\[#\d+\]\([^)]*\)\))?\s*$/m.exec(text);
  if (!m) throw new Error("kein Release im CHANGELOG");
  return m[1];
}

/** Kennung des neuesten Release — die Version, die die App anzeigt. */
function latestVersion(): string {
  const m = /^## (\d{4}-\d{2}-\d{2}\.\d+) — /m.exec(readFileSync(path.join(process.cwd(), "CHANGELOG.md"), "utf8"));
  if (!m) throw new Error("kein Release im CHANGELOG");
  return m[1];
}

async function forgetSeenRelease(page: Page) {
  await page.context().clearCookies({ name: /^db_neu_/ });
}

test("Hilfe ist über die Navigation erreichbar und zeigt Themen mit Ankern", async ({ page }) => {
  await loginAsAdmin(page);
  // Steht im Konto-Menü oben rechts (nicht mehr in der Hauptnavigation).
  await expect(page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Hilfe", exact: true })).toHaveCount(0);
  await openAccountMenu(page);
  await page.getByTestId("account-menu").getByRole("link", { name: "Hilfe", exact: true }).click();
  await expect(page.getByTestId("account-menu")).not.toHaveAttribute("open", "");
  await expect(page).toHaveURL(/\/hilfe$/);
  await expect(page.getByRole("heading", { name: "Hilfe", level: 1 })).toBeVisible();
  await expect(page.getByTestId("help-topics").getByRole("link", { name: /Notizen schreiben/ })).toBeVisible();

  await page.getByTestId("help-topics").getByRole("link", { name: /Notizen schreiben/ }).click();
  await expect(page).toHaveURL(/\/hilfe\/notizen$/);
  await expect(page.getByRole("heading", { name: "Notizen schreiben", level: 1 })).toBeVisible();
  // Inhaltsverzeichnis der Seite springt zum Abschnitt (stabiler Anker).
  await page.getByTestId("help-toc").getByRole("link", { name: "Versionen" }).click();
  await expect(page).toHaveURL(/\/hilfe\/notizen#versionen$/);
  await expect(page.locator("#versionen")).toBeInViewport();
  // Querverweis auf ein anderes Thema.
  await page.getByRole("link", { name: "Dateien", exact: true }).first().click();
  await expect(page).toHaveURL(/\/hilfe\/dateien$/);
  // Unbekannte Themen: 404.
  const res = await page.goto("/hilfe/gibt-es-nicht");
  expect(res?.status()).toBe(404);
});

test("Kontextlinks führen zum passenden Abschnitt", async ({ page }) => {
  await loginAsAdmin(page);

  await page.goto("/suche");
  await page.getByTestId("help-link").click();
  await expect(page).toHaveURL(/\/hilfe\/suchen#filter$/);
  await expect(page.getByRole("heading", { name: "Filter", level: 2 })).toBeInViewport();

  await page.goto("/");
  // Die Übersicht hat zwei: oben ausgeschrieben zur Seite, als „?“ im Bereich „Heute“ zu den Erinnerungen.
  await page.getByTestId("help-link").first().click();
  await expect(page).toHaveURL(/\/hilfe\/erste-schritte#die-uebersicht$/);
  await expect(page.locator("#die-uebersicht")).toBeInViewport();

  await page.goto("/einstellungen/sicherheit");
  await page.getByTestId("help-link").click();
  await expect(page).toHaveURL(/\/hilfe\/zwei-faktor-anmeldung$/);

  // Im Notiz-Editor führt das „?“ zum Abschnitt über den Editor.
  await createProject(page, `E2E Hilfe ${uid()}`);
  await sections(page).getByRole("link", { name: "Notizen", exact: true }).click();
  await page.getByRole("link", { name: "+ Notiz" }).click();
  // Erst die Editor-Seite abwarten — sonst trifft der Klick noch das „?“ der Notizliste.
  await expect(page).toHaveURL(/\/notizen\/neu$/);
  await expect(page.getByLabel("Titel")).toBeVisible();
  await page.getByTestId("help-link").click();
  await expect(page).toHaveURL(/\/hilfe\/notizen#der-editor$/);
  await expect(page.locator("#der-editor")).toBeInViewport();
});

test("Das Admin-Thema sieht nur, wer Admin ist", async ({ page, browser }) => {
  await loginAsAdmin(page);
  await page.goto("/hilfe");
  await expect(page.getByTestId("help-topics").getByRole("link", { name: /Für Admins/ })).toBeVisible();
  await page.goto("/hilfe/fuer-admins");
  await expect(page.getByRole("heading", { name: "Für Admins", level: 1 })).toBeVisible();

  const member = `hilfe-${uid()}@example.test`;
  await inviteUser(page, member);
  const u = await loggedInPage(browser, member);
  await u.goto("/hilfe");
  await expect(u.getByTestId("help-topics").getByRole("link", { name: /Notizen schreiben/ })).toBeVisible();
  await expect(u.getByTestId("help-topics").getByRole("link", { name: /Für Admins/ })).toHaveCount(0);
  const res = await u.goto("/hilfe/fuer-admins");
  expect(res?.status()).toBe(404);
  // Die Seite zu den Hinweisen für den Betrieb gibt es für sie ebenfalls nicht in der Navigation.
  await expect(u.getByRole("link", { name: "Verwaltung" })).toHaveCount(0);
  await u.context().close();
});

test("Neuigkeiten zeigen den neuesten Eintrag; Betreiberhinweise nur für Admins", async ({ page, browser }) => {
  const title = latestTitle();
  await loginAsAdmin(page);
  await page.goto("/neuigkeiten");
  await expect(page.getByRole("heading", { name: "Neuigkeiten", level: 1 })).toBeVisible();
  const first = page.getByTestId("release").first();
  await expect(first.getByRole("heading", { level: 2 })).toHaveText(title);
  // Admins sehen die Abschnitte „Für den Betrieb“ (nicht jeder Eintrag hat
  // einen — deshalb nicht am neuesten festmachen).
  await expect(page.getByTestId("release-ops").first()).toContainText("Für den Betrieb");
  const adminOps = await page.getByTestId("release-ops").count();
  expect(adminOps).toBeGreaterThan(1);

  const member = `neu-${uid()}@example.test`;
  await inviteUser(page, member);
  const u = await loggedInPage(browser, member);
  await u.goto("/neuigkeiten");
  await expect(u.getByTestId("release").first().getByRole("heading", { level: 2 })).toHaveText(title);
  await expect(u.getByTestId("release-ops")).toHaveCount(0);
  await expect(u.getByText("Für den Betrieb")).toHaveCount(0);
  await u.context().close();
});

test("Laufende Version: Konto-Menü und Neuigkeiten für alle, Administration nur Admins, ohne Anmeldung nirgends", async ({ page, browser }) => {
  const version = latestVersion();
  await loginAsAdmin(page);
  await page.goto("/verwaltung");
  await expect(page.getByTestId("build-version")).toHaveText(version);
  // Ohne die Angaben aus dem Image-Bau: Rückfall statt Fehler.
  await expect(page.getByTestId("build-local")).toContainText("lokaler Stand");

  const member = `version-${uid()}@example.test`;
  await inviteUser(page, member);
  const u = await loggedInPage(browser, member);
  await u.goto("/neuigkeiten");
  await expect(u.getByTestId("news-version")).toHaveText(`Du nutzt Version ${version}.`);
  await openAccountMenu(u);
  await expect(u.getByTestId("app-version")).toHaveText(`Version ${version}`);
  await u.context().close();

  const anon = await browser.newContext();
  const visitor = await anon.newPage();
  for (const url of ["/login", "/datenschutz", `/s/${"x".repeat(43)}`, "/api/health"]) {
    await visitor.goto(url);
    expect(await visitor.content(), url).not.toContain(version);
  }
  await anon.close();
});

test("Der Hinweis „Was ist neu?“ erscheint einmal und bleibt nach dem Wegklicken weg", async ({ page, browser }) => {
  const title = latestTitle();
  const member = `hinweis-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, member);

  const u = await loggedInPage(browser, member);
  // Dev-Login: schon gesehen, kein Hinweis.
  await u.goto("/");
  await expect(u.getByTestId("whats-new")).toHaveCount(0);

  // Nach einem Update: Cookie weg, Hinweis da — ohne Betreiberhinweise.
  await forgetSeenRelease(u);
  await u.goto("/");
  const notice = u.getByTestId("whats-new");
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(title);
  await expect(notice).not.toContainText("Für den Betrieb");

  await notice.getByRole("button", { name: "Gelesen" }).click();
  await expect(notice).toHaveCount(0);
  // Bleibt weg: neu laden, andere Seite.
  await u.reload();
  await expect(u.getByTestId("whats-new")).toHaveCount(0);
  await u.goto("/projekte");
  await expect(u.getByTestId("whats-new")).toHaveCount(0);

  // Ein Besuch der Seite „Neuigkeiten“ zählt ebenfalls als gesehen.
  await forgetSeenRelease(u);
  await u.goto("/projekte");
  await expect(u.getByTestId("whats-new")).toBeVisible();
  await u.getByTestId("whats-new").getByRole("link", { name: /Alle Neuigkeiten/ }).click();
  await expect(u).toHaveURL(/\/neuigkeiten$/);
  await expect(u.getByTestId("whats-new")).toHaveCount(0);
  await u.goto("/");
  await expect(u.getByTestId("whats-new")).toHaveCount(0);
  await u.context().close();
});

test.describe("am Handy", () => {
  const pixel = devices["Pixel 7"];
  test.use({
    viewport: { width: 360, height: 740 },
    userAgent: pixel.userAgent,
    deviceScaleFactor: pixel.deviceScaleFactor,
    isMobile: true,
    hasTouch: true,
  });

  test("Hilfe steht unter „Mehr“ und lässt sich lesen", async ({ page }) => {
    await loginAsAdmin(page);
    const bar = page.getByTestId("bottom-nav");
    // Nicht in der Leiste selbst, sondern im Menü „Mehr“.
    await expect(bar.getByRole("link", { name: "Hilfe", exact: true })).toBeHidden();
    await bar.getByText("Mehr", { exact: true }).click();
    await expect(page.getByTestId("app-version-mobile")).toHaveText(`Version ${latestVersion()}`);
    await page.getByTestId("bottom-nav-more").getByRole("link", { name: "Hilfe", exact: true }).click();
    await expect(page).toHaveURL(/\/hilfe$/);
    await expect(page.getByTestId("help-topics")).toBeVisible();

    await page.getByTestId("help-topics").getByRole("link", { name: /Am Handy/ }).click();
    await expect(page).toHaveURL(/\/hilfe\/am-handy$/);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(m.sw, "kein waagerechtes Scrollen").toBeLessThanOrEqual(m.cw);
  });
});
