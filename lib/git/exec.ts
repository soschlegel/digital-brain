/**
 * Zentraler Aufruf von `git` — die EINZIGE Stelle, die git startet.
 *
 * - Ausschließlich `spawn` mit Argumentliste, nie eine Shell.
 * - Feste Umgebung: nichts aus der Umgebung des Prozesses außer PATH und den
 *   unter Windows nötigen Systemvariablen. Kein Einfluss von System- oder
 *   Nutzer-Konfiguration (`GIT_CONFIG_NOSYSTEM`, eigenes leeres
 *   `GIT_CONFIG_GLOBAL`, neutrales `HOME`), keine Rückfragen
 *   (`GIT_TERMINAL_PROMPT=0`), keine Transportprotokolle außer ausdrücklich
 *   freigegebenen (`GIT_ALLOW_PROTOCOL`).
 * - Hooks laufen nie: `core.hooksPath` zeigt auf ein leeres Verzeichnis
 *   (Kommandozeilen-Ebene, überstimmt jede Repo-Konfiguration).
 * - Zeitlimit und Ausgabelimit je Aufruf.
 *
 * Konfigurationswerte für einen Aufruf gehen über `GIT_CONFIG_COUNT`/
 * `GIT_CONFIG_KEY_n`/`GIT_CONFIG_VALUE_n` (git ≥ 2.31) statt `-c`: so stehen
 * sie (z. B. ein Authorization-Header) nicht in der Prozessliste.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export class GitError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly stderr: string,
  ) {
    super(message);
    this.name = "GitError";
  }
}

/** Zeit- oder Ausgabelimit überschritten. */
export class GitLimitError extends GitError {}

type Sandbox = { dir: string; home: string; globalConfig: string; hooksDir: string };
let sandbox: Sandbox | null = null;

/**
 * Eigenes Verzeichnis je Prozess (mkdtemp: zufälliger Name, nur für uns
 * angelegt — ein vorab von Dritten angelegtes Verzeichnis kann nicht
 * untergeschoben werden). Enthält die globale Konfiguration und ein leeres
 * Hook-Verzeichnis.
 */
function getSandbox(): Sandbox {
  if (sandbox) return sandbox;
  const dir = mkdtempSync(path.join(tmpdir(), "digital-brain-git-"));
  const home = path.join(dir, "home");
  const hooksDir = path.join(dir, "no-hooks");
  mkdirSync(home, { recursive: true });
  mkdirSync(hooksDir, { recursive: true });
  const globalConfig = path.join(dir, "gitconfig");
  // safe.directory wirkt nur aus geschützter Konfiguration (global/System/
  // Kommandozeile). Die Repos liegen ohnehin im Besitz des App-Benutzers;
  // "*" verhindert nur Fehlalarme bei abweichendem Besitz (Windows, Mounts).
  writeFileSync(
    globalConfig,
    [
      "[safe]",
      "\tdirectory = *",
      "[core]",
      `\thooksPath = ${hooksDir.replace(/\\/g, "/")}`,
      "[protocol]",
      "\tallow = never",
      "[http]",
      "\tfollowRedirects = false",
      "[receive]",
      "\tfsckObjects = true",
      // Altlasten echter Repos nur als Warnung (sonst scheitert der Import alter Historie).
      "[receive \"fsck\"]",
      "\tzeroPaddedFilemode = warn",
      "\tbadTimezone = warn",
      "\tmissingSpaceBeforeDate = warn",
      "[gc]",
      "\tautoDetach = false",
      "",
    ].join("\n"),
  );
  sandbox = { dir, home, globalConfig, hooksDir };
  return sandbox;
}

/** Unter Windows braucht git einige Systemvariablen; sonst nichts übernehmen. */
const PASS_THROUGH = ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "windir", "SystemDrive", "SYSTEMDRIVE", "TEMP", "TMP", "TMPDIR", "PATHEXT"];

export type GitConfig = ReadonlyArray<readonly [key: string, value: string]>;

export function gitEnv(opts: { config?: GitConfig; allowProtocols?: string; extra?: Record<string, string> } = {}): NodeJS.ProcessEnv {
  const sb = getSandbox();
  const env: Record<string, string | undefined> = {};
  for (const k of PASS_THROUGH) if (process.env[k] !== undefined) env[k] = process.env[k];
  Object.assign(env, {
    HOME: sb.home,
    XDG_CONFIG_HOME: sb.home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: sb.globalConfig,
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_PROTOCOL_FROM_USER: "0",
    // Pfade nach `--` sind wörtlich gemeint, keine Muster (`*`, `:(…)`).
    GIT_LITERAL_PATHSPECS: "1",
    // Nur ausdrücklich freigegebene Transporte (Spiegel: https).
    GIT_ALLOW_PROTOCOL: opts.allowProtocols ?? "none",
    LC_ALL: "C",
    LANG: "C",
  });
  const config: Array<readonly [string, string]> = [
    ["core.hooksPath", sb.hooksDir.replace(/\\/g, "/")],
    ["core.quotePath", "false"],
    ...(opts.config ?? []),
  ];
  env.GIT_CONFIG_COUNT = String(config.length);
  config.forEach(([k, v], i) => {
    env[`GIT_CONFIG_KEY_${i}`] = k;
    env[`GIT_CONFIG_VALUE_${i}`] = v;
  });
  Object.assign(env, opts.extra ?? {});
  return env as NodeJS.ProcessEnv;
}

