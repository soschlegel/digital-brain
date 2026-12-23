/**
 * Spiegel externer Repos: Abholen durch den Worker (Job "git.mirror.sync").
 *
 * Ablauf eines Laufs:
 *  1. Quelle prüfen (nur https, Host auflösen, nur öffentliche Adressen —
 *     mirror-url.ts) und die geprüften Adressen festnageln
 *     (`http.curloptResolve`), keine Weiterleitungen, nur Protokoll https.
 *  2. `git ls-remote --symref <url> HEAD` → Standard-Branch der Quelle.
 *  3. `git fetch --prune <url> +refs/heads/*:refs/heads/* +refs/tags/*:refs/tags/*`
 *     in das Bare-Repo (wirkt wie `clone --mirror` bzw. `remote update
 *     --prune`, speichert aber KEINE Remote-Konfiguration).
 *  4. HEAD/Standard-Branch nachziehen, Status speichern, bei neuem Stand
 *     Index-Job einstellen, Ereignis "git.synced".
 *
 * Das Token (verschlüsselt in der DB, secret-box "git.token") geht nur als
 * `http.extraHeader` über die Umgebung an genau diesen Aufruf — nie in die
 * URL, nie in `config` des Repos, nie in Meldungen (redactSecrets).
 *
 * Planung: Jeder Lauf stellt den nächsten ein (`runAt` = jetzt + Intervall,
 * dedupeKey `mirror:<id>`). „Jetzt abholen“ zieht einen geplanten Lauf vor.
 * Fehler werden am Repo gespeichert (`lastSyncError`), der Job selbst gilt
 * als erledigt — der nächste Intervall-Lauf versucht es erneut.
 */
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { positiveNumberFromEnv } from "@/lib/env-number";
import { enqueue, wakeIfDue } from "@/lib/jobs/queue";
import { openSecret } from "@/lib/crypto/secret-box";
import { prisma } from "@/lib/prisma";
import { requestIndex } from "@/lib/rag/indexing";
import { publish } from "@/lib/realtime/events";

import { gitText, runGit, type GitConfig } from "./exec";
import { curlResolveEntry, mirrorAllowsLocal, parseMirrorUrl, redactSecrets, resolvePublicAddresses } from "./mirror-url";
import { repoGitDir } from "./paths";
import { headBranch, initBareRepo, listRefs, repoExists, resolveCommit, setHeadBranch } from "./repo-git";
import { isValidRefName } from "./validate";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Spiegel abholen (lib/git/mirror.ts). */
    "git.mirror.sync": { repoId: string };
    /** Regelmäßig: Spiegel mit Intervall, aber ohne offenen Abruf, neu einplanen. */
    "git.mirror.ensure": Record<string, never>;
  }
}

declare module "@/lib/realtime/events" {
  interface RealtimeEvents {
    /** Spiegel abgeholt (ok) oder fehlgeschlagen. Mit Ort → erreicht Browser mit Leserecht. */
    "git.synced": { repoId: string; ok: boolean; projectId: string; topicId: string | null };
    /** Push in ein eigenes Repo angenommen. Mit Ort → erreicht Browser mit Leserecht. */
    "git.pushed": { repoId: string; projectId: string; topicId: string | null };
  }
}

export const TOKEN_PURPOSE = "git.token";

export function mirrorDedupeKey(repoId: string): string {
  return `mirror:${repoId}`;
}

/** Größte erlaubte Größe eines Spiegels (Objekte), Standard 2 GiB; leer = Standard. */
export function mirrorMaxBytes(env: Record<string, string | undefined> = process.env): number {
  return positiveNumberFromEnv(env.GIT_MIRROR_MAX_BYTES, 2 * 1024 ** 3);
}

/** Zeitlimit eines Abrufs, Standard 15 min; leer = Standard. */
export function mirrorTimeoutMs(env: Record<string, string | undefined> = process.env): number {
  return positiveNumberFromEnv(env.GIT_MIRROR_TIMEOUT_MS, 15 * 60_000);
}

/**
 * Stellt einen Abruf ein (Standard: sofort). Gibt es schon einen geplanten,
 * wird er höchstens vorgezogen.
 */
export async function scheduleMirrorSync(repoId: string, runAt: Date = new Date()): Promise<void> {
  const r = await enqueue("git.mirror.sync", { repoId }, { dedupeKey: mirrorDedupeKey(repoId), runAt, maxAttempts: 1 });
  if (r.deduplicated) {
    const moved = await prisma.job.updateMany({ where: { id: r.id, status: "PENDING", runAt: { gt: runAt } }, data: { runAt } });
    await wakeIfDue("git.mirror.sync", runAt, moved.count);
  }
}

/** Geplante (noch nicht laufende) Abrufe eines Repos entfernen. */
export async function cancelMirrorSync(repoId: string): Promise<void> {
  await prisma.job.deleteMany({ where: { dedupeKey: mirrorDedupeKey(repoId), status: "PENDING" } });
}

