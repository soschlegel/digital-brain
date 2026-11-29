import { defineConfig, devices } from "@playwright/test";

/**
 * Screenshots für Doku und Anwender-Hilfe — NICHT Teil des normalen E2E-Laufs
 * (eigener Ordner `e2e-doku/`, eigene Konfiguration). Aufruf über den
 * E2E-Lauf, der Datenbank, Server und Worker bereitstellt:
 *
 *   npm run test:e2e -- --config=playwright.doku.config.ts
 *
 * Die Bilder landen in `public/hilfe-bilder/` (Anleitung:
 * docs/komponenten/hilfe.md, Abschnitt „Screenshots neu erzeugen“).
 */
const PORT = Number(process.env.E2E_PORT ?? 3200);

export default defineConfig({
  testDir: "./e2e-doku",
  outputDir: "./test-results/doku",
  timeout: 15 * 60_000,
  expect: { timeout: 20_000 },
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${PORT}`,
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    colorScheme: "light",
    // Datums- und Zeitfelder des Browsers deutsch darstellen (TT.MM.JJJJ, 24 h).
    launchOptions: { args: ["--lang=de-DE"] },
    viewport: { width: 1280, height: 860 },
    trace: "retain-on-failure",
  },
});
