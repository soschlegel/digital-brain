/**
 * Git-Operationen auf EINEM Bare-Repo — ohne Rechteprüfung. Aufrufer sind
 * die Dienste in service.ts (mit Akteur), der Smart-HTTP-Zugang, der
 * Spiegel-Job und die Indexierung. Alle Eingaben sind hier bereits geprüft
 * oder werden geprüft (validate.ts); jede Revision geht nach
 * `--end-of-options`, jeder Pfad nach `--` bzw. als `<commit>:<pfad>` mit
 * voller Commit-Id vorne.
 */
import { access, rm } from "node:fs/promises";

import { looksBinary } from "@/lib/rag/extract";

import { gitText, runGit, spawnGit } from "./exec";
import { assertRefName, isFullObjectId, isValidRefName, normalizeRepoPath } from "./validate";

export type GitDir = string;

// ---------------------------------------------------------------------------
// Anlegen / Löschen / HEAD
// ---------------------------------------------------------------------------

/** Legt ein leeres Bare-Repo an (ohne Vorlagen, also ohne Beispiel-Hooks). */
export async function initBareRepo(gitDir: GitDir, defaultBranch: string): Promise<void> {
  assertRefName(defaultBranch, "Standard-Branch");
  await runGit(["init", "--bare", "--quiet", "--template=", `--initial-branch=${defaultBranch}`, "--", gitDir], { cwd: undefined });
  // Für jeden Aufruf außerdem per Umgebung gesetzt (exec.ts); hier zusätzlich,
  // damit das Repo auch außerhalb der App sicher konfiguriert ist.
  await runGit(["config", "receive.fsckObjects", "true"], { gitDir });
  await runGit(["config", "http.getanyfile", "false"], { gitDir });
}

export async function repoExists(gitDir: GitDir): Promise<boolean> {
  try {
    await access(`${gitDir}/HEAD`);
    return true;
  } catch {
    return false;
  }
}

export async function removeRepoDir(gitDir: GitDir): Promise<void> {
  await rm(gitDir, { recursive: true, force: true, maxRetries: 3 });
}

/** Aktueller Branch von HEAD (ohne `refs/heads/`) oder null. */
export async function headBranch(gitDir: GitDir): Promise<string | null> {
  const r = await runGit(["symbolic-ref", "--quiet", "HEAD"], { gitDir, okCodes: [0, 1, 128] });
  const ref = r.stdout.toString("utf8").trim();
  return r.code === 0 && ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : null;
}

export async function setHeadBranch(gitDir: GitDir, branch: string): Promise<void> {
  assertRefName(branch, "Branch-Name");
  await runGit(["symbolic-ref", "HEAD", `refs/heads/${branch}`], { gitDir });
}

// ---------------------------------------------------------------------------
// Refs und Revisionen
// ---------------------------------------------------------------------------

export type GitRef = {
  /** Kurzname, z. B. `main` oder `v1.0`. */
  name: string;
  kind: "branch" | "tag";
  /** Commit, auf den der Ref (ggf. über ein Tag-Objekt) zeigt. */
  commit: string;
  /** Unix-Zeit (s) des Commits bzw. Tags. */
  date: number | null;
};

export async function listRefs(gitDir: GitDir): Promise<GitRef[]> {
  const out = await gitText(
    ["for-each-ref", "--format=%(refname)%00%(objectname)%00%(*objectname)%00%(creatordate:unix)", "--sort=refname", "refs/heads", "refs/tags"],
    { gitDir, maxOutputBytes: 8 * 1024 * 1024 },
  );
  const refs: GitRef[] = [];
  for (const line of out.split("\n")) {
    if (!line) continue;
    const [refname, oid, peeled, date] = line.split("\0");
    const kind = refname.startsWith("refs/heads/") ? "branch" : refname.startsWith("refs/tags/") ? "tag" : null;
    if (!kind) continue;
    const name = refname.slice(kind === "branch" ? 11 : 10);
    refs.push({ name, kind, commit: peeled || oid, date: date ? Number(date) : null });
  }
  return refs;
}

