// Reine Logik der Agenten-Skills unter .claude/skills/ — ohne Seiteneffekte,
// damit sie ohne Git, Datenbank und Prozesse testbar ist
// (tests/agent-skills.test.ts). Die Skripte der Skills rufen sie auf.
import path from "node:path";

/** Paketnamen: kurz, klein, ohne Trenner — sie landen in Pfad, Branch und Datenbankname. */
export const PACKAGE_NAME = /^[a-z][a-z0-9]{1,20}$/;

// Diese Namen ergäben Datenbanken oder Branches, die schon anderen Zwecken
// dienen (digitalbrain_e2e, digitalbrain_test, Branches main/aufbau).
const RESERVED_NAMES = new Set(["e2e", "test", "main", "aufbau"]);

/**
 * @param {unknown} name
 * @returns {{ ok: true, name: string } | { ok: false, error: string }}
 */
export function checkPackageName(name) {
  if (typeof name !== "string" || !PACKAGE_NAME.test(name)) {
    return { ok: false, error: `Ungültiger Paketname "${String(name)}" — erlaubt: ${PACKAGE_NAME.source}` };
  }
  if (RESERVED_NAMES.has(name)) return { ok: false, error: `Paketname "${name}" ist reserviert.` };
  return { ok: true, name };
}

// Diese Datenbanken löscht kein Skill, egal was übergeben wird.
const PROTECTED_DATABASES = new Set(["digitalbrain", "digitalbrain_e2e", "digitalbrain_test", "postgres", "template0", "template1"]);
// Nur Datenbanken nach dem Muster eines Pakets kommen überhaupt in Frage.
const PACKAGE_DATABASE = /^digitalbrain_[a-z][a-z0-9]{1,20}(_[a-z0-9_]+)?$/;

/** @param {string} name */
export function isProtectedDatabase(name) {
  return PROTECTED_DATABASES.has(name) || !PACKAGE_DATABASE.test(name);
}

/** @param {string} paket @param {string} [suffix] */
export function packageDatabaseName(paket, suffix) {
  return suffix ? `digitalbrain_${paket}_${suffix}` : `digitalbrain_${paket}`;
}

/**
 * Datenbanken eines Pakets: `digitalbrain_<paket>` und `digitalbrain_<paket>_*`.
 * Paketnamen enthalten keinen Unterstrich, deshalb kann `digitalbrain_mcp_x`
 * nur zum Paket `mcp` gehören, `digitalbrain_mcpbinaer` dagegen nicht.
 * @param {string} paket @param {string[]} existing
 */
export function databasesToDrop(paket, existing) {
  if (!checkPackageName(paket).ok) return [];
  const own = packageDatabaseName(paket);
  return existing.filter((n) => (n === own || n.startsWith(`${own}_`)) && !isProtectedDatabase(n)).sort();
}

/**
 * Liest eine .env-Datei (KEY=wert, optional in "…" oder '…').
 * @param {string} text
 * @returns {Record<string, string>}
 */
export function parseEnv(text) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(raw);
    if (!m) continue;
    let v = m[2].trim();
    const q = v[0];
    if ((q === '"' || q === "'") && v.lastIndexOf(q) > 0) v = v.slice(1, v.lastIndexOf(q));
    else v = v.replace(/\s+#.*$/, "");
    out[m[1]] = v;
  }
  return out;
}

const SECRET_PLACEHOLDERS = new Set(["", "bitte-ersetzen"]);

/**
 * Schreibt die .env eines Pakets aus einer Vorlage: eigene Datenbanken,
 * eigener Port, passende Adresse; alle übrigen Zeilen bleiben unverändert.
 * @param {string} sourceText Inhalt der Vorlage (.env des Hauptrepos oder .env.example)
 * @param {{ paket: string, port: number, secret: string }} opts
 */