export type MirrorSyncState = { state: "idle" | "queued" | "running"; nextRunAt: Date | null };

export async function mirrorSyncStates(repoIds: readonly string[]): Promise<Map<string, MirrorSyncState>> {
  const jobs = repoIds.length
    ? await prisma.job.findMany({
        where: { dedupeKey: { in: repoIds.map(mirrorDedupeKey) }, status: { in: ["PENDING", "RUNNING"] } },
        select: { dedupeKey: true, status: true, runAt: true },
      })
    : [];
  const now = Date.now();
  const out = new Map<string, MirrorSyncState>();
  for (const id of repoIds) {
    const j = jobs.find((x) => x.dedupeKey === mirrorDedupeKey(id));
    if (!j) out.set(id, { state: "idle", nextRunAt: null });
    else if (j.status === "RUNNING") out.set(id, { state: "running", nextRunAt: null });
    else out.set(id, { state: j.runAt.getTime() <= now + 1000 ? "queued" : "idle", nextRunAt: j.runAt });
  }
  return out;
}

/**
 * Selbstheilung der Planung: Spiegel mit Intervall, aber ohne offenen Job
 * (z. B. nach einem Absturz des Workers während des Einplanens), bekommen
 * wieder einen. Billig: eine Abfrage, nur bei Lücken ein Insert.
 */
export async function ensureMirrorSchedules(repoIds?: readonly string[]): Promise<void> {
  const mirrors = await prisma.repo.findMany({
    // Archivierte Projekte: Abholen ruht; nach dem Wiederherstellen plant der nächste Lauf hier wieder ein.
    // Archivierte Topics (Regel 7a) ebenso.
    where: { kind: "MIRROR", syncIntervalMinutes: { gt: 0 }, project: { archivedAt: null }, OR: [{ topicId: null }, { topic: { archivedAt: null } }], ...(repoIds ? { id: { in: [...repoIds] } } : {}) },
    select: { id: true, lastSyncedAt: true, syncIntervalMinutes: true },
  });
  if (mirrors.length === 0) return;
  const open = await prisma.job.findMany({
    where: { dedupeKey: { in: mirrors.map((m) => mirrorDedupeKey(m.id)) }, status: { in: ["PENDING", "RUNNING"] } },
    select: { dedupeKey: true },
  });
  const has = new Set(open.map((j) => j.dedupeKey));
  for (const m of mirrors) {
    if (has.has(mirrorDedupeKey(m.id))) continue;
    const due = m.lastSyncedAt ? new Date(m.lastSyncedAt.getTime() + m.syncIntervalMinutes! * 60_000) : new Date();
    await scheduleMirrorSync(m.id, due.getTime() < Date.now() ? new Date() : due).catch(() => undefined);
  }
}

/** `user:token` oder nur Token (dann Benutzer `x-access-token`, wie bei GitHub). */
export function basicAuthHeader(token: string): string {
  const pair = token.includes(":") ? token : `x-access-token:${token}`;
  return `Basic ${Buffer.from(pair, "utf8").toString("base64")}`;
}

/** Größe eines Ordners in Bytes (rekursiv; Fehler zählen als 0) — Überwachung während eines Abrufs. */
export async function dirSize(dir: string): Promise<number> {
  let total = 0;
  let entries: Array<import("node:fs").Dirent>;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += await dirSize(p);
    else if (e.isFile()) total += await stat(p).then((s) => s.size).catch(() => 0);
  }
  return total;
}

export type MirrorOutcome = { result: "synced"; commit: string | null } | { result: "failed"; error: string } | { result: "skipped" };

