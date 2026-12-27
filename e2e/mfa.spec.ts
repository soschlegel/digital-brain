import { expect, test, type Browser } from "@playwright/test";

import { acceptDialogs, ADMIN_EMAIL, devLogin, formAlert, HOME_URL, loginAsAdmin, uid, expand, setSwitch } from "./support/helpers";
import { completeMfaSetup, freshCode, loginWithMfa, logout } from "./support/mfa";

/** Neuer Nutzer (vom Standard-Admin eingeladen) in eigenem Browser-Kontext, noch ohne MFA. */
async function invitedUser(browser: Browser, prefix: string, role: "USER" | "ADMIN" = "USER") {
  const email = `${prefix}-${uid()}@example.test`;
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await loginAsAdmin(admin);
  await admin.goto("/verwaltung/benutzer");
  await admin.locator("#invite-email").fill(email);
  await admin.locator("#invite-role").selectOption(role);
  await admin.getByRole("button", { name: "Einladen" }).click();
  await expect(admin.getByText(`${email} eingeladen.`)).toBeVisible();
  await adminCtx.close();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  acceptDialogs(page);
  return { email, ctx, page };
}

test("MFA einrichten, mit Code anmelden, falscher Code, Wiederherstellungscode nur einmal, abschalten", async ({ browser }) => {
  // Vier TOTP-Codes nacheinander: jeder Zeitschritt gilt nur einmal, also
  // muss der Test bis zu zwei 30-Sekunden-Schritte abwarten.
  test.setTimeout(150_000);
  const { email, ctx, page } = await invitedUser(browser, "mfa");
  await devLogin(page, email);
  await expect(page).toHaveURL(HOME_URL);

  await page.goto("/einstellungen/sicherheit");
  await expect(page.getByTestId("mfa-status")).toContainText("Nicht eingerichtet");
  const { secret, codes } = await completeMfaSetup(page);
  await page.getByRole("link", { name: "Fertig" }).click();
  await expect(page.getByTestId("mfa-status")).toContainText("Aktiv seit");
  await expect(page.getByTestId("recovery-codes-left")).toContainText("Noch 10");

  // Abmelden, wieder anmelden: erst die MFA-Seite, falscher Code wird abgelehnt.
  await logout(page);
  await devLogin(page, email);
  await expect(page).toHaveURL(/\/mfa$/);
  await page.locator("#mfa-code").fill("000000");
  await page.getByRole("button", { name: "Bestätigen" }).click();
  await expect(formAlert(page)).toContainText("ungültig");
  await expect(page).toHaveURL(/\/mfa$/);
  await page.locator("#mfa-code").fill(await freshCode(secret));
  await page.getByRole("button", { name: "Bestätigen" }).click();
  await expect(page).toHaveURL(HOME_URL);
  await expect(page.getByTestId("current-user")).toHaveText(email);

  // Wiederherstellungscode: gilt einmal.
  await logout(page);
  await devLogin(page, email);
  await expect(page).toHaveURL(/\/mfa$/);
  await page.getByText("Kein Zugriff auf die App?").click();
  await page.locator("#recovery-code").fill(codes[0]);
  await page.getByRole("button", { name: "Mit Wiederherstellungscode anmelden" }).click();
  await expect(page).toHaveURL(HOME_URL);

  await logout(page);
  await devLogin(page, email);
  await page.getByText("Kein Zugriff auf die App?").click();
  await page.locator("#recovery-code").fill(codes[0]);
  await page.getByRole("button", { name: "Mit Wiederherstellungscode anmelden" }).click();
  await expect(formAlert(page)).toContainText("ungültig");
  await page.locator("#recovery-code").fill(codes[1]);
  await page.getByRole("button", { name: "Mit Wiederherstellungscode anmelden" }).click();
  await expect(page).toHaveURL(HOME_URL);

  // Neue Codes und Abschalten nur mit gültigem Code.
  await page.goto("/einstellungen/sicherheit");
  await expect(page.getByTestId("recovery-codes-left")).toContainText("Noch 8");
  await page.locator("#regenerate-code").fill(await freshCode(secret));
  await page.getByRole("button", { name: "Neue Codes erzeugen" }).click();
  await expect(page.getByTestId("recovery-codes").locator("li")).toHaveCount(10);

  await page.locator("#disable-code").fill("000000");
  await page.getByRole("button", { name: "MFA abschalten" }).click();
  await expect(formAlert(page)).toContainText("ungültig");
  await page.locator("#disable-code").fill(await freshCode(secret));
  await page.getByRole("button", { name: "MFA abschalten" }).click();
  await expect(page.getByTestId("mfa-status")).toContainText("Nicht eingerichtet");

  await logout(page);
  await devLogin(page, email);
  await expect(page).toHaveURL(HOME_URL);
  await ctx.close();
});

