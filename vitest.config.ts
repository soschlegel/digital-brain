import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vitest/config";

/**
 * Zwei Vitest-Projekte (docs/komponenten/tests.md):
 *
 * - `logik`: reine Logik ohne Datenbank, Dateien parallel (`--maxWorkers`).
 * - `nacheinander`: Datei für Datei, erst wenn `logik` fertig ist. Hier liegen
 *   die datenbankgestützten Tests (tests/**\/*.db.test.ts — sie teilen sich
 *   Testdatenbank, Warteschlange und Datenordner) und Tests, die Zeiten messen
 *   (`EXKLUSIV`) und neben anderen Dateien nur deren Last messen würden.
 *
 * Datenbanktests brauchen TEST_DATABASE_URL (Name muss auf _test enden;
 * tests/setup/db-global.ts legt die Datenbank an und migriert sie) und
 * überspringen sich ohne.
 */
if (existsSync(".env")) {
  try {
    process.loadEnvFile(".env");
  } catch {
    // ohne .env geht es mit den Standardwerten weiter
  }
}

const testDb = process.env.TEST_DATABASE_URL;

const DB_TESTS = "tests/**/*.db.test.ts";
/** Ohne Datenbank, aber mit Zeitmessung: nie neben anderen Testdateien. */
const EXKLUSIV = ["tests/rag/compute-thread.test.ts"];

// Zeigt ins Leere: Ohne Testdatenbank darf nie die Entwicklungsdatenbank
// herhalten, und ein Datenbanktest ohne die Endung `.db.test.ts` soll in
// `logik` laut scheitern, statt nebenläufig in der Testdatenbank zu schreiben.
const KEINE_DB = "postgresql://keine:keine@127.0.0.1:1/keine";
const dataDir = (name: string) => path.resolve(import.meta.dirname, "data", name);

/**
 * Windows: Git Bash und Node übernehmen den Arbeitsordner so, wie der
 * aufrufende Prozess ihn schreibt, auch als `c:\Dev\…` mit kleinem Laufwerk.
 * Vitest startet seine Test-Prozesse dann unter `c:`, die Testdateien laden
 * `vitest` aber unter `C:`. Für Node sind das zwei Module, und jede Testdatei
 * endet mit „reading 'config'“ und „no tests“. Deshalb starten auch die
 * Test-Prozesse unter dem großen Buchstaben (docs/komponenten/tests.md).
 */
const laufwerkGross: Plugin = {
  name: "laufwerk-gross",
  configureVitest({ vitest }) {
    if (process.platform !== "win32") return;
    // distPath ist nur als lesbar deklariert; einen anderen Weg bietet Vitest nicht.
    Object.assign(vitest, { distPath: vitest.distPath.replace(/^[a-z]:/, (drive) => drive.toUpperCase()) });
  },
};

export default defineConfig({
  plugins: [laufwerkGross],
  // Komponenten mit JSX (z. B. die Hilfe-Darstellung) lassen sich in Tests rendern.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname) },
  },
  test: {
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 60_000,
    projects: [
      {
        extends: true,
        test: {
          name: "logik",
          // Dazu die Tests der Agenten-Skills (aus der Skills-Vorlage, AGENTS.md).
          include: ["tests/**/*.test.ts", ".claude/skills/**/*.test.ts"],
          exclude: ["e2e/**", "node_modules/**", DB_TESTS, ...EXKLUSIV],
          sequence: { groupOrder: 1 },
          env: { NODE_ENV: "test", DATABASE_URL: KEINE_DB, DATA_DIR: dataDir("test-logik") },
        },
      },
      {
        extends: true,
        test: {
          name: "nacheinander",
          include: [DB_TESTS, ...EXKLUSIV],
          exclude: ["e2e/**", "node_modules/**"],
          // Gilt auch mit --maxWorkers=4 (Vitest setzt dann hier 1).
          fileParallelism: false,
          sequence: { groupOrder: 2 },
          globalSetup: ["tests/setup/db-global.ts"],
          env: {
            NODE_ENV: "test",
            DATABASE_URL: testDb ?? KEINE_DB,
            DATA_DIR: dataDir("test-app"),
            // Verschlüsselung und Adressen brauchen beides; ohne .env (CI)
            // gelten diese Werte. Kein Geheimnis, nur für die Testdatenbank.
            AUTH_SECRET: process.env.AUTH_SECRET || "nur-fuer-tests-kein-geheimnis",
            AUTH_URL: process.env.AUTH_URL || "http://localhost:3000",
          },
        },
      },
    ],
  },
});
