/**
 * Nach Anmeldung und MFA-Abfrage zurück zur ursprünglich aufgerufenen Seite
 * — nur interne Ziele, sonst die Übersicht (kein Open Redirect).
 */
import { expect, test } from "@playwright/test";

import { acceptDialogs, createProject, HOME_URL, inviteUser, loginAsAdmin, uid } from "./support/helpers";
import { completeMfaSetup, freshCode, logout } from "./support/mfa";

test("ohne Sitzung aufgerufene Seite überlebt die Anmeldung", async ({ page, browser }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E Rückkehr ${uid()}`);
  const notesUrl = `${new URL(page.url()).pathname}/notizen?x=1`;

  const ctx = await browser.newContext();
  const fresh = await ctx.newPage();
  await fresh.goto(notesUrl);
  await expect(fresh).toHaveURL(/\/login\?callbackUrl=/);
  await fresh.getByLabel("Dev-Login (nur lokal)").fill(process.env.E2E_ADMIN_EMAIL ?? "e2e-admin@example.test");
  await fresh.getByRole("button", { name: "Anmelden" }).click();
  await expect(fresh).toHaveURL(new RegExp(`${notesUrl.replace(/[?]/g, "\\?")}$`));
  await expect(fresh.getByRole("heading", { name: "Notizen" })).toBeVisible();
  await ctx.close();
});

test("Rücksprung auch durch die MFA-Abfrage", async ({ browser, page }) => {
  acceptDialogs(page);
  const email = `zurueck-${uid()}@example.test`;
  await loginAsAdmin(page);
  await inviteUser(page, email);

  const ctx = await browser.newContext();
  const user = await ctx.newPage();
  await user.goto("/login");
  await user.getByLabel("Dev-Login (nur lokal)").fill(email);
  await user.getByRole("button", { name: "Anmelden" }).click();
  await expect(user).toHaveURL(HOME_URL);
  await user.goto("/einstellungen/sicherheit");
  const { secret } = await completeMfaSetup(user);
  await logout(user);

  // Tiefer Link ohne Sitzung → Anmeldung → MFA (Ziel reist mit) → Ziel
  await user.goto("/einstellungen/api-keys");
  await expect(user).toHaveURL(/\/login\?callbackUrl=%2Feinstellungen%2Fapi-keys$/);
  await user.getByLabel("Dev-Login (nur lokal)").fill(email);
  await user.getByRole("button", { name: "Anmelden" }).click();
  await expect(user).toHaveURL(/\/mfa\?ziel=%2Feinstellungen%2Fapi-keys$/);
  await user.locator("#mfa-code").fill("000000");
  await user.getByRole("button", { name: "Bestätigen" }).click();
  await expect(user.locator("[role=alert]:not(#__next-route-announcer__)")).toContainText("ungültig");
  await user.locator("#mfa-code").fill(await freshCode(secret));
  await user.getByRole("button", { name: "Bestätigen" }).click();
  await expect(user).toHaveURL(/\/einstellungen\/api-keys$/);

  // Manipuliertes Ziel auf der MFA-Seite → Übersicht
  await logout(user);
  await user.goto("/login");
  await user.getByLabel("Dev-Login (nur lokal)").fill(email);
  await user.getByRole("button", { name: "Anmelden" }).click();
  await expect(user).toHaveURL(/\/mfa$/);
  await user.goto("/mfa?ziel=%2F%2Fevil.example%2F");
  await user.locator("#mfa-code").fill(await freshCode(secret));
  await user.getByRole("button", { name: "Bestätigen" }).click();
  await expect(user).toHaveURL(HOME_URL);
  await ctx.close();
});

test("fremde Ziele werden ignoriert (kein Open Redirect)", async ({ browser }) => {
  for (const evil of ["//evil.example/x", "https://evil.example/", "/\\evil.example", "javascript:alert(1)", "/\t/evil.example"]) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`/login?callbackUrl=${encodeURIComponent(evil)}`);
    await page.getByLabel("Dev-Login (nur lokal)").fill(process.env.E2E_ADMIN_EMAIL ?? "e2e-admin@example.test");
    await page.getByRole("button", { name: "Anmelden" }).click();
    await expect(page, evil).toHaveURL(HOME_URL);
    // Auch die Weiche selbst und eine bestehende Sitzung auf /login
    await page.goto(`/login/weiter?ziel=${encodeURIComponent(evil)}`);
    await expect(page, evil).toHaveURL(HOME_URL);
    await page.goto(`/login?callbackUrl=${encodeURIComponent(evil)}`);
    await expect(page, evil).toHaveURL(HOME_URL);
    await ctx.close();
  }
});
