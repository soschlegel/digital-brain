#!/usr/bin/env node
// Skill paket-einrichten: Worktree ..\<repo>-<paket> mit Branch paket/<paket>
// von origin/aufbau, eigene .env (Datenbank, Port), Abhängigkeiten,
// Datenbank mit Migrationen und Admin. Aufruf siehe SKILL.md.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Run, git, listWorktrees, mainRepoRoot, npmCommand, portInUse, readEnvFile, withAdminDb, listDatabases, worktreeRoot } from "../_gemeinsam/ablauf.mjs";
import { buildPackageEnv, checkPackageName, checkPort, packageDatabaseName, parseArgs, parseEnv, portCandidates, worktreePathFor } from "../_gemeinsam/logik.mjs";

const SELF_DIR = path.dirname(fileURLToPath(import.meta.url));

function fail(/** @type {string} */ msg) {
  console.log(`FEHLER  ${msg}`);
  process.exit(1);
}

const args = parseArgs(process.argv.slice(2), { options: ["--port"] });
if ("error" in args) fail(args.error ?? "");
if (args.positional.length !== 1) fail("Aufruf: einrichten.mjs <paket> [--port N]");
const name = checkPackageName(args.positional[0]);
if (!name.ok) fail(name.error);
const paket = name.name;
let port = null;
if (args.options["--port"] !== undefined) {
  port = checkPort(args.options["--port"]);
  if (port === null) fail(`Ungültiger Port ${args.options["--port"]} (1024–65335).`);
}

const cwd = process.cwd();
const main = await mainRepoRoot(cwd);
const here = await worktreeRoot(cwd);
const wt = worktreePathFor(main, paket);
const branch = `paket/${paket}`;
const dbName = packageDatabaseName(paket);
const run = new Run(here, `paket-einrichten ${paket}`);

// Vorlage: .env des Hauptrepos, sonst .env.example.
const templateFile = existsSync(path.join(main, ".env")) ? path.join(main, ".env") : path.join(main, ".env.example");
const templateText = readFileSync(templateFile, "utf8");
const baseUrl = parseEnv(templateText).DATABASE_URL || "postgresql://digitalbrain:digitalbrain@localhost:5433/digitalbrain";
// pg kommt aus einem vorhandenen node_modules (eigener Checkout der Skills, Aufrufer, Hauptrepo).
const pgDirs = [path.resolve(SELF_DIR, "..", "..", ".."), here, main];

const pre = await run.task("Vorbedingungen", async () => {
  if (existsSync(wt)) throw new Error(`Verzeichnis ${wt} gibt es schon.`);
  const local = await git(["branch", "--list", branch], main);
  if (local !== "") throw new Error(`Branch ${branch} gibt es schon.`);
  const worktrees = await listWorktrees(main);
  // Ports der anderen Worktrees (laufen gerade vielleicht nicht).
  const used = new Set();
  for (const w of worktrees) {
    const env = readEnvFile(path.join(w.path, ".env"));
    for (const k of ["PORT", "E2E_PORT"]) if (env[k]) used.add(Number(env[k]));
  }
  if (port !== null) {
    if (used.has(port) || used.has(port + 200)) throw new Error(`Port ${port} oder ${port + 200} nutzt schon ein anderer Worktree.`);
    if ((await portInUse(port)) || (await portInUse(port + 200))) throw new Error(`Port ${port} oder ${port + 200} ist belegt.`);
  } else {
    for (const p of portCandidates(used)) {
      if (!(await portInUse(p)) && !(await portInUse(p + 200))) {
        port = p;
        break;
      }
    }
    if (port === null) throw new Error("Kein freier Port gefunden — mit --port angeben.");
  }
  const existing = await withAdminDb(baseUrl, pgDirs, listDatabases);
  const clash = /** @type {string[]} */ (existing).filter((n) => n === dbName || n.startsWith(`${dbName}_`));
  if (clash.length > 0) throw new Error(`Datenbank gibt es schon: ${clash.join(", ")}`);
});
if (!pre.ok) process.exit(1);
const p = /** @type {number} */ (port);

const steps = async () => {
  if (!(await run.step("git fetch", "git", ["fetch", "origin"], { cwd: main }))) return false;
  if (!(await run.step(`Worktree ${branch}`, "git", ["worktree", "add", "-b", branch, wt, "origin/aufbau"], { cwd: main }))) return false;

  const envText = buildPackageEnv(existsSync(path.join(main, ".env")) ? templateText : readFileSync(path.join(wt, ".env.example"), "utf8"), {
    paket,
    port: p,
    secret: randomBytes(32).toString("base64"),
  });
  const wrote = await run.task(".env schreiben", () => writeFileSync(path.join(wt, ".env"), envText, { flag: "wx" }));
  if (!wrote.ok) return false;
  // Kindprozesse bekommen die Werte ausdrücklich: Eine DATABASE_URL aus der
  // aufrufenden Shell gewänne sonst gegen die .env (prisma.config.ts).
  const env = { ...process.env, ...parseEnv(envText), PRISMA_HIDE_UPDATE_MESSAGE: "1" };

  const [node, npm] = npmCommand();
  if (!(await run.step("npm ci", node, [...npm, "ci", "--prefer-offline", "--no-audit", "--no-fund"], { cwd: wt, env }))) return false;
  if (!(await run.step("prisma generate", node, [path.join(wt, "node_modules", "prisma", "build", "index.js"), "generate"], { cwd: wt, env }))) return false;
  const created = await run.task(`Datenbank ${dbName} anlegen`, () =>
    // Name ist geprüft (checkPackageName); CREATE DATABASE kennt keine Parameter.
    withAdminDb(env.DATABASE_URL, [wt], (c) => c.query(`CREATE DATABASE "${dbName}"`)),
  );
  if (!created.ok) return false;
  if (!(await run.step("db:deploy", node, [...npm, "run", "db:deploy"], { cwd: wt, env }))) return false;
  if (!(await run.step("db:seed", node, [...npm, "run", "db:seed"], { cwd: wt, env }))) return false;
  return true;
};

const ok = await steps();
if (!ok) {
  console.log(`Abgebrochen. Aufräumen: node ${path.join(SELF_DIR, "..", "paket-abschliessen", "abschliessen.mjs")} ${paket} --verwerfen`);
  process.exit(1);
}
console.log(`Pfad:      ${wt}`);
console.log(`Branch:    ${branch}`);
console.log(`Datenbank: ${dbName} (Tests: ${packageDatabaseName(paket, "test")}, E2E: ${packageDatabaseName(paket, "e2e")})`);
console.log(`Port:      ${p} (E2E: ${p + 200})`);