/**
 * Löst eine geprüfte Revision (Commit-Id oder kurzer Ref-Name) zu einer
 * vollen Commit-Id auf; null, wenn es sie nicht gibt. Branches haben
 * Vorrang vor Tags gleichen Namens.
 */
export async function resolveCommit(gitDir: GitDir, rev: string): Promise<string | null> {
  const candidates = isValidRefName(rev) ? [`refs/heads/${rev}`, `refs/tags/${rev}`] : [];
  if (/^[0-9a-f]{4,64}$/.test(rev)) candidates.push(rev);
  for (const c of candidates) {
    const r = await runGit(["rev-parse", "--verify", "--quiet", "--end-of-options", `${c}^{commit}`], { gitDir, okCodes: [0, 1, 128] });
    const oid = r.stdout.toString("utf8").trim();
    if (r.code === 0 && isFullObjectId(oid)) return oid;
  }
  return null;
}

/** Hat das Repo überhaupt einen Commit (irgendeinen Branch)? */
export async function isEmptyRepo(gitDir: GitDir): Promise<boolean> {
  const out = await gitText(["for-each-ref", "--count=1", "--format=%(refname)", "refs/heads"], { gitDir });
  return out.trim() === "";
}

// ---------------------------------------------------------------------------
// Bäume und Dateien
// ---------------------------------------------------------------------------

export type TreeEntry = {
  name: string;
  /** Pfad ab Repo-Wurzel. */
  path: string;
  type: "tree" | "blob" | "commit";
  mode: string;
  oid: string;
  /** Nur Blobs: Größe in Bytes. */
  size: number | null;
};

function parseLsTree(out: string, base: string): TreeEntry[] {
  const entries: TreeEntry[] = [];
  for (const rec of out.split("\0")) {
    if (!rec) continue;
    const tab = rec.indexOf("\t");
    if (tab < 0) continue;
    const [mode, type, oid, size] = rec.slice(0, tab).split(/\s+/);
    const p = rec.slice(tab + 1);
    if (type !== "tree" && type !== "blob" && type !== "commit") continue;
    const full = base ? `${base}/${p}` : p;
    entries.push({ name: full.slice(full.lastIndexOf("/") + 1), path: full, type, mode, oid, size: size && size !== "-" ? Number(size) : null });
  }
  return entries;
}

function assertCommitId(commit: string) {
  if (!isFullObjectId(commit)) throw new Error("Commit-Id erwartet.");
}

/**
 * Eintrag zu einem Pfad im Commit (Datei, Ordner, Submodul) oder null.
 * Pfad "" = Wurzel (immer ein Baum).
 */
export async function statPath(gitDir: GitDir, commit: string, rawPath: string): Promise<TreeEntry | null> {
  assertCommitId(commit);
  const p = normalizeRepoPath(rawPath);
  if (!p) return { name: "", path: "", type: "tree", mode: "040000", oid: commit, size: null };
  const out = await gitText(["ls-tree", "-z", "-l", "--full-tree", "--end-of-options", commit, "--", p], { gitDir });
  const entry = parseLsTree(out, "").find((e) => e.path === p);
  return entry ?? null;
}

/** Ordnerinhalt (eine Ebene), Ordner zuerst, dann nach Name. */
export async function listTree(gitDir: GitDir, commit: string, rawPath: string): Promise<TreeEntry[]> {
  assertCommitId(commit);
  const p = normalizeRepoPath(rawPath);
  const treeish = p ? `${commit}:${p}` : commit;
  const out = await gitText(["ls-tree", "-z", "-l", "--end-of-options", treeish], { gitDir, maxOutputBytes: 16 * 1024 * 1024 });
  return parseLsTree(out, p).sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "tree" ? -1 : b.type === "tree" ? 1 : a.name.localeCompare(b.name)));
}

