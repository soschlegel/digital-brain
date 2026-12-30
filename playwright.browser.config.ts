import { defineConfig, devices } from "@playwright/test";

import standard from "./playwright.config";

/**
 * HTML-Vorschau in Firefox und WebKit — NICHT Teil des normalen E2E-Laufs:
 *
 *   npm run test:e2e -- --config=playwright.browser.config.ts [--project=firefox|webkit]
 *
 * Die Abschottung der Vorschau hängt am Browser, deshalb nur diese eine Spec
 * (docs/komponenten/tests.md#html-vorschau-in-firefox-und-webkit). `@pflicht`
 * braucht hier kein eigenes Projekt: ein Worker, alles nacheinander.
 */
export default defineConfig({
  ...standard,
  testMatch: "html-vorschau.spec.ts",
  outputDir: "./test-results/browser",
  workers: 1,
  reporter: [["list"]],
  projects: [
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
