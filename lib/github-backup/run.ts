/**
 * Lauf der Sicherung nach GitHub im Worker (Job "github.backup").
 * Beschreibung: docs/komponenten/github-sicherung.md.
 *
 * Ablauf:
 *  1. Ziel laden; Akteur = die Person, die eingerichtet hat, mit ihren
 *     Rechten JETZT (lib/access, githubBackupRunActor). Hat sie das
 *     Verwaltungsrecht verloren: Fehler, nichts wird gesichert.
 *  2. Plan wie beim ZIP-Export (lib/export, nur Lesbares über
 *     readableWhere); Dateien über 100 MB auslassen (Grenze von GitHub),
 *     Gesamtgröße und Zahl begrenzen.
 *  3. GitHub-API: Repo vorhanden, PRIVAT, Token darf schreiben — sonst kein
 *     Push.
 *  4. Frisches Arbeitsverzeichnis DATA_DIR/github-sicherung/<ziel-id> (Name
 *     nur aus der Id). `git ls-remote` auf den Branch; weicht er vom zuletzt
 *     gepushten Commit ab, Abbruch (nichts überschreiben). Sonst flach holen.
 *  5. Inhalt als Blobs in das Repo schreiben (`hash-object --stdin`) und den
 *     Index VOLLSTÄNDIG aus dem Export aufbauen (`update-index --index-info`)
 *     — Pfade gehen nur als Daten an git, nie als Dateisystempfade. Damit
 *     verschwindet Gelöschtes aus dem Stand (bleibt im Verlauf).
 *  6. Nur bei geändertem Baum: Commit mit festem, neutralem Autor; Push OHNE
 *     Force (`<commit>:refs/heads/<branch>`). Ist GitHub inzwischen weiter,
 *     lehnt git ab → Fehler.
 *  7. Ergebnis am Ziel speichern, Ereignis „github.backup“, Arbeitsordner
 *     immer löschen.
 *
 * Das Token geht nur als `http.extraHeader` über die Umgebung an die
 * einzelnen git-Aufrufe (GIT_CONFIG_COUNT, wie beim Spiegel) und als
 * Kopfzeile an die API — nie in URL, Konfiguration oder Meldungen.
 */
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

import { githubBackupRunActor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { formatBytes } from "@/lib/content/storage";
import { openSecret } from "@/lib/crypto/secret-box";
import { dataPath } from "@/lib/data-dir";
import { AppError } from "@/lib/errors";
import { exportEntries, newArchiveStats } from "@/lib/export/entries";
import { buildExportPlan } from "@/lib/export/service";
import type { ExportPlan } from "@/lib/export/types";
import { GitError, runGit, spawnGit, type GitConfig } from "@/lib/git/exec";
import { isFullObjectId, isValidRefName } from "@/lib/git/validate";
import { prisma } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

import { checkGithubRepo, type GithubFetch } from "./api";
import { backupEndpoints, type BackupEndpoints, type GitRemote } from "./config";
import {
  BACKUP_AUTHOR,
  BACKUP_MAX_BYTES,
  BACKUP_MAX_ENTRIES,
  commitMessage,
  GITHUB_MAX_FILE_BYTES,
  gitAuthHeader,
  isBackupTargetId,
  redactToken,
  repoLabel,
  SKIPPED_KEEP,
  SKIPPED_LIST_PATH,
} from "./repo";
import { BACKUP_TOKEN_PURPOSE } from "./service";

export type BackupLimits = { maxFileBytes: number; maxBytes: number; maxEntries: number };

export type RunOptions = {
  signal?: AbortSignal;
  log?: (msg: string) => void;
  /** Nur für Tests: API-Basis und Git-Ziel (z. B. lokales Bare-Repo). */
  endpoints?: BackupEndpoints;
  /** Nur für Tests: HTTP-Aufruf der GitHub-API ersetzen. */
  fetchFn?: GithubFetch;
  limits?: Partial<BackupLimits>;
  now?: Date;
};

export type BackupOutcome =
  | { result: "pushed"; commit: string; skipped: string[] }
  | { result: "unchanged"; commit: string; skipped: string[] }
  | { result: "failed"; error: string }
  | { result: "skipped" };

/** Fehler mit Meldung für Anwender (ohne Token). */
class BackupError extends AppError {
  constructor(message: string) {
    super(message, 400);
  }
}

/** Arbeitsordner eines Laufs — nur aus der Ziel-Id gebildet. */
export function backupWorkDir(targetId: string): string {
  if (!isBackupTargetId(targetId)) throw new Error("Ungültige Ziel-Id.");
  return path.join(dataPath("github-sicherung"), targetId);
}

/** Dateien über der Grenze aus dem Plan nehmen (Verweise darauf bleiben App-Adressen). */
export function omitLargeFiles(plan: ExportPlan, maxFileBytes: number): { plan: ExportPlan; omitted: Array<{ path: string; size: number }> } {
  const omitted: Array<{ path: string; size: number }> = [];
  // Hatte nur eine ausgelassene Datei Stichworte, entfällt auch dateien.json.
  let dropped = 0;
  const places = plan.places.map((p) => {
    const keep = p.files.filter((f) => {
      if (f.size <= maxFileBytes) return true;
      omitted.push({ path: f.path, size: f.size });
      return false;
    });
    const filesJson = keep.some((f) => f.tags?.length) ? p.filesJson : null;
    if (p.filesJson && !filesJson) dropped++;
    return { ...p, files: keep, filesJson };
  });
  if (omitted.length === 0) return { plan, omitted };
  const bytes = omitted.reduce((n, f) => n + f.size, 0);
  return {
    plan: {
      ...plan,
      places,
      counts: { ...plan.counts, files: plan.counts.files - omitted.length },
      estimatedBytes: plan.estimatedBytes - bytes,
      entries: plan.entries - omitted.length - dropped + 1,
    },
    omitted,
  };
}

function omittedMarkdown(omitted: Array<{ path: string; size: number }>): string {
  return [
    "# Ausgelassene Dateien",
    "",
    "Diese Dateien sind größer als 100 MB und damit zu groß für GitHub. Sie liegen nur in Digital Brain.",
    "",
    ...omitted.map((f) => `- \`${f.path.replace(/`/g, "'")}\` (${formatBytes(f.size)})`),
    "",
  ].join("\n");
}

