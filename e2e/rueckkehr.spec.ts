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

test("ungültiges Sitzungs-Cookie: aufgerufene Seite überlebt die Anmeldung", async ({ page, browser, baseURL }) => {
  await loginAsAdmin(page);
  await createProject(page, `E2E Rückkehr Cookie ${uid()}`);
  const notesUrl = `${new URL(page.url()).pathname}/notizen?x=1`;

  // Cookie vorhanden (Middleware lässt durch), aber ungültig (z. B. abgemeldet auf anderem Gerät)
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: "authjs.session-token", value: "nicht-mehr-gueltig", url: baseURL! }]);
  const stale = await ctx.newPage();
  await stale.goto(notesUrl);
  await expect(stale).toHaveURL(/\/login\?callbackUrl=%2Fprojekte%2F[^&]+%2Fnotizen%3Fx%3D1$/);
  await stale.getByLabel("Dev-Login (nur lokal)").fill(process.env.E2E_ADMIN_EMAIL ?? "e2e-admin@example.test");
  await stale.getByRole("button", { name: "Anmelden" }).click();
  await expect(stale).toHaveURL(new RegExp(`${notesUrl.replace(/[?]/g, "\\?")}$`));
  await expect(stale.getByRole("heading", { name: "Notizen" })).toBeVisible();

  // Eine mitgeschickte Kopfzeile mit fremdem Ziel wirkt nicht (die Middleware ersetzt sie)
  const ctx2 = await browser.newContext();
  await ctx2.addCookies([{ name: "authjs.session-token", value: "nicht-mehr-gueltig", url: baseURL! }]);
  const res = await ctx2.request.get("/projekte", { headers: { "x-digitalbrain-path": "//evil.example/x" }, maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers()["location"]).toMatch(/^(https?:\/\/[^/]+)?\/login\?callbackUrl=%2Fprojekte$/);
  await ctx.close();
  await ctx2.close();
});

test("Rücksprung auch durch die MFA-Abfrage", async ({ browser, page }) => {
  // Jeder TOTP-Zeitschritt gilt nur einmal: drei Codes können bis zu ~60 s Warten bedeuten.
  test.setTimeout(150_000);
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

  // Halbe Sitzung (angemeldet, Code fehlt) ruft eine Seite direkt auf → MFA mit Ziel → Ziel
  await logout(user);
  await user.goto("/login");
  await user.getByLabel("Dev-Login (nur lokal)").fill(email);
  await user.getByRole("button", { name: "Anmelden" }).click();
  await expect(user).toHaveURL(/\/mfa$/);
  await user.goto("/einstellungen/sicherheit?tab=1");
  await expect(user).toHaveURL(/\/mfa\?ziel=%2Feinstellungen%2Fsicherheit%3Ftab%3D1$/);
  await user.locator("#mfa-code").fill(await freshCode(secret));
  await user.getByRole("button", { name: "Bestätigen" }).click();
  await expect(user).toHaveURL(/\/einstellungen\/sicherheit\?tab=1$/);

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
