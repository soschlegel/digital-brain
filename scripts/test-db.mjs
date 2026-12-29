#!/usr/bin/env node
// Vitest-Testdatenbank zurücksetzen (docs/komponenten/tests.md):
//
//   npm run test:db:reset            zeigt nur, was gelöscht würde
//   npm run test:db:reset -- --ja    löscht, legt neu an und migriert
//
// Die Datenbanktests räumen nicht auf; Datenbank und Datenordner
// (data/test-app) wachsen mit jedem Lauf. Beides gehört zusammen: Der Ordner
// trägt die Kennung seiner Datenbank (lib/maintenance/instance.ts).
//
// Gelöscht wird nur die Datenbank aus TEST_DATABASE_URL dieses Ordners, und
// nur, wenn testDatabaseTarget() sie eindeutig als Testdatenbank erkennt.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

import pg from "pg";

/** Testdatenbank des Hauptrepos (digitalbrain_test) oder eines Pakets (digitalbrain_<paket>_test). */
const NAME = /^digitalbrain(?:_[a-z][a-z0-9]{1,20})?_test$/;
const MAIN_NAME = "digitalbrain_test";
const HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** Port der Entwicklungsdatenbank aus docker-compose.dev.yml. */
const PORT = "5433";

/**
 * Prüft, ob die Adresse eindeutig eine lokale Testdatenbank meint, und wirft sonst.
 *
 * @param {{ fileUrl?: string, envUrl?: string, databaseUrl?: string, nodeEnv?: string, linkedWorktree: boolean }} input
 *   `fileUrl` aus der .env, `envUrl` aus der Umgebung, `databaseUrl` die Datenbank der App.
 * @returns {{ name: string, url: string, adminUrl: string }}
 */
export function testDatabaseTarget({ fileUrl, envUrl, databaseUrl, nodeEnv, linkedWorktree }) {
  if (nodeEnv === "production") throw new Error("NODE_ENV=production: hier wird nichts zurückgesetzt.");
  // Eine in der Shell vergessene Variable eines anderen Pakets soll nicht dessen Datenbank treffen.
  if (fileUrl && envUrl && fileUrl !== envUrl) throw new Error("TEST_DATABASE_URL in der Umgebung und in der .env sind verschieden.");
  const raw = fileUrl || envUrl;
  if (!raw) throw new Error("TEST_DATABASE_URL fehlt (.env).");
  const url = parseUrl(raw, "TEST_DATABASE_URL");
  if (!HOSTS.has(url.hostname) || url.port !== PORT) throw new Error(`Nur die lokale Entwicklungsdatenbank (localhost:${PORT}) ist erlaubt.`);
  // pg liest auch Host und Port aus den Parametern (?host=…); sie überstimmten die Prüfung oben.
  if (url.search || url.hash) throw new Error("TEST_DATABASE_URL darf keine Parameter (?…) enthalten.");
  const name = url.pathname.slice(1);
  if (!NAME.test(name)) throw new Error("Die Datenbank muss digitalbrain_test oder digitalbrain_<paket>_test heißen.");
  if (linkedWorktree && name === MAIN_NAME) throw new Error(`${MAIN_NAME} gehört dem Hauptrepo, nicht diesem Worktree.`);
  if (databaseUrl && parseUrl(databaseUrl, "DATABASE_URL").pathname === url.pathname) throw new Error("TEST_DATABASE_URL und DATABASE_URL nennen dieselbe Datenbank.");
  const admin = new URL(url);
  admin.pathname = "/postgres";
  return { name, url: url.toString(), adminUrl: admin.toString() };
}

/** @param {string} raw @param {string} variable */
function parseUrl(raw, variable) {
  // Ohne die Adresse in der Meldung: Sie enthält das Kennwort.
  if (!URL.canParse(raw)) throw new Error(`${variable} ist keine gültige Adresse.`);
  const url = new URL(raw);
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") throw new Error(`${variable} ist keine PostgreSQL-Adresse.`);
  return url;
}

/**
 * Datenordner der Datenbanktests (vitest.config.ts). Zeigt `data` per
 * Verknüpfung aus dem Projekt heraus, gehört er jemand anderem.
 *
 * @param {string} root
 */
export function testDataDir(root) {
  const dir = join(root, "data", "test-app");
  if (existsSync(dir) && realpathSync(dir) !== join(realpathSync(root), "data", "test-app")) {
    throw new Error("data/test-app liegt über eine Verknüpfung außerhalb dieses Ordners.");
  }
  return dir;
}

/** @param {string[]} argv @returns {{ confirmed: boolean }} */
export function parseResetArgs(argv) {
  const unknown = argv.filter((a) => a !== "--ja");
  if (unknown.length > 0) throw new Error(`Unbekannte Angabe: ${unknown.join(" ")}. Erlaubt ist nur --ja.`);
  return { confirmed: argv.includes("--ja") };
}

/** @param {string} msg */
const log = (msg) => console.log(`[test-db] ${msg}`);

async function main() {
  const { confirmed } = parseResetArgs(process.argv.slice(2));
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const file = existsSync(join(root, ".env")) ? parseEnv(readFileSync(join(root, ".env"), "utf8")) : {};
  const git = join(root, ".git");
  const target = testDatabaseTarget({
    fileUrl: file.TEST_DATABASE_URL,
    envUrl: process.env.TEST_DATABASE_URL,
    databaseUrl: process.env.DATABASE_URL || file.DATABASE_URL,
    nodeEnv: process.env.NODE_ENV,
    // Im Worktree ist .git eine Datei, im Hauptrepo ein Ordner.
    linkedWorktree: existsSync(git) && statSync(git).isFile(),
  });
  const dataDir = testDataDir(root);

  const client = new pg.Client({ connectionString: target.adminUrl });
  await client.connect();
  try {
    const { rows } = await client.query(
      `SELECT pg_size_pretty(pg_database_size(d.oid)) AS size,
              (SELECT count(*)::int FROM pg_stat_activity a WHERE a.datid = d.oid AND a.backend_type = 'client backend') AS connections
         FROM pg_database d WHERE d.datname = $1`,
      [target.name],
    );
    log(rows[0] ? `Datenbank ${target.name}: ${rows[0].size}, ${rows[0].connections} offene Verbindungen` : `Datenbank ${target.name}: noch nicht vorhanden`);
    log(`Datenordner data/test-app: ${existsSync(dataDir) ? "vorhanden" : "nicht vorhanden"}`);
    if (!confirmed) {
      log("Nichts geändert. Löschen und neu anlegen: npm run test:db:reset -- --ja");
      return;
    }
    if (rows[0]?.connections > 0) throw new Error("Die Testdatenbank wird gerade benutzt (läuft ein Test?). Nichts geändert.");
    const started = Date.now();
    const id = pg.escapeIdentifier(target.name);
    // Ohne FORCE: Beginnt genau jetzt ein Testlauf, scheitert das Löschen, statt ihn abzuschießen.
    await client.query(`DROP DATABASE IF EXISTS ${id}`);
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
    await client.query(`CREATE DATABASE ${id}`);
    const r = spawnSync(process.execPath, [join(root, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy"], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: target.url, PRISMA_HIDE_UPDATE_MESSAGE: "1" },
      encoding: "utf8",
    });
    if (r.status !== 0) throw new Error(`Migrationen fehlgeschlagen:\n${r.error?.message ?? `${r.stdout}${r.stderr}`}`);
    log(`Neu angelegt und migriert in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`[test-db] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