export type GitSpawnOptions = {
  /** Bare-Repo (nur aus der Datenbank-Id gebildet, siehe paths.ts). */
  gitDir?: string;
  cwd?: string;
  config?: GitConfig;
  allowProtocols?: string;
  /** Zusätzliche Umgebung (z. B. CGI-Variablen für http-backend). */
  env?: Record<string, string>;
};

const GIT_BIN = "git";

/** Startet git (für Datenströme: http-backend, cat-file --batch). */
export function spawnGit(args: readonly string[], opts: GitSpawnOptions = {}): ChildProcess {
  const full = opts.gitDir ? [`--git-dir=${opts.gitDir}`, ...args] : [...args];
  return spawn(GIT_BIN, full, {
    cwd: opts.cwd ?? opts.gitDir ?? getSandbox().home,
    env: gitEnv({ config: opts.config, allowProtocols: opts.allowProtocols, extra: opts.env }),
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

export type GitRunOptions = GitSpawnOptions & {
  input?: string | Buffer;
  /** Standard 60 s. */
  timeoutMs?: number;
  /** Standard 32 MB. */
  maxOutputBytes?: number;
  /** Bei Überschreitung abschneiden statt Fehler (Ergebnis `truncated`). */
  truncate?: boolean;
  /** Exit-Codes, die kein Fehler sind (Standard: nur 0). */
  okCodes?: readonly number[];
  signal?: AbortSignal;
};

export type GitResult = { stdout: Buffer; stderr: string; code: number; truncated: boolean };

const MAX_STDERR = 64 * 1024;

/** Führt git aus und sammelt die Ausgabe (mit Zeit- und Größenlimit). */
export function runGit(args: readonly string[], opts: GitRunOptions = {}): Promise<GitResult> {
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const maxOut = opts.maxOutputBytes ?? 32 * 1024 * 1024;
  const okCodes = opts.okCodes ?? [0];
  return new Promise<GitResult>((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawnGit(args, opts);
    } catch (err) {
      reject(err);
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = "";
    let truncated = false;
    let limitError: GitLimitError | null = null;
    let settled = false;

    const kill = () => {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    };
    const timer = setTimeout(() => {
      limitError = new GitLimitError(`git ${args[0] ?? ""}: Zeitlimit überschritten.`, null, stderr);
      kill();
    }, timeoutMs);
    const onAbort = () => {
      limitError = new GitLimitError(`git ${args[0] ?? ""}: abgebrochen.`, null, stderr);
      kill();
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout!.on("data", (d: Buffer) => {
      if (truncated || limitError) return;
      if (size + d.length > maxOut) {
        if (opts.truncate) {
          chunks.push(d.subarray(0, maxOut - size));
          size = maxOut;
          truncated = true;
        } else {
          limitError = new GitLimitError(`git ${args[0] ?? ""}: Ausgabe zu groß.`, null, stderr);
        }
        kill();
        return;
      }
      chunks.push(d);
      size += d.length;
    });
    child.stderr!.on("data", (d: Buffer) => {
      if (stderr.length < MAX_STDERR) stderr += d.toString("utf8");
    });
    child.stdin!.on("error", () => undefined); // Prozess endete vor dem Lesen der Eingabe
    if (opts.input !== undefined) child.stdin!.end(opts.input);
    else child.stdin!.end();

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      fn();
    };
    child.on("error", (err) => finish(() => reject(err)));
    child.on("close", (code) => {
      finish(() => {
        if (limitError) return reject(limitError);
        const stdout = Buffer.concat(chunks);
        if (truncated) return resolve({ stdout, stderr, code: code ?? -1, truncated });
        if (code === null || !okCodes.includes(code)) {
          return reject(new GitError(`git ${args[0] ?? ""} fehlgeschlagen (${code}): ${stderr.trim().slice(0, 500)}`, code, stderr));
        }
        resolve({ stdout, stderr, code, truncated: false });
      });
    });
  });
}

/** Ausgabe als Text (UTF-8). */
export async function gitText(args: readonly string[], opts: GitRunOptions = {}): Promise<string> {
  return (await runGit(args, opts)).stdout.toString("utf8");
}