export function buildPackageEnv(sourceText, { paket, port, secret }) {
  const src = parseEnv(sourceText);
  const base = new URL(src.DATABASE_URL || "postgresql://digitalbrain:digitalbrain@localhost:5433/digitalbrain");
  const withDb = (/** @type {string} */ name) => {
    const u = new URL(base);
    u.pathname = `/${name}`;
    return u.toString();
  };
  /** @type {Record<string, string>} */
  const values = {
    DATABASE_URL: withDb(packageDatabaseName(paket)),
    PORT: String(port),
    AUTH_URL: `http://localhost:${port}`,
    ENABLE_DEV_LOGIN: "true",
    TEST_DATABASE_URL: withDb(packageDatabaseName(paket, "test")),
    E2E_DATABASE_NAME: packageDatabaseName(paket, "e2e"),
    E2E_PORT: String(port + 200),
  };
  if (SECRET_PLACEHOLDERS.has(src.AUTH_SECRET ?? "")) values.AUTH_SECRET = secret;

  const done = new Set();
  const lines = sourceText.split(/\r?\n/).map((line) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (!m || !(m[1] in values)) return line;
    done.add(m[1]);
    return `${m[1]}="${values[m[1]]}"`;
  });
  const missing = Object.keys(values).filter((k) => !done.has(k));
  if (missing.length > 0) {
    while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
    lines.push("", `# Paket ${paket} (Skill paket-einrichten)`, ...missing.map((k) => `${k}="${values[k]}"`));
  }
  return `${lines.join("\n").replace(/\n*$/, "")}\n`;
}

/** @param {unknown} value Portangabe; E2E_PORT = Port + 200 muss ebenfalls gültig sein. */
export function checkPort(value) {
  const n = typeof value === "string" && /^\d{4,5}$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 1024 && n + 200 <= 65535 ? n : null;
}

/**
 * Freie Ports in Zehnerschritten ab 3010; der Port und sein E2E-Port
 * (+200) dürfen nicht belegt sein. 3000/3200 gehören dem Hauptrepo.
 * @param {Iterable<number>} used
 */
export function portCandidates(used) {
  const taken = new Set([3000, 3200, ...used]);
  const out = [];
  for (let p = 3010; p < 3200; p += 10) if (!taken.has(p) && !taken.has(p + 200)) out.push(p);
  return out;
}

/** @param {string} mainRoot @param {string} paket */
export function worktreePathFor(mainRoot, paket) {
  return path.join(path.dirname(mainRoot), `${path.basename(mainRoot)}-${paket}`);
}

