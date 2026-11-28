import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-End-Tests (nur Chromium). Aufruf über `npm run test:e2e`
 * (scripts/e2e.mjs): legt die E2E-Datenbank frisch an, baut bei Bedarf,
 * startet einen eigenen Produktionsserver auf E2E_PORT und beendet ihn
 * danach. Direkt `npx playwright test` setzt einen laufenden Server voraus.
 *
 * Die Specs bauen aufeinander keinen Zustand auf: jede legt ihre Daten mit
 * eindeutigen Namen selbst an. Ausgangszustand: nur der Admin
 * (E2E_ADMIN_EMAIL) existiert.
 */
const PORT = Number(process.env.E2E_PORT ?? 3200);

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 2,
  fullyParallel: false,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, grepInvert: /@pflicht/ },
    // Tests mit instanzweiten Schaltern (z. B. MFA-Pflicht) laufen allein,
    // nach allen anderen — sonst träfe der Schalter parallel laufende Specs.
    // Untereinander streng nacheinander (workers: 1): Sonst schaltet die
    // MFA-Spec die Pflicht ein, während die Connector-Spec als Admin ohne MFA
    // speichert — deren Aktion scheitert dann („Adresse gespeichert.“ fehlt).
    {
      name: "instanzweit",
      use: { ...devices["Desktop Chrome"] },
      grep: /@pflicht/,
      dependencies: ["chromium"],
      workers: 1,
    },
  ],
});