/** Alle Dateien eines Commits (rekursiv), für die Indexierung. */
export async function listAllFiles(gitDir: GitDir, commit: string, opts: { maxOutputBytes?: number } = {}): Promise<TreeEntry[]> {
  assertCommitId(commit);
  const out = await gitText(["ls-tree", "-r", "-z", "-l", "--full-tree", "--end-of-options", commit], {
    gitDir,
    maxOutputBytes: opts.maxOutputBytes ?? 64 * 1024 * 1024,
    timeoutMs: 120_000,
  });
  return parseLsTree(out, "");
}

export type BlobContent = {
  /** Gelesene Bytes (höchstens maxBytes). */
  data: Buffer;
  size: number;
  truncated: boolean;
  binary: boolean;
};

/** Liest einen Blob (bis maxBytes) und erkennt Binärinhalt. */
export async function readBlob(gitDir: GitDir, oid: string, maxBytes: number): Promise<BlobContent> {
  if (!isFullObjectId(oid)) throw new Error("Objekt-Id erwartet.");
  const size = Number((await gitText(["cat-file", "-s", "--end-of-options", oid], { gitDir })).trim());
  const r = await runGit(["cat-file", "blob", "--end-of-options", oid], { gitDir, maxOutputBytes: Math.max(1, maxBytes), truncate: true });
  return { data: r.stdout, size, truncated: r.truncated || r.stdout.length < size, binary: looksBinary(r.stdout) };
}

/**
 * Liest viele Blobs in einem Prozess (`cat-file --batch`). Nur für Blobs,
 * deren Größe vorher bekannt und begrenzt ist (ls-tree -l).
 */
export async function readBlobsBatch(gitDir: GitDir, oids: readonly string[], opts: { timeoutMs?: number } = {}): Promise<Map<string, Buffer>> {
  const result = new Map<string, Buffer>();
  if (oids.length === 0) return result;
  for (const o of oids) if (!isFullObjectId(o)) throw new Error("Objekt-Id erwartet.");
  const child = spawnGit(["cat-file", "--batch"], { gitDir });
  return new Promise((resolve, reject) => {
    let buf: Buffer = Buffer.alloc(0);
    let index = 0;
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), opts.timeoutMs ?? 120_000);
    child.stderr!.on("data", (d: Buffer) => (stderr += d.toString("utf8").slice(0, 2000)));
    child.stdout!.on("data", (d: Buffer) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      for (;;) {
        const nl = buf.indexOf(0x0a);
        if (nl < 0) return;
        const header = buf.subarray(0, nl).toString("utf8");
        const parts = header.split(" ");
        if (parts[1] === "missing") {
          buf = buf.subarray(nl + 1);
          index++;
          continue;
        }
        const size = Number(parts[2]);
        if (buf.length < nl + 1 + size + 1) return;
        result.set(parts[0], Buffer.from(buf.subarray(nl + 1, nl + 1 + size)));
        buf = buf.subarray(nl + 1 + size + 1);
        index++;
      }
    });
    child.stdin!.on("error", () => undefined);
    child.stdin!.end(oids.join("\n") + "\n");
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`git cat-file --batch fehlgeschlagen (${code}): ${stderr.trim()}`));
      else if (index < oids.length && result.size === 0 && oids.length > 0) reject(new Error("git cat-file --batch: unvollständige Ausgabe."));
      else resolve(result);
    });
  });
}

// ---------------------------------------------------------------------------
// Verlauf und Commits
// ---------------------------------------------------------------------------

export type CommitInfo = {
  oid: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorDate: Date;
  committerName: string;
  committerDate: Date;
  /** Erste Zeile der Nachricht. */
  subject: string;
  /** Rest der Nachricht (ohne Betreffzeile). */
  body: string;
};

const LOG_FORMAT = ["%H", "%P", "%an", "%ae", "%at", "%cn", "%ct", "%s", "%b"].join("%x00");
const LOG_FIELDS = 9;

