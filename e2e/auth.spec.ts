import { expect, test } from "@playwright/test";

import { acceptDialogs, ADMIN_EMAIL, devLogin, formAlert, inviteUser, loginAsAdmin, uid } from "./support/helpers";

test("ohne Anmeldung geht es zur Anmeldeseite", async ({ page }) => {
  await page.goto("/projekte");
  await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fprojekte/);
});

test("eingeladener Admin kann sich an- und abmelden", async ({ page }) => {
  await loginAsAdmin(page);
  await expect(page.getByTestId("current-user")).toHaveText(ADMIN_EMAIL);
  await expect(page.getByRole("link", { name: "Verwaltung" })).toBeVisible();
  await page.getByRole("button", { name: "Abmelden" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/projekte");
  await expect(page).toHaveURL(/\/login/);
});

test("nicht eingeladene E-Mail wird abgelehnt", async ({ page }) => {
  await devLogin(page, `fremd-${uid()}@example.test`);
  await expect(page).toHaveURL(/\/login\?error=AccessDenied/);
  await expect(formAlert(page)).toContainText("nicht eingeladen");
  await page.goto("/projekte");
  await expect(page).toHaveURL(/\/login/);
});

test("Admin lädt ein, Eingeladener kommt hinein, Gesperrter nicht mehr", async ({ page, browser }) => {
  acceptDialogs(page);
  const email = `neu-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, email);
  await expect(page.getByTestId(`user-${email}`)).toContainText("Eingeladen");

  const ctx = await browser.newContext();
  const userPage = await ctx.newPage();
  await devLogin(userPage, email);
  await expect(userPage).toHaveURL(/\/projekte$/);
  // Normale Nutzer sehen keine Verwaltung.
  await expect(userPage.getByRole("link", { name: "Verwaltung" })).toHaveCount(0);
  await userPage.goto("/verwaltung");
  await expect(userPage).toHaveURL(/\/projekte$/);

  // Sperren beendet die Sitzung sofort.
  await page.reload();
  await page.getByTestId(`user-${email}`).getByRole("button", { name: "Sperren" }).click();
  await expect(page.getByTestId(`user-${email}`)).toContainText("Gesperrt");
  await userPage.goto("/projekte");
  await expect(userPage).toHaveURL(/\/login/);
  await devLogin(userPage, email);
  await expect(userPage).toHaveURL(/error=AccessDenied/);
  await ctx.close();
});
