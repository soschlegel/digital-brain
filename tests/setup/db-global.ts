/**
 * Globale Vorbereitung der DB-Tests (Vitest-Projekt „nacheinander“): legt die Testdatenbank an (falls nötig)
 * und wendet fehlende Migrationen an (`prisma migrate deploy`). Läuft
 * nur, wenn TEST_DATABASE_URL gesetzt ist und auf `_test` endet.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";

import pg from "pg";

import { isTestDatabase } from "@/lib/auth/dev-login";

export async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    // In der CI gehören die Datenbanktests (darunter die Rechte-Tests) dazu:
    // lieber abbrechen, als sie unbemerkt zu überspringen.
    if (process.env.GITHUB_ACTIONS) throw new Error("TEST_DATABASE_URL fehlt: In der CI müssen die Datenbanktests laufen.");
    return;
  }
  if (!isTestDatabase(url) || !new URL(url).pathname.endsWith("_test")) {
    throw new Error("TEST_DATABASE_URL muss auf eine Datenbank *_test zeigen.");
  }
  const name = new URL(url).pathname.slice(1);
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (exists.rowCount === 0) await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }
  const prismaCli = path.resolve("node_modules", "prisma", "build", "index.js");
  // Nur ergänzend migrieren (nie zurücksetzen): die Tests legen eigene,
  // eindeutig benannte Datensätze an und brauchen keine leere Datenbank.
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url, PRISMA_HIDE_UPDATE_MESSAGE: "1" },
    stdio: "pipe",
  });
}
