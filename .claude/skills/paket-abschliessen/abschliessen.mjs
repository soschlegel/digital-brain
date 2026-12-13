#!/usr/bin/env node
// Skill paket-abschliessen: Prozesse des Paket-Worktrees beenden, Worktree,
// Branch paket/<paket> und Datenbanken digitalbrain_<paket>[_*] entfernen.
// Sicherungen in logik.mjs (refuseRemoval, databasesToDrop, selectProcesses)
// und hier (nicht übernommene Commits, offene Änderungen). Aufruf siehe SKILL.md.
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Run, git, killTree, listDatabases, listProcesses, listWorktrees, mainRepoRoot, readEnvFile, samePath, withAdminDb, worktreeRoot } from "../_gemeinsam/ablauf.mjs";
import { checkPackageName, databasesToDrop, isProtectedDatabase, parseArgs, refuseRemoval, selectProcesses, worktreePathFor } from "../_gemeinsam/logik.mjs";

const SELF_DIR = path.dirname(fileURLToPath(import.meta.url));

function fail(/** @type {string} */ msg) {
  console.log(`FEHLER  ${msg}`);
  process.exit(1);
}

const args = parseArgs(process.argv.slice(2), { flags: ["--verwerfen", "--trocken"] });
if ("error" in args) fail(args.error ?? "");
if (args.positional.length !== 1) fail("Aufruf: abschliessen.mjs <paket> [--trocken] [--verwerfen]");
const name = checkPackageName(args.positional[0]);
if (!name.ok) fail(name.error);
const paket = name.name;
const discard = args.flags.has("--verwerfen");
const dry = args.flags.has("--trocken");

const cwd = process.cwd();
const main = await mainRepoRoot(cwd);
const here = await worktreeRoot(cwd);
const branch = `paket/${paket}`;
const worktrees = await listWorktrees(main);
const registered = worktrees.find((w) => w.branch === branch);
const expected = worktreePathFor(main, paket);
const wt = registered ? registered.path : expected;

const refusal = refuseRemoval({ mainRoot: main, worktreePath: wt, branch }) ?? refuseRemoval({ mainRoot: main, worktreePath: expected, branch });
if (refusal) fail(refusal);
if (samePath(here, wt)) fail(`Aufruf aus dem Worktree ${wt} selbst — aus dem Hauptrepo oder einem anderen Worktree aufrufen.`);
// Ein übrig gebliebenes Verzeichnis nur entfernen, wenn kein anderer Branch dort eingetragen ist.
const foreign = worktrees.find((w) => samePath(w.path, expected) && w.branch !== branch);
if (foreign) fail(`${expected} ist als Worktree von ${foreign.branch ?? "(ohne Branch)"} eingetragen — nicht angefasst.`);

const run = new Run(here, `paket-abschliessen ${paket}${dry ? " --trocken" : ""}${discard ? " --verwerfen" : ""}`);
const branchExists = (await git(["branch", "--list", branch], main)) !== "";
const wtExists = existsSync(wt);

// --- Prüfen: Arbeit, die verloren ginge ---
const checked = await run.task("Prüfen", async () => {
  await git(["fetch", "origin", "aufbau"], main).catch(() => run.write("git fetch fehlgeschlagen — Vergleich mit dem letzten bekannten origin/aufbau.\n"));
  const problems = [];
  const refs = [];
  if (branchExists) refs.push(branch);
  if (registered && wtExists) refs.push(await git(["rev-parse", "HEAD"], wt));
  for (const ref of refs) {
    // Commits, die weder in aufbau noch in origin/aufbau stecken.
    const extra = await git(["rev-list", "--oneline", ref, "--not", "aufbau", "origin/aufbau"], main);
    if (extra) problems.push(`Commits nicht in aufbau:\n${extra}`);
  }
  if (registered && wtExists) {
    // Bilder des Skills „ansehen“ sind keine Arbeit (in älteren Ständen noch nicht in .gitignore).
    const dirty = (await git(["status", "--porcelain"], wt))
      .split("\n")
      .filter((l) => l.trim() !== "" && l.trim() !== "?? .agent-bilder/")
      .join("\n");
    if (dirty) problems.push(`Nicht eingecheckte Änderungen:\n${dirty}`);
  }
  if (problems.length > 0 && !discard) throw new Error(`${[...new Set(problems)].join("\n")}\nNur mit --verwerfen fortsetzen.`);
  if (problems.length > 0) run.write(`Verworfen (--verwerfen):\n${problems.join("\n")}\n`);
});
if (!checked.ok) process.exit(1);

// --- Plan ---
const procs = selectProcesses(await listProcesses(), wt, { selfPid: process.pid });
// Verbindungsdaten: .env des Worktrees, sonst Hauptrepo, sonst Vorlage.
const dbUrl =
  readEnvFile(path.join(wt, ".env")).DATABASE_URL ||
  readEnvFile(path.join(main, ".env")).DATABASE_URL ||
  readEnvFile(path.join(main, ".env.example")).DATABASE_URL;
const pgDirs = [path.resolve(SELF_DIR, "..", "..", ".."), here, main];
const dbs = await run.task("Datenbanken suchen", () => withAdminDb(dbUrl, pgDirs, listDatabases));
if (!dbs.ok) process.exit(1);
const drop = databasesToDrop(paket, /** @type {string[]} */ (dbs.value));

const short = (/** @type {string} */ s) => (s.length > 110 ? `${s.slice(0, 107)}…` : s);
console.log(`${dry ? "Würde" : "Wird"} entfernen:`);
console.log(`  Prozesse:    ${procs.length === 0 ? "keine" : ""}`);
for (const p of procs) console.log(`    PID ${p.pid} ${p.name}: ${short(p.commandLine)}`);
console.log(`  Worktree:    ${wtExists || registered ? wt : "keiner"}`);
console.log(`  Branch:      ${branchExists ? branch : "keiner"}`);
console.log(`  Datenbanken: ${drop.length > 0 ? drop.join(", ") : "keine"}`);
if (dry) process.exit(0);

// --- Ausführen ---
if (procs.length > 0) {
  await run.task(`${procs.length} Prozess(e) beenden`, async () => {
    for (const p of procs) killTree(p.pid);
    await new Promise((r) => setTimeout(r, 1000));
    const left = selectProcesses(await listProcesses(), wt, { selfPid: process.pid });
    if (left.length > 0) throw new Error(`Noch aktiv: ${left.map((p) => p.pid).join(", ")}`);
  });
}
if (drop.length > 0) {
  await run.task(`Datenbanken löschen (${drop.length})`, () =>
    withAdminDb(dbUrl, pgDirs, async (c) => {
      for (const db of drop) {
        // Zweite Sicherung direkt vor dem Löschen.
        if (isProtectedDatabase(db) || !(db === `digitalbrain_${paket}` || db.startsWith(`digitalbrain_${paket}_`))) throw new Error(`${db} ist geschützt.`);
        await c.query(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`);
      }
    }),
  );
}
if (registered || wtExists) {
  await run.task("Worktree entfernen", async () => {
    if (registered) await git(["worktree", "remove", "--force", wt], main).catch((e) => run.write(`${e.message}\n`));
    // Reste (z. B. von gesperrten Dateien unter node_modules) und ein nicht mehr eingetragenes Verzeichnis.
    if (existsSync(wt)) rmSync(wt, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    await git(["worktree", "prune"], main);
    if (existsSync(wt)) throw new Error(`${wt} ließ sich nicht ganz löschen.`);
  });
}
if (branchExists) await run.task(`Branch ${branch} löschen`, () => git(["branch", "-D", branch], main));
process.exit(run.failed ? 1 : 0);