function limitText(plan: ExportPlan, limits: BackupLimits): string | null {
  if (plan.estimatedBytes > limits.maxBytes) {
    return `Die Sicherung wäre etwa ${formatBytes(plan.estimatedBytes)} groß (höchstens ${formatBytes(limits.maxBytes)} — Grenze von GitHub je Übertragung).${plan.scope === "project" ? " Sichere die Topics bitte einzeln." : ""}`;
  }
  if (plan.entries > limits.maxEntries) {
    return `Die Sicherung hätte ${plan.entries.toLocaleString("de-DE")} Dateien (höchstens ${limits.maxEntries.toLocaleString("de-DE")}).`;
  }
  return null;
}

/** Inhalt als Blob ins Repo schreiben (ein git-Prozess je Eintrag, Datenstrom über stdin). */
function hashObject(cwd: string, source: Readable, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawnGit(["hash-object", "-w", "--no-filters", "--stdin"], { cwd });
    let out = "";
    let err = "";
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      fn();
    };
    const kill = () => {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    };
    const timer = setTimeout(() => {
      kill();
      source.destroy();
      finish(() => reject(new BackupError("Zeitlimit beim Schreiben eines Inhalts überschritten.")));
    }, 10 * 60_000);
    const onAbort = () => {
      kill();
      source.destroy();
      finish(() => reject(new BackupError("Sicherung abgebrochen.")));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout!.on("data", (d: Buffer) => {
      if (out.length < 200) out += d.toString("utf8");
    });
    child.stderr!.on("data", (d: Buffer) => {
      if (err.length < 4000) err += d.toString("utf8");
    });
    child.stdin!.on("error", () => undefined);
    source.once("error", (e) => {
      kill();
      finish(() => reject(e));
    });
    child.once("error", (e) => {
      source.destroy();
      finish(() => reject(e));
    });
    child.once("close", (code) => {
      finish(() => {
        const oid = out.trim();
        if (code !== 0 || !isFullObjectId(oid)) reject(new GitError(`git hash-object fehlgeschlagen (${code}): ${err.trim().slice(0, 300)}`, code, err));
        else resolve(oid);
      });
    });
    source.pipe(child.stdin!);
  });
}

/** Meldungen von git in verständliche Sätze; alles ohne Token. */
function describeGitError(err: unknown, token: string | null): string {
  const raw = err instanceof GitError ? `${err.message}\n${err.stderr}` : err instanceof Error ? err.message : String(err);
  if (/non-fast-forward|\[rejected\]|fetch first|\(stale info\)|failed to update ref/i.test(raw)) {
    return "Auf GitHub hat sich der Branch während der Sicherung geändert — nichts überschrieben. Bitte erneut sichern.";
  }
  if (/Authentication failed|could not read Username|terminal prompts disabled|Permission to .* denied|Write access to repository not granted|returned error: 40[13]/i.test(raw)) {
    return "GitHub lehnt das Schreiben ab — bitte das Token prüfen (für dieses Repo „Contents: Read and write“).";
  }
  const firstLine = raw.split("\n").find((l) => l.trim()) ?? "unbekannter Fehler";
  return `Git: ${redactToken(firstLine, token).slice(0, 300)}`;
}

