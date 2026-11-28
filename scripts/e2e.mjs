#!/usr/bin/env node
// E2E-Lauf mit EINEM Befehl (plattformunabhängig, auch Windows):
//
//   npm run test:e2e [-- --rebuild | --no-build] [Playwright-Argumente]
//
//  1. E2E-Datenbank frisch anlegen (E2E_DATABASE_NAME, Standard
//     digitalbrain_e2e, auf dem Server aus DATABASE_URL) und migrieren,
//     Admin anlegen (E2E_ADMIN_EMAIL, Standard e2e-admin@example.test)
//  2. Produktions-Build nach .next-e2e — nur wenn Quellen neuer sind
//  3. eigenen Server auf E2E_PORT (Standard 3200) mit Dev-Login starten,
//     dazu einen Worker (Indexierung für Suche-Specs) auf derselben Datenbank
//  4. Playwright ausführen, Server und Worker beenden
//
// Name und Port per Umgebungsvariable überschreibbar, damit parallele
// Worktrees nicht kollidieren. Der Name MUSS auf _e2e oder _test enden —
// sonst bricht das Skript ab (Schutz vor dem Löschen echter Daten).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
if (existsSync(".env")) process.loadEnvFile(".env");

const OWN = new Set(["--rebuild", "--no-build"]);
const argv = process.argv.slice(2);
const own = new Set(argv.filter((a) => OWN.has(a)));
const pwArgs = argv.filter((a) => !OWN.has(a));

const PORT = process.env.E2E_PORT || "3200";
const DB_NAME = process.env.E2E_DATABASE_NAME || "digitalbrain_e2e";
const ADMIN = process.env.E2E_ADMIN_EMAIL || "e2e-admin@example.test";
const DIST = ".next-e2e";
if (!/^[a-z0-9_]+_(e2e|test)$/.test(DB_NAME)) {
  console.error(`[e2e] E2E_DATABASE_NAME muss auf _e2e oder _test enden (ist: ${DB_NAME}).`);
  process.exit(1);
}
const base = new URL(process.env.DATABASE_URL || "postgresql://digitalbrain:digitalbrain@localhost:5433/digitalbrain");
const dbUrl = new URL(base);
dbUrl.pathname = `/${DB_NAME}`;
const adminUrl = new URL(base);
adminUrl.pathname = "/postgres";

const serverEnv = {
  ...process.env,
  NODE_ENV: "production",
  PORT,
  HOSTNAME: "localhost",
  NEXT_DIST_DIR: DIST,
  DATABASE_URL: dbUrl.toString(),
  AUTH_URL: `http://localhost:${PORT}`,
  AUTH_SECRET: process.env.AUTH_SECRET || "e2e-nur-fuer-tests-e2e-nur-fuer-tests",
  AUTH_TRUST_HOST: "true",
  ENABLE_DEV_LOGIN: "true",
  E2E_PRODUCTION_DEV_LOGIN: "e2e-only",
  // Anmeldeseite ohne OAuth-Knöpfe: die Tests nutzen nur den Dev-Login.
  AUTH_GITHUB_ID: "",
  AUTH_GOOGLE_ID: "",
  DATA_DIR: join(root, "data", `${DB_NAME}-files`),
  INITIAL_ADMIN_EMAIL: ADMIN,
  // Git-Spiegel dürfen in der E2E-Umgebung lokale Quellen (file://) nutzen —
  // wirkt nur zusammen mit einer *_e2e/*_test-Datenbank (lib/git/mirror-url.ts).
  GIT_MIRROR_ALLOW_LOCAL: "e2e-only",
};

function log(msg) {
  console.log(`[e2e] ${msg}`);
}

function run(cmd, args, env = serverEnv) {
  const r = spawnSync(cmd, args, { stdio: "inherit", env, cwd: root });
  if (r.status !== 0) {
    console.error(`[e2e] Fehlgeschlagen: ${[cmd, ...args].join(" ")}`);
    process.exit(r.status ?? 1);
  }
}

const node = process.execPath;
const bin = (p) => join(root, "node_modules", ...p.split("/"));