/** @param {string} p @param {boolean} windows */
function normPath(p, windows) {
  const s = windows ? p.replace(/\//g, "\\").toLowerCase() : p;
  return s.replace(/[\\/]+$/, "");
}

/**
 * Darf dieser Worktree entfernt werden? Nie das Hauptrepo (oder ein
 * Verzeichnis darüber), nie die Branches main/aufbau.
 * @param {{ mainRoot: string, worktreePath: string, branch: string | null, windows?: boolean }} o
 * @returns {string | null} Grund für die Ablehnung oder null
 */
export function refuseRemoval({ mainRoot, worktreePath, branch, windows = process.platform === "win32" }) {
  const main = normPath(path.resolve(mainRoot), windows);
  const wt = normPath(path.resolve(worktreePath), windows);
  const sep = windows ? "\\" : "/";
  if (wt === main || main.startsWith(`${wt}${sep}`)) return "Das ist das Hauptrepo (oder liegt darüber).";
  if (branch !== null && !/^paket\/[a-z][a-z0-9]{1,20}$/.test(branch)) return `Branch ${branch} ist kein Paket-Branch.`;
  return null;
}

/**
 * Kommt das Verzeichnis als ganzer Pfad in der Kommandozeile vor?
 * `…\digital-brain` darf nicht auf `…\digital-brain-skills` passen.
 * @param {string} commandLine @param {string} dir @param {boolean} windows
 */
export function commandLineReferences(commandLine, dir, windows) {
  const hay = windows ? commandLine.replace(/\//g, "\\").toLowerCase() : commandLine;
  const needle = normPath(dir, windows);
  if (needle.length < 4) return false;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) {
    const before = i === 0 ? "" : hay[i - 1];
    const after = hay[i + needle.length] ?? "";
    if (/[A-Za-z0-9_.-]/.test(before)) continue;
    if (after === "" || /[\\/"' ]/.test(after)) return true;
  }
  return false;
}

/**
 * @typedef {{ pid: number, ppid: number, name: string, commandLine: string }} ProcessInfo
 */

/** PID und alle Vorfahren (z. B. die Shell, aus der das Skript läuft). @param {ProcessInfo[]} list @param {number} pid */
export function ancestorPids(list, pid) {
  const byPid = new Map(list.map((p) => [p.pid, p]));
  const out = new Set([pid]);
  for (let cur = byPid.get(pid); cur && !out.has(cur.ppid) && cur.ppid > 0; cur = byPid.get(cur.ppid)) out.add(cur.ppid);
  return out;
}

/**
 * Prozesse, die eindeutig zum Worktree gehören: Ihre Kommandozeile nennt
 * den Worktree-Pfad. Das Skript selbst und seine Vorfahren nie.
 * @param {ProcessInfo[]} list @param {string} dir
 * @param {{ selfPid: number, windows?: boolean }} o
 */
export function selectProcesses(list, dir, { selfPid, windows = process.platform === "win32" }) {
  const keep = ancestorPids(list, selfPid);
  return list.filter((p) => !keep.has(p.pid) && typeof p.commandLine === "string" && commandLineReferences(p.commandLine, dir, windows));
}

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g;

/** Zeilen ohne Farbcodes; bei Fortschrittsanzeigen (\r) zählt nur der letzte Stand. @param {string} text */
export function cleanLines(text) {
  return text.split("\n").map((l) => {
    const parts = l.replace(/\r$/, "").split("\r");
    return parts[parts.length - 1].replace(ANSI, "").trimEnd();
  });
}

const NOISE = [
  /^\s*$/,
  /^> /, // npm-Kopfzeilen „> digital-brain@0.1.0 typecheck“
  /^npm (notice|info|http|timing)\b/i,
  /^\s*✓ /, // bestandene Tests (vitest)
  /^\s*[↓·] /, // übersprungene Tests
];

/** @param {string} line */
export function isNoise(line) {
  return NOISE.some((r) => r.test(line));
}

/**
 * Die letzten relevanten Zeilen einer Ausgabe — mehr kommt bei einem Fehler
 * nicht in den Kontext, der Rest steht im Log.
 * @param {string} text @param {number} [max]
 */
export function excerpt(text, max = 30) {
  return cleanLines(text).filter((l) => !isNoise(l)).slice(-max);
}

/**
 * Einfache Argumente: Schalter (`--trocken`), Optionen mit Wert (`--port 3040`
 * oder `--port=3040`), Rest positionell. Unbekanntes ist ein Fehler.
 * @param {string[]} argv @param {{ flags?: string[], options?: string[] }} spec
 * @returns {{ positional: string[], flags: Set<string>, options: Record<string, string> } | { error: string }}
 */
export function parseArgs(argv, { flags = [], options = [] }) {
  /** @type {string[]} */
  const positional = [];
  const set = new Set();
  /** @type {Record<string, string>} */
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      positional.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const key = eq === -1 ? a : a.slice(0, eq);
    if (flags.includes(key) && eq === -1) set.add(key);
    else if (options.includes(key)) {
      const v = eq === -1 ? argv[++i] : a.slice(eq + 1);
      if (v === undefined || v === "") return { error: `${key} braucht einen Wert.` };
      opts[key] = v;
    } else return { error: `Unbekannte Option ${a}` };
  }
  return { positional, flags: set, options: opts };
}

/**
 * Testpfad für `--nur`: relativ, unter tests/, ohne `..`.
 * @param {string} p @returns {string | null} Pfad mit / oder null
 */
export function checkTestPath(p) {
  const s = p.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!/^tests(\/[A-Za-z0-9_.-]+)*\/?$/.test(s)) return null;
  if (s.split("/").some((seg) => seg === ".." || seg === ".")) return null;
  return s;
}

/**
 * Seitenpfad für `ansehen`: beginnt mit genau einem /, keine fremde Adresse.
 * @param {string} p
 */
export function checkPagePath(p) {
  if (p.length > 300 || !/^\/(?![/\\])[A-Za-z0-9\-._~/%?=&+#]*$/.test(p)) return false;
  return !p.split(/[?#]/)[0].split("/").some((seg) => seg === ".." || seg === ".");
}

/** Dateiname des Bildes: `verwaltung-benutzer_390.png`, Startseite `start_390.png`. @param {string} p @param {number} width */
export function imageName(p, width) {
  const slug = p.replace(/^\//, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return `${slug || "start"}_${width}.png`;
}

/** Dauer für die Statuszeile. @param {number} ms */
export function formatDuration(ms) {
  return ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}