export async function runGithubBackup(targetId: string, opts: RunOptions = {}): Promise<BackupOutcome> {
  if (!isBackupTargetId(targetId)) return { result: "skipped" };
  const target = await prisma.githubBackupTarget.findUnique({ where: { id: targetId }, include: { project: { select: { archivedAt: true } }, topic: { select: { archivedAt: true } } } });
  if (!target) return { result: "skipped" };
  const log = opts.log ?? (() => undefined);
  // Archiviertes Projekt bzw. Topic (Ziel am Topic): Sicherung ruht — ein schon eingereihter Lauf endet ohne Push und ohne Fehler am Ziel.
  if (target.project.archivedAt || target.topic?.archivedAt) {
    log(target.project.archivedAt ? "Projekt archiviert — Sicherung ruht." : "Topic archiviert — Sicherung ruht.");
    return { result: "skipped" };
  }
  const place = { projectId: target.projectId, topicId: target.topicId };
  const ref = { owner: target.repoOwner, name: target.repoName };
  const label = repoLabel(ref);
  const endpoints = opts.endpoints ?? backupEndpoints();
  const limits: BackupLimits = {
    maxFileBytes: opts.limits?.maxFileBytes ?? GITHUB_MAX_FILE_BYTES,
    maxBytes: opts.limits?.maxBytes ?? BACKUP_MAX_BYTES,
    maxEntries: opts.limits?.maxEntries ?? BACKUP_MAX_ENTRIES,
  };
  const now = opts.now ?? new Date();
  const workDir = backupWorkDir(target.id);
  let token: string | null = null;
  // Nur den Lauf dieses Ziels (Repo/Branch) speichern — wurde es inzwischen geändert, nichts überschreiben.
  const sameTarget = { id: target.id, repoOwner: target.repoOwner, repoName: target.repoName, branch: target.branch };

  await publish("github.backup", { ...place, targetId: target.id, state: "running" }).catch(() => undefined);
  try {
    if (!isValidRefName(target.branch)) throw new BackupError("Ungültiger Branch-Name am Ziel.");
    const actor = await githubBackupRunActor(target.configuredById, place);
    const full = await buildExportPlan(actor, { projectId: place.projectId, topicId: place.topicId }, { now });
    const { plan, omitted } = omitLargeFiles(full, limits.maxFileBytes);
    const problem = limitText(plan, limits);
    if (problem) throw new BackupError(problem);

    try {
      token = openSecret(target.tokenEnc, BACKUP_TOKEN_PURPOSE);
    } catch {
      throw new BackupError("Das gespeicherte Token lässt sich nicht mehr lesen — bitte das Ziel mit neuem Token speichern.");
    }
    // Schutz „nur privat“: vor JEDEM Push.
    await checkGithubRepo(ref, token, { apiBase: endpoints.apiBase, fetchFn: opts.fetchFn });

    const remote: GitRemote = endpoints.remote(ref);
    const netConfig: GitConfig = [
      ["http.followRedirects", "false"],
      // Abbruch, wenn eine Minute lang weniger als 1 KB/s fließt.
      ["http.lowSpeedLimit", "1024"],
      ["http.lowSpeedTime", "60"],
      ["http.extraHeader", gitAuthHeader(token)],
    ];
    const net = { cwd: workDir, config: netConfig, allowProtocols: remote.protocol, signal: opts.signal };
    const local = { cwd: workDir, signal: opts.signal };

    await mkdir(path.dirname(workDir), { recursive: true });
    await rm(workDir, { recursive: true, force: true });
    await mkdir(workDir);
    await runGit(["init", "--quiet", "--template=", "--end-of-options", workDir], { signal: opts.signal });

    // Stand auf GitHub: Branch vorhanden? Weicht er vom zuletzt gepushten ab?
    const branchRef = `refs/heads/${target.branch}`;
    const ls = (await runGit(["ls-remote", "--refs", "--end-of-options", remote.url, branchRef], { ...net, timeoutMs: 120_000 })).stdout.toString("utf8");
    const remoteTip = ls.split("\n").map((l) => l.split("\t")).find((p) => p[1] === branchRef)?.[0] ?? null;
    const diverged = () =>
      new BackupError(
        `Der Branch ${target.branch} auf GitHub weicht vom letzten Stand der Sicherung ab (dort wurde etwas geändert) — nichts überschrieben. Änderungen dort zurücknehmen oder das Ziel entfernen und neu einrichten.`,
      );
    let tip: string | null = null;
    if (remoteTip) {
      if (!isFullObjectId(remoteTip)) throw new BackupError("Unerwartete Antwort von GitHub (Commit-Id).");
      if (target.lastCommit && remoteTip !== target.lastCommit) throw diverged();
      await runGit(["fetch", "--quiet", "--depth=1", "--no-tags", "--no-write-fetch-head", "--no-auto-gc", "--end-of-options", remote.url, `+${branchRef}:refs/remotes/ziel/${target.branch}`], {
        ...net,
        timeoutMs: 15 * 60_000,
      });
      tip = (await runGit(["rev-parse", "--verify", "--end-of-options", `refs/remotes/ziel/${target.branch}^{commit}`], local)).stdout.toString("utf8").trim();
      if (target.lastCommit && tip !== target.lastCommit) throw diverged();
    }

    // Stand vollständig aus dem Export aufbauen.
    const stats = newArchiveStats();
    const entries = exportEntries(plan, stats, { target: "git", omitted: omitted.length ? { count: omitted.length, listPath: SKIPPED_LIST_PATH } : undefined });
    const index: string[] = [];
    if (omitted.length) {
      const oid = await hashObject(workDir, Readable.from([Buffer.from(omittedMarkdown(omitted), "utf8")]), opts.signal);
      index.push(`100644 ${oid}\t${SKIPPED_LIST_PATH}`);
    }
    for (const entry of entries) {
      if (opts.signal?.aborted) throw new BackupError("Sicherung abgebrochen.");
      const oid = await hashObject(workDir, await entry.open(), opts.signal);
      index.push(`100644 ${oid}\t${entry.path}`);
    }
    await runGit(["update-index", "-z", "--add", "--index-info"], { ...local, input: index.map((l) => `${l}\0`).join("") });
    const tree = (await runGit(["write-tree"], local)).stdout.toString("utf8").trim();

    const skipped = omitted.map((f) => f.path);
    let commit: string;
    let changed = true;
    if (tip) {
      const tipTree = (await runGit(["rev-parse", "--verify", "--end-of-options", `${tip}^{tree}`], local)).stdout.toString("utf8").trim();
      changed = tipTree !== tree;
    }
    if (!changed && tip) {
      commit = tip;
    } else {
      const author = {
        GIT_AUTHOR_NAME: BACKUP_AUTHOR.name,
        GIT_AUTHOR_EMAIL: BACKUP_AUTHOR.email,
        GIT_COMMITTER_NAME: BACKUP_AUTHOR.name,
        GIT_COMMITTER_EMAIL: BACKUP_AUTHOR.email,
      };
      commit = (await runGit(["commit-tree", tree, ...(tip ? ["-p", tip] : []), "-F", "-"], { ...local, env: author, input: commitMessage(now) })).stdout.toString("utf8").trim();
      // Ohne Force: Ist GitHub inzwischen weiter, lehnt git den Push ab.
      await runGit(["push", "--porcelain", "--end-of-options", remote.url, `${commit}:${branchRef}`], { ...net, timeoutMs: 30 * 60_000 });
    }

    const updated = await prisma.githubBackupTarget.updateMany({
      where: sameTarget,
      data: {
        status: "OK",
        lastRunAt: new Date(),
        lastSuccessAt: new Date(),
        lastCommit: commit,
        lastChanged: changed,
        lastError: null,
        lastSkipped: skipped.slice(0, SKIPPED_KEEP),
        lastSkippedCount: skipped.length,
      },
    });
    await audit({
      actor: null,
      action: "github_backup.run",
      entityType: "GithubBackupTarget",
      entityId: target.id,
      projectId: place.projectId,
      topicId: place.topicId,
      details: { repo: label, ok: true, commit, changed, skipped: skipped.length, stale: updated.count === 0 },
    });
    log(`Sicherung ${target.id} nach ${label}: ${changed ? `Commit ${commit.slice(0, 10)}` : "keine Änderungen"}${skipped.length ? `, ${skipped.length} Datei(en) ausgelassen` : ""}`);
    return changed ? { result: "pushed", commit, skipped } : { result: "unchanged", commit, skipped };
  } catch (err) {
    const message = redactToken(err instanceof AppError ? err.message : describeGitError(err, token), token).slice(0, 500);
    await prisma.githubBackupTarget
      .updateMany({ where: sameTarget, data: { status: "FAILED", lastRunAt: new Date(), lastError: message } })
      .catch(() => undefined);
    await audit({
      actor: null,
      action: "github_backup.run",
      entityType: "GithubBackupTarget",
      entityId: target.id,
      projectId: place.projectId,
      topicId: place.topicId,
      details: { repo: label, ok: false, error: message },
    });
    log(`Sicherung ${target.id} nach ${label} fehlgeschlagen: ${message}`);
    return { result: "failed", error: message };
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    const ok = (await prisma.githubBackupTarget.findUnique({ where: { id: target.id }, select: { status: true } }).catch(() => null))?.status === "OK";
    await publish("github.backup", { ...place, targetId: target.id, state: "done", ok }).catch(() => undefined);
  }
}
