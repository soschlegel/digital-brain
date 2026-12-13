// Seiteneffekte der Agenten-Skills: Schritte ausführen und protokollieren,
// Git, Prozesse, Datenbank. Externe Programme nur mit Argumentlisten
// (execFile/spawn ohne Shell). Reine Logik steht in logik.mjs.
import { execFile, spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { connect } from "node:net";
import path from "node:path";

import { excerpt, formatDuration, parseEnv } from "./logik.mjs";

export const WINDOWS = process.platform === "win32";

/**
 * Ein Lauf: je Schritt eine Zeile auf der Konsole, alles Ausführliche ins
 * Log. Bei einem Fehler nur der Ausschnitt plus Pfad zum Log.
 */
export class Run {
  /** @param {string} logDir @param {string} title */
  constructor(logDir, title) {
    this.logPath = path.join(logDir, ".agent-run.log");
    this.failed = false;
    this.write(`\n===== ${new Date().toISOString()} ${title} =====\n`);
  }

  /** @param {string} text */
  write(text) {
    try {
      appendFileSync(this.logPath, text);
    } catch {
      // Ohne Log geht es weiter; der Ausschnitt kommt trotzdem.
    }
  }

  /** @param {boolean} ok @param {string} label @param {number} ms @param {string} [detail] @param {string} [output] */
  report(ok, label, ms, detail, output) {
    const extra = detail ? `, ${detail}` : "";
    console.log(`${ok ? "ok    " : "FEHLER"}  ${label} (${formatDuration(ms)}${extra})`);
    if (!ok) {
      this.failed = true;
      const lines = excerpt(output ?? "");
      if (lines.length > 0) console.log(lines.map((l) => `    | ${l}`).join("\n"));
      console.log(`    Log: ${this.logPath}`);
    }
  }

  /**
   * Externes Programm als Schritt.
   * @param {string} label @param {string} cmd @param {string[]} args
   * @param {{ cwd: string, env?: NodeJS.ProcessEnv, timeoutMs?: number }} o
   */
  step(label, cmd, args, { cwd, env = process.env, timeoutMs = 30 * 60_000 }) {
    this.write(`\n--- ${label}: ${[cmd, ...args].join(" ")} (in ${cwd})\n`);
    const t0 = Date.now();
    return new Promise((resolve) => {
      let tail = "";
      const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: !WINDOWS });
      const onData = (/** @type {Buffer} */ d) => {
        const s = d.toString("utf8");
        this.write(s);
        // Nur das Ende behalten: Für den Ausschnitt reicht es.
        tail = (tail + s).slice(-200_000);
      };
      child.stdout.on("data", onData);
      child.stderr.on("data", onData);
      const timer = setTimeout(() => {
        tail += `\n[Abbruch nach ${formatDuration(timeoutMs)}]\n`;
        killTree(child.pid);
      }, timeoutMs);
      child.on("error", (err) => {
        tail += `\n${err.message}\n`;
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        const ok = code === 0;
        this.report(ok, label, Date.now() - t0, ok ? undefined : `Exit ${code ?? "?"}`, tail);
        resolve(ok);
      });
    });
  }

  /**
   * Schritt im eigenen Prozess. Ein Fehler (throw) wird zur FEHLER-Zeile.
   * @template T @param {string} label @param {() => Promise<T> | T} fn
   * @returns {Promise<{ ok: true, value: T } | { ok: false }>}
   */
  async task(label, fn) {
    const t0 = Date.now();
    try {
      const value = await fn();
      this.write(`--- ${label}: ok\n`);
      this.report(true, label, Date.now() - t0);
      return { ok: true, value };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.write(`--- ${label}: ${err instanceof Error && err.stack ? err.stack : msg}\n`);
      this.report(false, label, Date.now() - t0, undefined, msg);
      return { ok: false };
    }
  }
}

/** Beendet einen Prozess samt Kindprozessen (synchron, auch im exit-Handler nutzbar). @param {number | undefined} pid */
export function killTree(pid) {
  if (!pid) return;
  if (WINDOWS) {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  } else {
    try {
      // Kindprozesse laufen in eigener Prozessgruppe (detached) — die ganze Gruppe beenden.
      process.kill(-pid, "SIGKILL");
    } catch {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // schon beendet
      }
    }
  }
}