function parseLog(out: string): CommitInfo[] {
  const parts = out.split("\0");
  const commits: CommitInfo[] = [];
  for (let i = 0; i + LOG_FIELDS - 1 < parts.length; i += LOG_FIELDS) {
    // Zwischen Datensätzen steht (durch -z) ein weiteres NUL; git setzt am
    // Anfang des folgenden Datensatzes außerdem einen Zeilenumbruch.
    const f = parts.slice(i, i + LOG_FIELDS);
    const oid = f[0].replace(/^\n/, "");
    if (!isFullObjectId(oid)) continue;
    commits.push({
      oid,
      parents: f[1] ? f[1].split(" ").filter(Boolean) : [],
      authorName: f[2],
      authorEmail: f[3],
      authorDate: new Date(Number(f[4]) * 1000),
      committerName: f[5],
      committerDate: new Date(Number(f[6]) * 1000),
      subject: f[7],
      body: f[8].replace(/\n+$/, ""),
    });
  }
  return commits;
}

/** Verlauf ab `commit` (optional nur Commits, die `path` ändern). */
export async function log(gitDir: GitDir, commit: string, opts: { path?: string; skip?: number; limit: number }): Promise<CommitInfo[]> {
  assertCommitId(commit);
  const p = opts.path ? normalizeRepoPath(opts.path) : "";
  const args = ["log", "-z", `--format=${LOG_FORMAT}`, `--skip=${Math.max(0, Math.floor(opts.skip ?? 0))}`, `--max-count=${Math.max(1, Math.floor(opts.limit))}`, "--end-of-options", commit, "--"];
  if (p) args.push(p);
  return parseLog(await gitText(args, { gitDir, maxOutputBytes: 16 * 1024 * 1024 }));
}

export async function readCommit(gitDir: GitDir, commit: string): Promise<CommitInfo | null> {
  assertCommitId(commit);
  const list = await log(gitDir, commit, { limit: 1 });
  return list[0] ?? null;
}

export type ChangedFile = {
  /** A (neu), M (geändert), D (gelöscht), R (umbenannt), C (kopiert), T (Typ). */
  status: string;
  path: string;
  oldPath?: string;
  additions: number | null;
  deletions: number | null;
  binary: boolean;
};

export type FilePatch = { path: string; oldPath?: string; patch: string; binary: boolean };

export type CommitDiff = {
  files: ChangedFile[];
  /** Diff je Datei (in Reihenfolge von `files`, ggf. gekürzt). */
  patches: FilePatch[];
  /** Diff wurde wegen der Größe oder Dateizahl gekürzt. */
  truncated: boolean;
};

/** Optionen und Revisionen für diff-tree: mit Elternteil zwei Commits, sonst `--root` (vor --end-of-options). */
function diffBase(commit: string, parent: string | undefined): { opts: string[]; revs: string[] } {
  return parent ? { opts: [], revs: [parent, commit] } : { opts: ["--root"], revs: [commit] };
}