test("halbe Sitzung erreicht keine geschützte Seite, keine Server Action und keine Sitzungsdaten", async ({ browser }) => {
  const { email, ctx: fullCtx, page: full } = await invitedUser(browser, "halb");
  await devLogin(full, email);
  await full.goto("/einstellungen/sicherheit");
  const { secret } = await completeMfaSetup(full);

  // Zweite Sitzung desselben Nutzers: angemeldet, aber ohne zweiten Faktor.
  const halfCtx = await browser.newContext();
  const half = await halfCtx.newPage();
  await devLogin(half, email);
  await expect(half).toHaveURL(/\/mfa$/);
  for (const path of ["/projekte", "/einstellungen/api-keys", "/einstellungen/sicherheit", "/verwaltung", "/transfer", "/login", "/mfa/einrichten"]) {
    await half.goto(path);
    // App-Seiten nehmen sich als Rücksprungziel mit (?ziel=…), Anmelde-/MFA-Seiten nicht.
    const ziel = path.startsWith("/login") || path.startsWith("/mfa") ? "" : `\\?ziel=${encodeURIComponent(path)}`;
    await expect(half, path).toHaveURL(new RegExp(`/mfa${ziel}$`));
  }
  // Auth.js-Endpunkt liefert für die halbe Sitzung keinen Nutzer.
  const sess = await half.request.get("/api/auth/session");
  const body = await sess.text();
  expect(body).not.toContain(email);
  expect(body).not.toContain("totpSecretEnc");
  expect(body).not.toContain("sessionToken");

  // Server Action "Projekt anlegen": in der vollen Sitzung abfangen (nicht absenden) …
  await full.goto("/projekte");
  const name = `Halb ${uid()}`;
  const cap: { v?: { headers: Record<string, string>; body: Buffer } } = {};
  await full.route("**/projekte", async (route) => {
    const req = route.request();
    if (req.method() === "POST" && req.headers()["next-action"]) {
      cap.v = { headers: req.headers(), body: req.postDataBuffer() ?? Buffer.alloc(0) };
      await route.abort();
    } else {
      await route.continue();
    }
  });
  await expand(full, "new-project");
  await full.locator("#new-project-name").fill(name);
  await full.getByRole("button", { name: "Projekt anlegen" }).click();
  await expect.poll(() => cap.v !== undefined).toBe(true);
  await full.unroute("**/projekte");

  // … und mit der halben Sitzung abschicken: wird abgewiesen, nichts angelegt.
  const c = cap.v!;
  const res = await half.request.post("/projekte", {
    headers: { "next-action": c.headers["next-action"], "content-type": c.headers["content-type"], origin: c.headers["origin"] ?? "", accept: "text/x-component" },
    data: c.body,
  });
  expect(await res.text()).toContain("Zweiter Faktor erforderlich");
  await full.goto("/projekte");
  await expect(full.getByText(name)).toHaveCount(0);

  // Gegenprobe: nach dem zweiten Faktor geht dieselbe Sitzung durch.
  await half.goto("/mfa");
  await half.locator("#mfa-code").fill(await freshCode(secret));
  await half.getByRole("button", { name: "Bestätigen" }).click();
  await expect(half).toHaveURL(HOME_URL);
  expect(await (await half.request.get("/api/auth/session")).text()).toContain(email);

  await halfCtx.close();
  await fullCtx.close();
});

