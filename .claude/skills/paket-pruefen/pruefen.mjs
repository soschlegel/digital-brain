#!/usr/bin/env node
// Skill paket-pruefen: Typprüfung, Lint und Vitest im aktuellen Worktree,
// streng nacheinander (AGENTS.md, „Prüfungen“). Kein E2E. Aufruf siehe SKILL.md.
import { existsSync } from "node:fs";
import path from "node:path";

import { Run, npmCommand, worktreeRoot } from "../_gemeinsam/ablauf.mjs";
import { checkTestPath, parseArgs } from "../_gemeinsam/logik.mjs";

function fail(/** @type {string} */ msg) {
  console.log(`FEHLER  ${msg}`);
  process.exit(1);
}

const args = parseArgs(process.argv.slice(2), { options: ["--nur"] });
if ("error" in args) fail(args.error ?? "");
if (args.positional.length > 0) fail("Aufruf: pruefen.mjs [--nur <tests/pfad>]");

const root = await worktreeRoot(process.cwd());
/** @type {string | null} */
let only = null;
if (args.options["--nur"] !== undefined) {
  only = checkTestPath(args.options["--nur"]);
  if (only === null) fail(`--nur erwartet einen Pfad unter tests/ ohne "..": ${args.options["--nur"]}`);
  if (!existsSync(path.join(root, ...only.split("/")))) fail(`${only} gibt es nicht.`);
}
if (!existsSync(path.join(root, "node_modules"))) fail("node_modules fehlt — erst einrichten (npm ci).");

const run = new Run(root, `paket-pruefen${only ? ` --nur ${only}` : ""}`);
const [node, npm] = npmCommand();
const env = { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: "1" };

// Ohne erzeugten Prisma-Client scheitert die Typprüfung an fehlenden Modulen.
if (!existsSync(path.join(root, "lib", "generated", "prisma"))) {
  await run.step("prisma generate", node, [path.join(root, "node_modules", "prisma", "build", "index.js"), "generate"], { cwd: root, env });
}
await run.step("typecheck", node, [...npm, "run", "typecheck"], { cwd: root, env });
await run.step("lint", node, [...npm, "run", "lint"], { cwd: root, env });
await run.step(
  only ? `vitest ${only}` : "vitest",
  node,
  [path.join(root, "node_modules", "vitest", "vitest.mjs"), "run", "--maxWorkers=4", ...(only ? [only] : [])],
  { cwd: root, env },
);
process.exit(run.failed ? 1 : 0);