// 1. Datenbank frisch
log(`Datenbank ${DB_NAME} frisch anlegen…`);
{
  const c = new pg.Client({ connectionString: adminUrl.toString() });
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS "${DB_NAME}" WITH (FORCE)`);
  await c.query(`CREATE DATABASE "${DB_NAME}"`);
  await c.end();
}
run(node, [bin("prisma/build/index.js"), "migrate", "deploy"], { ...serverEnv, PRISMA_HIDE_UPDATE_MESSAGE: "1" });
run(node, [bin("tsx/dist/cli.mjs"), "prisma/seed.ts"]);

// 2. Build bei Bedarf
function newest(paths) {
  let max = 0;
  const walk = (p) => {
    if (!existsSync(p)) return;
    const s = statSync(p);
    if (s.isDirectory()) for (const e of readdirSync(p)) walk(join(p, e));
    else max = Math.max(max, s.mtimeMs);
  };
  paths.forEach(walk);
  return max;
}
const sources = ["app", "components", "lib", "worker", "server.ts", "middleware.ts", "next.config.mjs", "tailwind.config.ts", "package-lock.json", "prisma/schema.prisma"];
const buildId = join(DIST, "BUILD_ID");
const builtAt = existsSync(buildId) ? statSync(buildId).mtimeMs : 0;
const stale = builtAt === 0 || newest(sources) > builtAt;
if (own.has("--rebuild") || (stale && !own.has("--no-build"))) {
  log("Produktions-Build nach .next-e2e…");
  run(node, [bin("next/dist/bin/next"), "build"]);
} else {
  log("Build ist aktuell.");
}
run(node, ["scripts/build-server.mjs"]);

// 3. Server
mkdirSync(serverEnv.DATA_DIR, { recursive: true });
// Die Datenbank ist frisch, ihre Kennung also neu: Die Kennungsdatei des
// letzten Laufs passt nicht mehr (Aufräumen bliebe gesperrt) — der Ordner
// gehört ab jetzt dieser Datenbank (lib/maintenance/instance.ts).
rmSync(join(serverEnv.DATA_DIR, ".digitalbrain-instance"), { force: true });
log(`Server auf Port ${PORT} starten…`);
const server = spawn(node, ["dist/server.js"], { env: serverEnv, cwd: root, stdio: ["ignore", "pipe", "pipe"] });
server.stdout.on("data", (d) => process.env.E2E_VERBOSE && process.stdout.write(`[server] ${d}`));
server.stderr.on("data", (d) => process.stderr.write(`[server] ${d}`));

// Worker (Indexierung): gleiche Umgebung, kurzer Abfragetakt. Ausgabe nur mit E2E_VERBOSE.
log("Worker starten…");
const worker = spawn(node, ["dist/worker.js"], {
  env: { ...serverEnv, WORKER_POLL_MS: "500" },
  cwd: root,
  stdio: ["ignore", "pipe", "pipe"],
});
worker.stdout.on("data", (d) => process.env.E2E_VERBOSE && process.stdout.write(`[worker] ${d}`));
worker.stderr.on("data", (d) => process.stderr.write(`[worker] ${d}`));

function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}
function stopServer() {
  stopChild(server);
  stopChild(worker);
}
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    stopServer();
    process.exit(130);
  });
}

let ready = false;
for (let i = 0; i < 120 && server.exitCode === null; i++) {
  try {
    const res = await fetch(`http://localhost:${PORT}/api/health`, { signal: AbortSignal.timeout(3000) });
    if (res.ok) {
      ready = true;
      break;
    }
  } catch {
    // noch nicht bereit
  }
  await new Promise((r) => setTimeout(r, 500));
}
if (!ready) {
  console.error(`[e2e] Server auf Port ${PORT} kam nicht hoch.`);
  stopServer();
  process.exit(1);
}

// 4. Playwright
const t0 = Date.now();
const pw = spawnSync(node, [bin("@playwright/test/cli.js"), "test", ...pwArgs], {
  stdio: "inherit",
  cwd: root,
  env: { ...process.env, E2E_PORT: PORT, E2E_ADMIN_EMAIL: ADMIN },
});
stopServer();
log(`Playwright fertig nach ${((Date.now() - t0) / 1000).toFixed(0)} s, Exit ${pw.status}. Server und Worker beendet.`);
process.exit(pw.status ?? 1);