/** @param {string} cmd @param {string[]} args @param {{ cwd?: string, maxBuffer?: number }} [o] @returns {Promise<string>} */
export function exec(cmd, args, o = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd: o.cwd, maxBuffer: o.maxBuffer ?? 16 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} ${args.join(" ")}: ${String(stderr || err.message).trim()}`));
      else resolve(String(stdout));
    });
  });
}

/** @param {string[]} args @param {string} cwd */
export async function git(args, cwd) {
  return (await exec("git", args, { cwd })).trim();
}

/** Wurzel des Worktrees, in dem das Skript aufgerufen wurde. @param {string} cwd */
export async function worktreeRoot(cwd) {
  return path.resolve(await git(["rev-parse", "--show-toplevel"], cwd));
}

/** Hauptrepo (das mit dem eigentlichen .git-Ordner), auch aus einem Worktree heraus. @param {string} cwd */
export async function mainRepoRoot(cwd) {
  const common = path.resolve(cwd, await git(["rev-parse", "--path-format=absolute", "--git-common-dir"], cwd));
  if (path.basename(common) !== ".git") throw new Error(`Unerwartetes Git-Verzeichnis: ${common}`);
  return path.dirname(common);
}

/** @param {string} mainRoot @returns {Promise<{ path: string, branch: string | null }[]>} */
export async function listWorktrees(mainRoot) {
  const out = await git(["worktree", "list", "--porcelain"], mainRoot);
  /** @type {{ path: string, branch: string | null }[]} */
  const list = [];
  for (const block of out.split(/\r?\n\r?\n/)) {
    const wt = /^worktree (.+)$/m.exec(block);
    if (!wt) continue;
    const br = /^branch refs\/heads\/(.+)$/m.exec(block);
    list.push({ path: path.resolve(wt[1]), branch: br ? br[1] : null });
  }
  return list;
}

/** @param {string} a @param {string} b */
export function samePath(a, b) {
  const n = (/** @type {string} */ p) => (WINDOWS ? path.resolve(p).toLowerCase() : path.resolve(p));
  return n(a) === n(b);
}

/** @param {string} file @returns {Record<string, string>} */
export function readEnvFile(file) {
  return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
}

/**
 * npm ohne Shell starten: npm-cli.js mit dem laufenden Node (npm.cmd ließe
 * sich unter Windows nur über eine Shell aufrufen).
 * @returns {[string, string[]]}
 */
export function npmCommand() {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"),
    path.join(path.dirname(process.execPath), "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
  ];
  const cli = candidates.find((c) => c && /npm-cli\.js$/.test(c) && existsSync(c));
  if (!cli) throw new Error("npm-cli.js nicht gefunden.");
  return [process.execPath, [cli]];
}

/**
 * Ein Paket aus node_modules eines der Verzeichnisse laden (das erste, das es hat).
 * @param {string} name @param {string[]} dirs
 */
export function requireFrom(name, dirs) {
  for (const dir of dirs) {
    try {
      return createRequire(path.join(dir, "package.json"))(name);
    } catch {
      // nächstes Verzeichnis
    }
  }
  throw new Error(`${name} nicht gefunden (node_modules fehlt?) in: ${dirs.join(", ")}`);
}

/**
 * Datenbank-Verwaltung über die Datenbank `postgres` desselben Servers.
 * @param {string} databaseUrl @param {string[]} dirs @param {(c: import("pg").Client) => Promise<unknown>} fn
 */
export async function withAdminDb(databaseUrl, dirs, fn) {
  const pg = requireFrom("pg", dirs);
  const u = new URL(databaseUrl);
  u.pathname = "/postgres";
  const client = new pg.Client({ connectionString: u.toString() });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** @param {import("pg").Client} client @returns {Promise<string[]>} */
export async function listDatabases(client) {
  const r = await client.query("SELECT datname FROM pg_database WHERE NOT datistemplate ORDER BY datname");
  return r.rows.map((/** @type {{ datname: string }} */ row) => row.datname);
}

/** @param {number} port @returns {Promise<boolean>} */
export function portInUse(port) {
  const probe = (/** @type {string} */ host) =>
    new Promise((resolve) => {
      const s = connect({ host, port });
      const done = (/** @type {boolean} */ v) => {
        s.destroy();
        resolve(v);
      };
      s.setTimeout(1000, () => done(false));
      s.once("connect", () => done(true));
      s.once("error", () => done(false));
    });
  return Promise.all([probe("127.0.0.1"), probe("::1")]).then((r) => r.some(Boolean));
}

/** @returns {Promise<import("./logik.mjs").ProcessInfo[]>} */
export async function listProcesses() {
  if (WINDOWS) {
    const out = await exec(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress"],
      { maxBuffer: 128 * 1024 * 1024 },
    );
    const raw = JSON.parse(out);
    return (Array.isArray(raw) ? raw : [raw]).map((/** @type {Record<string, unknown>} */ p) => ({
      pid: Number(p.ProcessId),
      ppid: Number(p.ParentProcessId),
      name: String(p.Name ?? ""),
      commandLine: String(p.CommandLine ?? ""),
    }));
  }
  const out = await exec("ps", ["-eo", "pid=,ppid=,args="]);
  return out
    .split("\n")
    .map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l))
    .filter((m) => m !== null)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), name: m[3].split(" ")[0], commandLine: m[3] }));
}
