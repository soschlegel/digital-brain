import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Unit-Tests laufen ohne Datenbank. Datenbankgestützte Tests
 * (tests/**\/*.db.test.ts) brauchen TEST_DATABASE_URL (Name muss auf _test
 * enden; tests/setup/db-global.ts legt die Datenbank an und migriert sie
 * frisch) und überspringen sich ohne.
 */
if (existsSync(".env")) {
  try {
    process.loadEnvFile(".env");
  } catch {
    // ohne .env geht es mit den Standardwerten weiter
  }
}

const testDb = process.env.TEST_DATABASE_URL;

export default defineConfig({
  // Komponenten mit JSX (z. B. die Hilfe-Darstellung) lassen sich in Tests rendern.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname) },
  },
  test: {
    environment: "node",
    // Dazu die Tests der Agenten-Skills (aus der Skills-Vorlage, AGENTS.md).
    include: ["tests/**/*.test.ts", ".claude/skills/**/*.test.ts"],
    exclude: ["e2e/**", "node_modules/**"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    globalSetup: ["tests/setup/db-global.ts"],
    env: {
      NODE_ENV: "test",
      // Nie gegen die Entwicklungsdatenbank: ohne Testdatenbank zeigt
      // DATABASE_URL ins Leere (DB-Tests überspringen sich dann).
      DATABASE_URL: testDb ?? "postgresql://keine:keine@127.0.0.1:1/keine",
      DATA_DIR: path.resolve(import.meta.dirname, "data", "test-app"),
    },
  },
});
