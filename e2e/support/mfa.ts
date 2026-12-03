import { expect, type Page } from "@playwright/test";

import { base32Decode, hotp, totpStep } from "../../lib/auth/totp";

import { devLogin, HOME_URL, signOut } from "./helpers";

/**
 * TOTP im Test: berechnet Codes aus dem angezeigten Secret. Der Server nimmt
 * jeden Zeitschritt nur einmal an — deshalb merkt sich `freshCode` den
 * zuletzt verwendeten Schritt je Secret und nimmt den nächsten (Fenster +1)
 * oder wartet auf den nächsten Schritt.
 */
const lastStep = new Map<string, number>();

export async function freshCode(secret: string): Promise<string> {
  const key = base32Decode(secret);
  for (;;) {
    const now = totpStep(Date.now());
    const step = Math.max(now, (lastStep.get(secret) ?? -1) + 1);
    // Nicht zu knapp vor dem Schrittwechsel auf now+1 setzen.
    const msInStep = Date.now() % 30_000;
    if (step === now || (step === now + 1 && msInStep < 25_000)) {
      lastStep.set(secret, step);
      return hotp(key, step);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/**
 * Einrichtung über das Panel (Einstellungen → Sicherheit oder Pflicht-Seite):
 * starten, Secret lesen, mit Code bestätigen. Liefert Secret und Codes.
 */
export async function completeMfaSetup(page: Page): Promise<{ secret: string; codes: string[] }> {
  const start = page.getByRole("button", { name: "Einrichtung starten" });
  if (await start.isVisible()) await start.click();
  const secretEl = page.getByTestId("totp-secret");
  await expect(secretEl).toBeVisible();
  await expect(page.getByAltText("QR-Code für die Authenticator-App")).toBeVisible();
  const secret = (await secretEl.innerText()).replace(/\s+/g, "");
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  await page.locator("#setup-code").fill(await freshCode(secret));
  await page.getByRole("button", { name: "Bestätigen" }).click();
  const list = page.getByTestId("recovery-codes");
  await expect(list).toBeVisible();
  const codes = await list.locator("li").allInnerTexts();
  expect(codes).toHaveLength(10);
  return { secret, codes };
}

/** Anmeldung mit zweitem Faktor: Dev-Login → MFA-Seite → Code. */
export async function loginWithMfa(page: Page, email: string, secret: string) {
  await devLogin(page, email);
  await expect(page).toHaveURL(/\/mfa$/);
  await page.locator("#mfa-code").fill(await freshCode(secret));
  await page.getByRole("button", { name: "Bestätigen" }).click();
  await expect(page).toHaveURL(HOME_URL);
}

export async function logout(page: Page) {
  // In der App steht „Abmelden“ im Konto-Menü, auf den MFA-Seiten direkt.
  if ((await page.getByTestId("account-menu").count()) > 0) await signOut(page);
  else await page.getByRole("button", { name: "Abmelden" }).click();
  await expect(page).toHaveURL(/\/login/);
}
