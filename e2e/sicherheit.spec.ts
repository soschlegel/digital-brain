import { expect, test } from "@playwright/test";

import { loginAsAdmin } from "./support/helpers";

/**
 * Sicherheits-Kopfzeilen der Seiten (lib/csp.ts, middleware.ts). Dass die
 * Richtlinie keine Funktion stört, zeigen die übrigen Specs: scripts/e2e.mjs
 * lässt den Lauf scheitern, sobald ein CSP-Verstoß gemeldet wird. Der
 * absichtliche Verstoß hier trägt `csp-probe` in der Adresse und wird dort
 * nicht gezählt.
 */
test("Seiten tragen CSP mit Nonce, Permissions-Policy und COOP; Inline-Skripte werden blockiert", async ({ page, request }) => {
  const login = await request.get("/login");
  const loginCsp = login.headers()["content-security-policy"] ?? "";
  expect(loginCsp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
  expect(loginCsp).toContain("frame-ancestors 'none'");
  expect(loginCsp).toMatch(/connect-src 'self' ws:\/\/localhost:\d+/);
  expect(login.headers()["permissions-policy"]).toContain("camera=()");
  expect(login.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  // http-Installation: kein HSTS.
  expect(login.headers()["strict-transport-security"]).toBeUndefined();

  // Jede Antwort eine neue Nonce.
  const again = (await request.get("/login")).headers()["content-security-policy"];
  expect(again).not.toBe(loginCsp);

  // API: keine Seiten-Richtlinie.
  expect((await request.get("/api/health")).headers()["content-security-policy"]).toBeUndefined();

  await loginAsAdmin(page);
  await page.goto("/projekte?csp-probe=1");
  expect(await page.locator("script[nonce]").count()).toBeGreaterThan(0);
  const violated = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        document.addEventListener("securitypolicyviolation", (e) => resolve(e.effectiveDirective));
        // Klassischer XSS-Weg: eingeschleustes HTML mit Inline-Ereignis.
        const div = document.createElement("div");
        div.innerHTML = '<img src="/kein-bild.png" onerror="window.__cspProbe = 1">';
        document.body.appendChild(div);
        setTimeout(() => resolve("kein Verstoß"), 3000);
      }),
  );
  expect(violated).toMatch(/^script-src/);
  expect(loginCsp).not.toContain("'unsafe-eval'");
  expect(await page.evaluate(() => (window as unknown as { __cspProbe?: number }).__cspProbe)).toBeUndefined();
});