export async function runMirrorSync(repoId: string, opts: { signal?: AbortSignal; log?: (m: string) => void } = {}): Promise<MirrorOutcome> {
  const repo = await prisma.repo.findUnique({ where: { id: repoId }, include: { project: { select: { archivedAt: true } }, topic: { select: { archivedAt: true } } } });
  if (!repo || repo.kind !== "MIRROR" || !repo.remoteUrl) return { result: "skipped" };
  // Schon eingereiht, dann archiviert (Projekt oder Topic): endet ohne Abruf.
  if (repo.project.archivedAt || repo.topic?.archivedAt) {
    opts.log?.(repo.project.archivedAt ? "Projekt archiviert — Abholen ruht." : "Topic archiviert — Abholen ruht.");
    return { result: "skipped" };
  }
  const gitDir = repoGitDir(repo.id);
  let token: string | null = null;
  let header: string | null = null;
  try {
    if (!(await repoExists(gitDir))) await initBareRepo(gitDir, isValidRefName(repo.defaultBranch) ? repo.defaultBranch : "main");
    if (repo.accessTokenEnc) {
      token = openSecret(repo.accessTokenEnc, TOKEN_PURPOSE);
      header = basicAuthHeader(token);
    }
    const allowLocal = mirrorAllowsLocal();
    const url = parseMirrorUrl(repo.remoteUrl, { allowLocal });
    const config: Array<[string, string]> = [
      ["http.followRedirects", "false"],
      // Abbruch, wenn eine Minute lang weniger als 1 KB/s ankommt.
      ["http.lowSpeedLimit", "1024"],
      ["http.lowSpeedTime", "60"],
    ];
    let allowProtocols = "https";
    let remote: string;
    if (url.protocol === "file:") {
      // Nur in der E2E-Umgebung (mirrorAllowsLocal) erreichbar.
      allowProtocols = "file";
      remote = fileURLToPath(url);
    } else {
      if (!allowLocal) config.push(["http.curloptResolve", curlResolveEntry(url, await resolvePublicAddresses(url.hostname))]);
      remote = url.toString();
    }
    if (header) config.push(["http.extraHeader", `Authorization: ${header}`]);

    const ls = await gitText(["ls-remote", "--symref", "--end-of-options", remote, "HEAD"], {
      gitDir,
      config: config as GitConfig,
      allowProtocols,
      timeoutMs: 120_000,
      signal: opts.signal,
    });
    const remoteHead = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(ls)?.[1] ?? null;

    // Größe während des Abrufs überwachen (git selbst kennt kein Limit).
    const controller = new AbortController();
    const onOuterAbort = () => controller.abort();
    opts.signal?.addEventListener("abort", onOuterAbort, { once: true });
    const max = mirrorMaxBytes();
    let tooLarge = false;
    const watch = setInterval(() => {
      void dirSize(path.join(gitDir, "objects")).then((size) => {
        if (size > max) {
          tooLarge = true;
          controller.abort();
        }
      });
    }, 2000);
    try {
      await runGit(
        ["fetch", "--prune", "--quiet", "--no-write-fetch-head", "--no-auto-gc", "--end-of-options", remote, "+refs/heads/*:refs/heads/*", "+refs/tags/*:refs/tags/*"],
        { gitDir, config: config as GitConfig, allowProtocols, timeoutMs: mirrorTimeoutMs(), signal: controller.signal },
      );
    } catch (err) {
      if (tooLarge) throw new Error(`Spiegel ist größer als erlaubt (${Math.round(max / 1024 / 1024)} MB).`);
      throw err;
    } finally {
      clearInterval(watch);
      opts.signal?.removeEventListener("abort", onOuterAbort);
    }

    // Standard-Branch: der der Quelle, sonst der bisherige, sonst der erste.
    const branches = (await listRefs(gitDir)).filter((r) => r.kind === "branch").map((r) => r.name);
    let branch = remoteHead && isValidRefName(remoteHead) && branches.includes(remoteHead) ? remoteHead : null;
    if (!branch) branch = branches.includes(repo.defaultBranch) ? repo.defaultBranch : (branches.find((b) => b === "main" || b === "master") ?? branches[0] ?? null);
    if (branch && (await headBranch(gitDir)) !== branch) await setHeadBranch(gitDir, branch);
    const commit = branch ? await resolveCommit(gitDir, branch) : null;

    const updated = await prisma.repo.update({
      where: { id: repo.id },
      data: { lastSyncedAt: new Date(), lastSyncError: null, ...(branch ? { defaultBranch: branch } : {}) },
    });
    if (commit !== repo.indexedCommit) await requestIndex("REPO", repo.id);
    await publish("git.synced", { repoId: repo.id, ok: true, projectId: updated.projectId, topicId: updated.topicId });
    opts.log?.(`Spiegel ${repo.id} abgeholt (${branch ?? "leer"} @ ${commit?.slice(0, 10) ?? "—"})`);
    return { result: "synced", commit };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const message = redactSecrets(raw, [token, header, header?.replace(/^Basic /, "")]).slice(0, 500);
    const updated = await prisma.repo.update({ where: { id: repo.id }, data: { lastSyncError: message } }).catch(() => null);
    if (updated) await publish("git.synced", { repoId: repo.id, ok: false, projectId: updated.projectId, topicId: updated.topicId }).catch(() => undefined);
    opts.log?.(`Spiegel ${repo.id} fehlgeschlagen: ${message}`);
    return { result: "failed", error: message };
  }
}

/** Nächsten Intervall-Lauf einplanen (nach jedem Lauf, auch nach Fehlern). */
export async function scheduleNextMirrorSync(repoId: string): Promise<void> {
  const repo = await prisma.repo.findUnique({ where: { id: repoId }, select: { kind: true, syncIntervalMinutes: true, project: { select: { archivedAt: true } }, topic: { select: { archivedAt: true } } } });
  if (!repo || repo.kind !== "MIRROR" || !repo.syncIntervalMinutes || repo.syncIntervalMinutes <= 0) return;
  if (repo.project.archivedAt || repo.topic?.archivedAt) return;
  await scheduleMirrorSync(repoId, new Date(Date.now() + repo.syncIntervalMinutes * 60_000));
}