/**
 * Läuft im eigenen Playwright-Projekt "instanzweit" NACH allen anderen
 * Specs und dort ohne Parallelität (playwright.config.ts): der Schalter gilt
 * instanzweit und würde parallel laufende Specs sonst zur Einrichtung zwingen.
 */
test("@pflicht Pflicht-Schalter erzwingt Einrichtung, Admin setzt zurück", async ({ browser, page }) => {
  test.setTimeout(150_000);
  acceptDialogs(page);
  // Der Standard-Admin hat keine MFA: Pflicht einschalten wird abgelehnt.
  await loginAsAdmin(page);
  await page.goto("/verwaltung");
  await expect(page.getByTestId("mfa-required-status")).toContainText("freiwillig");
  await page.getByTestId("mfa-switch").click();
  await expect(formAlert(page)).toContainText("zuerst deine eigene MFA");
  await expect(page.getByTestId("mfa-switch")).toHaveAttribute("aria-checked", "false");

  // Zweiter Admin richtet MFA ein und schaltet die Pflicht ein.
  const { email: adminEmail, ctx: adminCtx, page: admin } = await invitedUser(browser, "admin2", "ADMIN");
  const { email: userEmail, ctx: userCtx, page: user } = await invitedUser(browser, "pflicht");
  await devLogin(admin, adminEmail);
  await admin.goto("/einstellungen/sicherheit");
  const { secret: adminSecret } = await completeMfaSetup(admin);
  await admin.goto("/verwaltung");
  await setSwitch(admin.getByTestId("mfa-settings"), true);
  await expect(admin.getByTestId("mfa-required-status")).toContainText("für alle Pflicht");

  try {
    // Nutzer ohne MFA: nach der Anmeldung nur die Einrichtung.
    await devLogin(user, userEmail);
    await expect(user).toHaveURL(/\/mfa\/einrichten$/);
    await user.goto("/projekte");
    await expect(user).toHaveURL(/\/mfa\/einrichten\?ziel=%2Fprojekte$/);
    await user.goto("/mfa");
    await expect(user).toHaveURL(/\/mfa\/einrichten$/);
    await completeMfaSetup(user);
    await user.getByRole("link", { name: "Weiter zur Übersicht" }).click();
    await expect(user).toHaveURL(HOME_URL);
    await user.goto("/einstellungen/sicherheit");
    await expect(user.getByText("MFA ist für alle Pflicht und kann nicht abgeschaltet werden.")).toBeVisible();

    // Admin setzt die MFA des Nutzers zurück: Sitzung endet, bei der nächsten Anmeldung neu einrichten.
    await admin.goto("/verwaltung/benutzer");
    const row = admin.getByTestId(`user-${userEmail}`);
    await expect(row.getByTestId("user-mfa")).toHaveText("MFA aktiv");
    await row.getByRole("button", { name: "MFA zurücksetzen" }).click();
    await expect(row.getByTestId("user-mfa")).toHaveText("ohne MFA");
    await user.goto("/projekte");
    await expect(user).toHaveURL(/\/login/);
    await devLogin(user, userEmail);
    await expect(user).toHaveURL(/\/mfa\/einrichten$/);

    // Der Standard-Admin (ohne MFA) muss jetzt ebenfalls einrichten.
    await page.goto("/verwaltung");
    await expect(page).toHaveURL(/\/mfa\/einrichten\?ziel=%2Fverwaltung$/);
  } finally {
    // Aufräumen: Pflicht wieder aus (die Admin-Sitzung ist bestätigt).
    await admin.goto("/verwaltung");
    if (!admin.url().endsWith("/verwaltung")) await loginWithMfa(admin, adminEmail, adminSecret);
    await admin.goto("/verwaltung");
    await setSwitch(admin.getByTestId("mfa-settings"), false);
    await expect(admin.getByTestId("mfa-required-status")).toContainText("freiwillig");
  }
  await page.goto("/verwaltung/benutzer");
  await expect(page).toHaveURL(/\/verwaltung\/benutzer$/);
  await expect(page.getByTestId(`user-${ADMIN_EMAIL}`)).toBeVisible();
  await adminCtx.close();
  await userCtx.close();
});