/** Geänderte Dateien und Diff eines Commits gegen den ersten Elternteil. */
export async function commitDiff(
  gitDir: GitDir,
  commit: string,
  parent: string | undefined,
  opts: { maxFiles: number; maxPatchBytes: number },
): Promise<CommitDiff> {
  assertCommitId(commit);
  if (parent) assertCommitId(parent);
  const base = diffBase(commit, parent);
  const common = ["-r", "-M", "--no-commit-id", "--no-ext-diff", "--no-textconv", ...base.opts];

  const status = await gitText(["diff-tree", "-z", ...common, "--name-status", "--end-of-options", ...base.revs], { gitDir, maxOutputBytes: 8 * 1024 * 1024 });
  const files: ChangedFile[] = [];
  const s = status.split("\0");
  for (let i = 0; i < s.length; ) {
    const code = s[i];
    if (!code) {
      i++;
      continue;
    }
    if (code.startsWith("R") || code.startsWith("C")) {
      files.push({ status: code[0], oldPath: s[i + 1], path: s[i + 2], additions: null, deletions: null, binary: false });
      i += 3;
    } else {
      files.push({ status: code[0], path: s[i + 1], additions: null, deletions: null, binary: false });
      i += 2;
    }
  }

  const numstat = await gitText(["diff-tree", "-z", ...common, "--numstat", "--end-of-options", ...base.revs], { gitDir, maxOutputBytes: 8 * 1024 * 1024 });
  const n = numstat.split("\0");
  const byPath = new Map(files.map((f) => [f.path, f]));
  for (let i = 0; i < n.length; ) {
    const rec = n[i];
    if (!rec) {
      i++;
      continue;
    }
    const [add, del, p] = rec.split("\t");
    let path = p;
    if (p === "") {
      path = n[i + 2];
      i += 3;
    } else {
      i += 1;
    }
    const f = byPath.get(path);
    if (!f) continue;
    if (add === "-") f.binary = true;
    else {
      f.additions = Number(add);
      f.deletions = Number(del);
    }
  }

  const shown = files.slice(0, opts.maxFiles);
  const patchRun = await runGit(["diff-tree", "-p", ...common, "--no-color", "--end-of-options", ...base.revs], {
    gitDir,
    maxOutputBytes: opts.maxPatchBytes,
    truncate: true,
  });
  const patches = splitPatch(patchRun.stdout.toString("utf8")).slice(0, opts.maxFiles);
  return { files, patches, truncated: patchRun.truncated || shown.length < files.length };
}

/** Teilt einen Unified-Diff an den `diff --git`-Zeilen in Dateien auf. */
export function splitPatch(text: string): FilePatch[] {
  const out: FilePatch[] = [];
  const lines = text.split("\n");
  let current: { header: string; lines: string[] } | null = null;
  const flush = () => {
    if (!current) return;
    const body = current.lines.join("\n");
    const pathFrom = /^\+\+\+ b\/(.*)$/m.exec(body)?.[1] ?? /^rename to (.*)$/m.exec(body)?.[1];
    const oldFrom = /^--- a\/(.*)$/m.exec(body)?.[1] ?? /^rename from (.*)$/m.exec(body)?.[1];
    const m = /^diff --git a\/(.*) b\/(.*)$/.exec(current.header);
    const path = pathFrom ?? m?.[2] ?? oldFrom ?? "";
    const oldPath = oldFrom && oldFrom !== path ? oldFrom : undefined;
    out.push({ path, oldPath, patch: body, binary: /^Binary files /m.test(body) });
    current = null;
  };
  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      flush();
      current = { header: line, lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  flush();
  return out;
}

/** Ist `ancestor` Vorfahr von `commit`? */
export async function isAncestor(gitDir: GitDir, ancestor: string, commit: string): Promise<boolean> {
  assertCommitId(ancestor);
  assertCommitId(commit);
  const r = await runGit(["merge-base", "--is-ancestor", "--end-of-options", ancestor, commit], { gitDir, okCodes: [0, 1, 128] });
  return r.code === 0;
}

/** Pfade, die sich zwischen zwei Commits geändert haben (für inkrementelle Indexierung). */
export async function changedPaths(gitDir: GitDir, from: string, to: string): Promise<Set<string>> {
  assertCommitId(from);
  assertCommitId(to);
  const out = await gitText(["diff-tree", "-r", "-z", "--no-renames", "--name-only", "--no-commit-id", "--end-of-options", from, to], {
    gitDir,
    maxOutputBytes: 32 * 1024 * 1024,
    timeoutMs: 120_000,
  });
  return new Set(out.split("\0").filter(Boolean));
}

/** Gibt es das Objekt (z. B. nach einem Force-Push)? */
export async function hasObject(gitDir: GitDir, oid: string): Promise<boolean> {
  if (!isFullObjectId(oid)) return false;
  const r = await runGit(["cat-file", "-e", "--end-of-options", `${oid}^{commit}`], { gitDir, okCodes: [0, 1, 128] });
  return r.code === 0;
}
