#!/usr/bin/env node
// Skill ansehen: Entwicklungsserver des aktuellen Worktrees starten, per
// Dev-Login anmelden, Seiten in drei Breiten fotografieren und den Server
// samt Kindprozessen beenden — auch bei Fehlern. Aufruf siehe SKILL.md.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

import { Run, killTree, portInUse, readEnvFile, requireFrom, worktreeRoot } from "../_gemeinsam/ablauf.mjs";
import { checkPagePath, checkPort, imageName, parseArgs } from "../_gemeinsam/logik.mjs";

const WIDTHS = [390, 900, 1440];
const OUT_DIR = ".agent-bilder";

function fail(/** @type {string} */ msg) {
  console.log(`FEHLER  ${msg}`);
  process.exit(1);
}

const args = parseArgs(process.argv.slice(2), { options: ["--als"] });
if ("error" in args) fail(args.error ?? "");
const pages = args.positional;
if (pages.length === 0) fail("Aufruf: ansehen.mjs <pfad…> [--als admin|<E-Mail>]");
for (const p of pages) if (!checkPagePath(p)) fail(`Ungültiger Seitenpfad ${p} (muss mit / beginnen).`);

const root = await worktreeRoot(process.cwd());
const dotenv = readEnvFile(path.join(root, ".env"));
const port = checkPort(dotenv.PORT ?? "");
if (port === null) fail(`Kein gültiger PORT in ${path.join(root, ".env")}.`);
const als = args.options["--als"] ?? "admin";
const email = als === "admin" ? dotenv.INITIAL_ADMIN_EMAIL : als;
if (!email || !/^[^\s@]+@[^\s@]+$/.test(email)) fail(`Keine Anmelde-Adresse (INITIAL_ADMIN_EMAIL in .env oder --als <E-Mail>).`);
if (await portInUse(/** @type {number} */ (port))) fail(`Port ${port} ist schon belegt — läuft noch ein Server dieses Worktrees?`);

const base = `http://localhost:${port}`;
const run = new Run(root, `ansehen ${pages.join(" ")}`);
const outDir = path.join(root, OUT_DIR);
mkdirSync(outDir, { recursive: true });

/** @type {import("node:child_process").ChildProcess | null} */
let server = null;
let stopped = false;
function stopServer() {
  if (stopped || !server) return;
  stopped = true;
  killTree(server.pid);
}
// Der Server darf den Lauf nie überleben: auch bei Abbruch und Ausnahmen.
process.on("exit", stopServer);
for (const sig of /** @type {const} */ (["SIGINT", "SIGTERM", "SIGHUP"])) {
  process.on(sig, () => {
    stopServer();
    process.exit(130);
  });
}

/** @type {string[]} */
const images = [];
/** @type {import("@playwright/test").Browser | null} */
let browser = null;
try {
  const started = await run.task(`Server auf Port ${port}`, async () => {
    // Werte der .env ausdrücklich setzen: Variablen der aufrufenden Shell
    // (etwa DATABASE_URL) sollen nicht gewinnen.
    const env = { ...process.env, ...dotenv, NODE_ENV: "development", PORT: String(port), ENABLE_DEV_LOGIN: "true" };
    run.write(`\n--- Server: tsx server.ts (in ${root})\n`);
    server = spawn(process.execPath, [path.join(root, "node_modules", "tsx", "dist", "cli.mjs"), "server.ts"], {
      cwd: root,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32",
    });
    let output = "";
    const onData = (/** @type {Buffer} */ d) => {
      run.write(d.toString("utf8"));
      output = (output + d.toString("utf8")).slice(-20_000);
    };
    server.stdout?.on("data", onData);
    server.stderr?.on("data", onData);
    const deadline = Date.now() + 240_000;
    while (Date.now() < deadline) {
      if (server.exitCode !== null) throw new Error(`Server beendet (Exit ${server.exitCode}).\n${output}`);
      const ok = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(5000) }).then(
        (r) => r.ok,
        () => false,
      );
      if (ok) return;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(`Healthcheck nach 240 s nicht erreichbar.\n${output}`);
  });
  if (!started.ok) throw new Error("abbruch");

  const { chromium } = requireFrom("@playwright/test", [root]);
  const login = await run.task(`Anmelden als ${als}`, async () => {
    browser = await chromium.launch();
    const ctx = await /** @type {import("@playwright/test").Browser} */ (browser).newContext({ locale: "de-DE", timezoneId: "Europe/Berlin" });
    const page = await ctx.newPage();
    // Erster Aufruf im Entwicklungsmodus übersetzt die Seite erst — großzügige Fristen.
    page.setDefaultTimeout(180_000);
    await page.goto(`${base}/login`);
    await page.getByLabel("Dev-Login (nur lokal)").fill(email);
    await page.getByRole("button", { name: "Anmelden" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login") || u.searchParams.has("error"));
    const u = new URL(page.url());
    if (u.pathname.startsWith("/login")) throw new Error(`Anmeldung abgelehnt (${u.search}).`);
    const state = await ctx.storageState();
    await ctx.close();
    return state;
  });
  if (!login.ok) throw new Error("abbruch");

  for (const p of pages) {
    await run.task(`Seite ${p}`, async () => {
      /** @type {string[]} */
      const notes = [];
      for (const width of WIDTHS) {
        const ctx = await /** @type {import("@playwright/test").Browser} */ (browser).newContext({
          storageState: login.value,
          viewport: { width, height: 900 },
          locale: "de-DE",
          timezoneId: "Europe/Berlin",
        });
        try {
          const page = await ctx.newPage();
          page.setDefaultTimeout(180_000);
          const target = new URL(p, base);
          if (target.origin !== base) throw new Error(`Fremde Adresse ${p}`);
          const res = await page.goto(target.toString());
          await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
          const file = path.join(outDir, imageName(p, width));
          await page.screenshot({ path: file, fullPage: true });
          images.push(file);
          const status = res?.status() ?? 0;
          if (new URL(page.url()).pathname.startsWith("/login")) throw new Error(`${width}px: nicht angemeldet (auf /login umgeleitet), Bild: ${file}`);
          if (status >= 400) throw new Error(`${width}px: HTTP ${status}, Bild: ${file}`);
          notes.push(String(status));
        } finally {
          await ctx.close();
        }
      }
      return notes;
    });
  }
} catch (err) {
  if (!(err instanceof Error && err.message === "abbruch")) {
    run.failed = true;
    console.log(`FEHLER  ${err instanceof Error ? err.message : String(err)}`);
  }
} finally {
  if (browser) await /** @type {import("@playwright/test").Browser} */ (browser).close().catch(() => {});
  await run.task("Server beenden", async () => {
    stopServer();
    for (let i = 0; i < 20 && (await portInUse(/** @type {number} */ (port))); i++) await new Promise((r) => setTimeout(r, 500));
    if (await portInUse(/** @type {number} */ (port))) throw new Error(`Port ${port} ist noch belegt.`);
  });
}

if (images.length > 0) console.log(`Bilder:\n${images.map((f) => `  ${f}`).join("\n")}`);
process.exit(run.failed ? 1 : 0);
