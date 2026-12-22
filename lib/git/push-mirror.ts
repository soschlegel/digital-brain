/**
 * Push-Spiegel (Issue #104): Ein eigenes Repo (HOSTED) überträgt seinen
 * Standard-Branch an genau ein fremdes Git-Repo per https. Das Brain ist
 * führend — aber es überschreibt nie fremde Commits von selbst.
 *
 * Ablauf eines Laufs (Job "git.push-mirror", worker/handlers/git.ts):
 *  1. Ziel prüfen wie die Quelle eines Spiegels (mirror-url.ts: nur https,
 *     keine Zugangsdaten in der Adresse, alle Adressen öffentlich und per
 *     `http.curloptResolve` festgenagelt, keine Weiterleitungen).
 *  2. `ls-remote` auf `refs/heads/<branch>` und `refs/heads/brain/<branch>`;
 *     ein unbekannter Ziel-Stand wird auf einen vorläufigen Ref geholt (und
 *     der Ref gleich wieder entfernt), um „Ziel nur weiter“ von
 *     „auseinandergelaufen“ zu unterscheiden.
 *  3. Ziel leer oder Vorfahre des Brain-Stands → normaler Push (ohne Force)
 *     nur dieses einen Branches (keine Tags, keine anderen Branches).
 *     Ziel weiter als das Brain → Status BEHIND („Stand vom Ziel holen“).
 *     Auseinandergelaufen → Status DIVERGED: Brain-Stand auf den Nebenzweig
 *     `brain/<branch>` (dort mit `--force-with-lease`, nur wenn der Zweig
 *     fehlt, vom Brain stammt oder ein Vorfahre ist — einen fremden Zweig
 *     dieses Namens lässt das Brain stehen), dann bei github.com ein Pull
 *     Request (push-mirror-github.ts), sonst ein vorbereitender Link.
 *  4. Status am Ziel speichern, Ereignis "git.push-target".
 *
 * Token: verschlüsselt (secret-box, Zweck "git.push-token"), nur als
 * `http.extraHeader` über die Umgebung an genau den einen git-Aufruf
 * (exec.ts, GIT_CONFIG_COUNT) — nie in Argumentliste, URL, `.git/config`,
 * Log oder Fehlermeldung (redactSecrets). Gepusht wird mit der Adresse als
 * Argument statt über ein benanntes Remote: Es entsteht keine Konfiguration.
 *
 * „Stand vom Ziel holen“ (pullFromTarget) und „Brain-Stand erzwingen“
 * (forcePushToTarget) laufen auf ausdrücklichen Wunsch direkt; die Rechte
 * prüft push-mirror-service.ts über lib/access.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Prisma, RepoPushTarget } from "@/lib/generated/prisma/client";

import { pushTargetRunActor } from "@/lib/access";
import { openSecret } from "@/lib/crypto/secret-box";
import { positiveNumberFromEnv } from "@/lib/env-number";
import { AccessDeniedError, ConflictError, ValidationError } from "@/lib/errors";
import { enqueue, wakeIfDue } from "@/lib/jobs/queue";
import { prisma } from "@/lib/prisma";
import { requestIndex } from "@/lib/rag/indexing";
import { publish } from "@/lib/realtime/events";

import { gitText, runGit, type GitConfig } from "./exec";
import { dirSize, mirrorMaxBytes } from "./mirror";
import { curlResolveEntry, mirrorAllowsLocal, parseMirrorUrl, redactSecrets, resolvePublicAddresses } from "./mirror-url";
import { ensurePullRequest, pullRequestText, type GithubPrOptions, type GithubRepoRef } from "./push-mirror-github";
import { repoGitDir } from "./paths";
import { branchTip, hasObject, headBranch, isAncestor, repoExists, setHeadBranch } from "./repo-git";
import { assertRefName } from "./validate";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Push-Ziel eines eigenen Repos bedienen (lib/git/push-mirror.ts). */
    "git.push-mirror": { repoId: string; manual?: boolean; attempt?: number };
  }
}

declare module "@/lib/realtime/events" {
  interface RealtimeEvents {
    /** Stand des Push-Ziels geändert. Mit Ort → erreicht Browser mit Leserecht. */
    "git.push-target": { repoId: string; projectId: string; topicId: string | null };
  }
}

export const PUSH_TOKEN_PURPOSE = "git.push-token";

/** Abstände der Wiederholung nach Netzfehlern (danach bleibt der Fehler stehen). */
export const PUSH_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000] as const;

/** Vorläufiger Ref beim Holen — nie ein Branch, wird immer wieder entfernt. */
const INCOMING_REF = "refs/digital-brain/ziel-holen";

export function pushMirrorDedupeKey(repoId: string): string {
  return `push-mirror:${repoId}`;
}

/** Ruhezeit nach einem Schreiben, bevor übertragen wird (mehrere Pushes → ein Lauf). Standard 20 s. */
export function pushMirrorDelayMs(env: Record<string, string | undefined> = process.env): number {
  return positiveNumberFromEnv(env.GIT_PUSH_MIRROR_DELAY_SECONDS, 20) * 1000;
}

/** Zeitlimit eines Pushs bzw. Holens, Standard 15 min. */
export function pushMirrorTimeoutMs(env: Record<string, string | undefined> = process.env): number {
  return positiveNumberFromEnv(env.GIT_PUSH_MIRROR_TIMEOUT_MS, 15 * 60_000);
}

export function sideBranchName(branch: string): string {
  return `brain/${branch}`;
}

export function pullBranchName(branch: string): string {
  return `ziel/${branch}`;
}

// ---------------------------------------------------------------------------
// Reine Hilfen
// ---------------------------------------------------------------------------

/** Basic-Anmeldung: Benutzername (Standard `x-access-token`, wie bei GitHub) und Token. */
export function pushAuthHeader(token: string, username: string | null | undefined): string {
  return `Basic ${Buffer.from(`${username || "x-access-token"}:${token}`, "utf8").toString("base64")}`;
}

/** github.com-Repo aus der Ziel-Adresse (`https://github.com/<besitzer>/<name>[.git]`), sonst null. */
export function githubRepoOfUrl(url: URL): GithubRepoRef | null {
  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "github.com" || url.port) return null;
  const m = /^\/([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(url.pathname);
  if (!m || m[2] === "." || m[2] === "..") return null;
  return { owner: m[1], name: m[2] };
}

/** Web-Adresse des Ziel-Repos (ohne `.git`), nur bei https. */
export function targetWebUrl(url: URL): string | null {
  if (url.protocol !== "https:") return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, "").replace(/\.git$/i, "")}`;
}

/** Branch-Namen für Adressen: jeder Abschnitt kodiert, „/“ bleibt. */
function encodeBranch(b: string): string {
  return b.split("/").map(encodeURIComponent).join("/");
}

/**
 * Link, der das Zusammenführen am Ziel vorbereitet: GitHub — Vergleichsseite
 * mit „Pull Request anlegen“; GitLab — neue Merge-Request mit Quell- und
 * Zielbranch; sonst die Repo-Adresse. Keine weiteren Anbieter-APIs.
 */
export function mergeProposalUrl(url: URL, base: string, side: string): string | null {
  const web = targetWebUrl(url);
  if (!web) return null;
  if (githubRepoOfUrl(url)) return `${web}/compare/${encodeBranch(base)}...${encodeBranch(side)}?expand=1`;
  if (/(^|\.)gitlab\./i.test(url.hostname)) {
    const q = new URLSearchParams({ "merge_request[source_branch]": side, "merge_request[target_branch]": base });
    return `${web}/-/merge_requests/new?${q.toString()}`;
  }
  return web;
}

/** Ausgabe von `ls-remote` → Ref → Commit (nur genaue Ref-Namen). */
export function parseLsRemote(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split("\n")) {
    const m = /^([0-9a-f]{40}(?:[0-9a-f]{24})?)\t(\S+)$/.exec(line.trim());
    if (m) out.set(m[2], m[1]);
  }
  return out;
}

export type PushFailureKind = "stale" | "network" | "size" | "protected" | "permission" | "auth" | "notfound" | "other";
export type PushFailure = { kind: PushFailureKind; message: string; retry: boolean };

/**
 * Meldung von git (bzw. der Gegenseite) → verständlicher deutscher Text und
 * ob ein neuer Versuch lohnt (nur bei Netzfehlern). Der Text MUSS vorher von
 * Geheimnissen befreit sein (redactSecrets).
 */
export function describePushFailure(text: string): PushFailure {
  const t = text;
  const first = t.split("\n").map((l) => l.trim()).find((l) => /error|fatal|rejected|denied|fehl/i.test(l)) ?? t.trim().split("\n")[0] ?? "";
  const tail = first.slice(0, 200);
  if (/GH001|exceeds GitHub's file size limit|file size limit|larger than 100(\.00)? ?MB|this exceeds .*file size/i.test(t)) {
    return { kind: "size", retry: false, message: "Eine Datei ist größer, als das Ziel annimmt (GitHub: höchstens 100 MB je Datei). Die Datei aus dem Verlauf entfernen oder Git LFS nutzen." };
  }
  if (/pack exceeds maximum allowed size|push exceeds|HTTP 413|Request Entity Too Large|too large/i.test(t)) {
    return { kind: "size", retry: false, message: "Der Push ist größer, als das Ziel annimmt (GitHub: höchstens 2 GB je Push). In kleineren Schritten übertragen oder große Dateien entfernen." };
  }
  if (/protected branch|GH006|GH013|pre-receive hook declined|push declined|rule violations|refusing to update/i.test(t)) {
    return { kind: "protected", retry: false, message: "Das Ziel lehnt den Push ab (geschützter Branch oder Regel des Repos). Am Ziel den Schutz anpassen oder dem Token erlauben, ihn zu umgehen." };
  }
  if (/\[rejected\].*(stale info|fetch first|non-fast-forward)|stale info|fetch first|non-fast-forward|failed to push some refs/i.test(t)) {
    return { kind: "stale", retry: false, message: "Das Ziel hat sich während der Übertragung geändert." };
  }
  if (/returned error: 403|Permission to .* denied|not allowed to push|write access to repository not granted|denied to |\b403\b/i.test(t)) {
    return { kind: "permission", retry: false, message: "Das Token darf in das Ziel nicht schreiben (bei GitHub: Recht „Contents: Read and write“)." };
  }
  if (/Authentication failed|returned error: 401|\b401\b|could not read Username|could not read Password|terminal prompts disabled|invalid credentials|Invalid username or (password|token)/i.test(t)) {
    return { kind: "auth", retry: false, message: "Anmeldung am Ziel abgelehnt — Token ungültig oder abgelaufen, oder der Benutzername passt nicht." };
  }
  if (/Repository not found|returned error: 404|does not appear to be a git repository|not found/i.test(t)) {
    return { kind: "notfound", retry: false, message: "Ziel-Repo nicht gefunden — Adresse prüfen oder dem Token Zugriff auf das Repo geben." };
  }
  if (
    /Could not resolve host|lässt sich nicht auflösen|Failed to connect|Connection (timed out|refused|reset)|Operation timed out|timed out|SSL|TLS|RPC failed|early EOF|unexpected disconnect|remote end hung up|returned error: 5\d\d|HTTP 5\d\d|Zeitlimit|abgebrochen|Empty reply/i.test(
      t,
    )
  ) {
    return { kind: "network", retry: true, message: `Ziel nicht erreichbar (${tail}).` };
  }
  return { kind: "other", retry: false, message: `Übertragung fehlgeschlagen: ${tail || "unbekannter Fehler"}` };
}

// ---------------------------------------------------------------------------
// Ziel vorbereiten und git aufrufen
// ---------------------------------------------------------------------------

type TargetConn = Pick<RepoPushTarget, "url" | "username" | "tokenEnc">;

type PreparedRemote = {
  url: URL;
  /** Adresse bzw. (nur E2E/Test) lokaler Pfad — als Argument, nie als benanntes Remote. */
  remote: string;
  config: Array<[string, string]>;
  allowProtocols: string;
  token: string | null;
  /** Alles, was aus Meldungen entfernt werden muss. */
  secrets: string[];
};

async function prepareRemote(t: TargetConn): Promise<PreparedRemote> {
  const allowLocal = mirrorAllowsLocal();
  const url = parseMirrorUrl(t.url, { allowLocal, role: "target" });
  const token = t.tokenEnc ? openSecret(t.tokenEnc, PUSH_TOKEN_PURPOSE) : null;
  const header = token ? pushAuthHeader(token, t.username) : null;
  const config: Array<[string, string]> = [
    ["http.followRedirects", "false"],
    // Abbruch, wenn eine Minute lang weniger als 1 KB/s fließt.
    ["http.lowSpeedLimit", "1024"],
    ["http.lowSpeedTime", "60"],
  ];
  let allowProtocols = "https";
  let remote: string;
  if (url.protocol === "file:") {
    // Nur in der E2E-/Testumgebung erreichbar (mirrorAllowsLocal).
    allowProtocols = "file";
    remote = fileURLToPath(url);
  } else {
    if (!allowLocal) config.push(["http.curloptResolve", curlResolveEntry(url, await resolvePublicAddresses(url.hostname, undefined, "target"))]);
    remote = url.toString();
  }
  if (header) config.push(["http.extraHeader", `Authorization: ${header}`]);
  const secrets = [token, header, header?.replace(/^Basic /, "")].filter((s): s is string => Boolean(s));
  return { url, remote, config, allowProtocols, token, secrets };
}

function clean(prep: PreparedRemote | null, text: string): string {
  return redactSecrets(text, prep?.secrets ?? []);
}

async function lsRemote(gitDir: string, prep: PreparedRemote, refs: string[], signal?: AbortSignal): Promise<Map<string, string>> {
  const out = await gitText(["ls-remote", "--end-of-options", prep.remote, ...refs], {
    gitDir,
    config: prep.config as GitConfig,
    allowProtocols: prep.allowProtocols,
    timeoutMs: 120_000,
    signal,
  });
  const all = parseLsRemote(out);
  // ls-remote vergleicht Muster am Ende — nur die genau gefragten Refs zählen.
  return new Map([...all].filter(([ref]) => refs.includes(ref)));
}

type Lease = { ref: string; expect: string };

/** Push einzelner Refspecs; Ergebnis mit Code (0 = alles angenommen) und bereinigtem Text. */
async function pushRefs(gitDir: string, prep: PreparedRemote, refspecs: string[], leases: Lease[], signal?: AbortSignal): Promise<{ ok: boolean; text: string }> {
  const r = await runGit(
    ["push", "--porcelain", "--no-follow-tags", ...leases.map((l) => `--force-with-lease=${l.ref}:${l.expect}`), "--end-of-options", prep.remote, ...refspecs],
    { gitDir, config: prep.config as GitConfig, allowProtocols: prep.allowProtocols, timeoutMs: pushMirrorTimeoutMs(), signal, okCodes: [0, 1] },
  );
  return { ok: r.code === 0, text: clean(prep, `${r.stdout.toString("utf8")}\n${r.stderr}`) };
}

/** Fehler eines Laufs mit bereits bereinigter Meldung. */
class PushRunError extends Error {
  constructor(readonly failure: PushFailure) {
    super(failure.message);
    this.name = "PushRunError";
  }
}

function failureOf(err: unknown, prep: PreparedRemote | null): PushFailure {
  if (err instanceof PushRunError) return err.failure;
  if (err instanceof AccessDeniedError) return { kind: "permission", retry: false, message: err.message };
  const raw = err instanceof Error ? err.message : String(err);
  const text = clean(prep, raw);
  if (err instanceof ValidationError) {
    // Adressprüfung: Auflösen kann vorübergehend scheitern, eine interne Adresse nicht.
    return { kind: /auflösen/.test(text) ? "network" : "other", retry: /auflösen/.test(text), message: text.slice(0, 500) };
  }
  return describePushFailure(text);
}

// ---------------------------------------------------------------------------
// Planung
// ---------------------------------------------------------------------------

/**
 * Nach einem Schreiben in ein eigenes Repo (Push, MCP-Commit, ZIP-Import)
 * bzw. auf Knopfdruck: Lauf einstellen, wenn ein eingeschaltetes Ziel
 * existiert und das Projekt nicht archiviert ist. Mehrere Schreibvorgänge in
 * der Ruhezeit ergeben einen Lauf (dedupeKey je Repo); der Lauf liest den
 * Stand erst beim Start. `manual` zieht einen geplanten Lauf vor und prüft
 * das Ziel auch dann, wenn der Brain-Stand schon übertragen ist.
 */
export async function requestPushMirror(repoId: string, opts: { manual?: boolean; delayMs?: number } = {}): Promise<boolean> {
  const t = await prisma.repoPushTarget.findUnique({
    where: { repoId },
    select: { enabled: true, repo: { select: { kind: true, project: { select: { archivedAt: true } }, topic: { select: { archivedAt: true } } } } },
  });
  if (!t || !t.enabled || t.repo.kind !== "HOSTED" || t.repo.project.archivedAt || t.repo.topic?.archivedAt) return false;
  const runAt = new Date(Date.now() + (opts.delayMs ?? pushMirrorDelayMs()));
  const payload = opts.manual ? { repoId, manual: true } : { repoId };
  const r = await enqueue("git.push-mirror", payload, { dedupeKey: pushMirrorDedupeKey(repoId), runAt, maxAttempts: 1 });
  if (r.deduplicated && opts.manual) {
    const moved = await prisma.job.updateMany({ where: { id: r.id, status: "PENDING" }, data: { runAt, payload } });
    await wakeIfDue("git.push-mirror", runAt, moved.count);
  }
  return true;
}

/** Nach einem Netzfehler: neuen Versuch mit wachsendem Abstand (falls nicht schon ein Lauf ansteht). */
export async function schedulePushMirrorRetry(repoId: string, attempt: number): Promise<boolean> {
  const delay = PUSH_RETRY_DELAYS_MS[attempt - 1];
  if (delay === undefined) return false;
  await enqueue(
    "git.push-mirror",
    { repoId, manual: true, attempt },
    { dedupeKey: pushMirrorDedupeKey(repoId), runAt: new Date(Date.now() + delay), maxAttempts: 1 },
  );
  return true;
}

/** Eingeplante Läufe entfernen (Ziel entfernt bzw. ausgeschaltet). */
export async function cancelPushMirror(repoId: string): Promise<void> {
  await prisma.job.deleteMany({ where: { dedupeKey: pushMirrorDedupeKey(repoId), status: "PENDING" } });
}

export type PushJobState = "idle" | "queued" | "running";

export async function pushMirrorState(repoId: string): Promise<PushJobState> {
  const jobs = await prisma.job.findMany({
    where: { type: "git.push-mirror", status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["repoId"], equals: repoId } },
    select: { status: true, runAt: true },
  });
  if (jobs.some((j) => j.status === "RUNNING")) return "running";
  return jobs.some((j) => j.runAt.getTime() <= Date.now() + 1000) ? "queued" : "idle";
}

// ---------------------------------------------------------------------------
// Lauf
// ---------------------------------------------------------------------------

export type PushRunOptions = {
  signal?: AbortSignal;
  log?: (m: string) => void;
  /** Auch prüfen, wenn der Brain-Stand schon übertragen ist („Jetzt übertragen“). */
  manual?: boolean;
  /** Nur Tests: GitHub-API und Repo für den Pull Request (statt github.com aus der Adresse). */
  github?: GithubPrOptions & { repo: GithubRepoRef };
};

export type PushRunOutcome =
  | { result: "skipped"; reason: string }
  | { result: "ok"; commit: string; pushed: boolean }
  | { result: "behind"; remote: string }
  | { result: "diverged"; remote: string; sidePushed: boolean; pullRequestUrl: string | null; actionUrl: string | null; note: string | null }
  | { result: "failed"; error: string; retry: boolean };

type LoadedTarget = {
  target: RepoPushTarget;
  repo: { id: string; name: string; projectId: string; topicId: string | null; kind: "HOSTED" | "MIRROR"; defaultBranch: string; archived: boolean };
};

async function loadTarget(repoId: string): Promise<LoadedTarget | null> {
  const repo = await prisma.repo.findUnique({ where: { id: repoId }, include: { pushTarget: true, project: { select: { archivedAt: true } }, topic: { select: { archivedAt: true } } } });
  if (!repo?.pushTarget) return null;
  return {
    target: repo.pushTarget,
    repo: {
      id: repo.id,
      name: repo.name,
      projectId: repo.projectId,
      topicId: repo.topicId,
      kind: repo.kind,
      defaultBranch: repo.defaultBranch,
      // Projekt oder Topic archiviert (Regel 7/7a): Übertragen ruht.
      archived: repo.project.archivedAt !== null || (repo.topic?.archivedAt ?? null) !== null,
    },
  };
}

/** Ergebnis speichern — nur, wenn das Ziel inzwischen nicht umgestellt wurde (Adresse gleich). */
async function saveState(l: LoadedTarget, data: Prisma.RepoPushTargetUpdateManyMutationInput): Promise<void> {
  await prisma.repoPushTarget.updateMany({ where: { id: l.target.id, url: l.target.url }, data });
  const r = await prisma.repo.findUnique({ where: { id: l.repo.id }, select: { projectId: true, topicId: true } });
  if (r) await publish("git.push-target", { repoId: l.repo.id, projectId: r.projectId, topicId: r.topicId }).catch(() => undefined);
}

const CLEAR_DIVERGENCE = { divergenceNote: null, pullRequestUrl: null, actionUrl: null } as const;

/**
 * Ein Lauf des Push-Spiegels (Worker). Wirft nicht: Fehler stehen am Ziel
 * (`lastError`, ohne Geheimnisse), `retry` sagt, ob ein neuer Versuch lohnt.
 */
export async function runPushMirror(repoId: string, opts: PushRunOptions = {}): Promise<PushRunOutcome> {
  const l = await loadTarget(repoId);
  if (!l) return { result: "skipped", reason: "kein Push-Ziel" };
  const { target: t, repo } = l;
  if (repo.kind !== "HOSTED") return { result: "skipped", reason: "kein eigenes Repo" };
  if (!t.enabled) return { result: "skipped", reason: "Push-Ziel ausgeschaltet" };
  if (repo.archived) {
    opts.log?.("Projekt archiviert — Push-Ziel ruht.");
    return { result: "skipped", reason: "Projekt archiviert" };
  }
  const gitDir = repoGitDir(repo.id);
  let prep: PreparedRemote | null = null;
  try {
    await pushTargetRunActor(t.configuredById, repo);
    const branch = assertRefName(repo.defaultBranch, "Standard-Branch");
    const tip = (await repoExists(gitDir)) ? await branchTip(gitDir, branch) : null;
    if (!tip) return { result: "skipped", reason: "Repo ist leer" };
    // Schon übertragen und zuletzt gleich: kein Netzverkehr (ein Push auf einen anderen Branch).
    if (!opts.manual && t.status === "OK" && t.lastPushedCommit === tip && t.branch === branch) return { result: "ok", commit: tip, pushed: false };

    prep = await prepareRemote(t);
    const side = sideBranchName(branch);
    const mainRef = `refs/heads/${branch}`;
    const sideRef = `refs/heads/${side}`;
    for (let round = 0; ; round++) {
      const refs = await lsRemote(gitDir, prep, [mainRef, sideRef], opts.signal);
      const remoteTip = refs.get(mainRef) ?? null;
      const now = new Date();
      if (remoteTip === tip) {
        await saveState(l, { status: "OK", branch, lastRunAt: now, lastSuccessAt: now, lastPushedCommit: tip, lastRemoteCommit: tip, lastError: null, ...CLEAR_DIVERGENCE });
        opts.log?.(`Push-Ziel ${repo.id}: schon aktuell (${tip.slice(0, 10)})`);
        return { result: "ok", commit: tip, pushed: false };
      }
      let remoteKnown = remoteTip ? await hasObject(gitDir, remoteTip) : false;
      if (remoteTip && !remoteKnown) {
        // Fremder Stand: holen (ohne Branch, nur vorläufiger Ref), um „Ziel nur
        // weiter“ von „auseinandergelaufen“ zu unterscheiden. Die Objekte
        // bleiben bis zur nächsten Aufräumung liegen — „Stand holen“ nutzt sie.
        try {
          await fetchIncoming(gitDir, prep, branch, opts.signal);
        } finally {
          await runGit(["update-ref", "-d", INCOMING_REF], { gitDir, okCodes: [0, 1, 128] }).catch(() => undefined);
        }
        remoteKnown = await hasObject(gitDir, remoteTip);
      }

      // Fast-Forward (oder leeres Ziel): normaler Push ohne Force.
      if (!remoteTip || (remoteKnown && (await isAncestor(gitDir, remoteTip, tip)))) {
        const r = await pushRefs(gitDir, prep, [`${tip}:${mainRef}`], [], opts.signal);
        if (r.ok) {
          await saveState(l, { status: "OK", branch, lastRunAt: now, lastSuccessAt: now, lastPushedCommit: tip, lastRemoteCommit: tip, lastError: null, ...CLEAR_DIVERGENCE });
          opts.log?.(`Push-Ziel ${repo.id}: ${branch} übertragen (${tip.slice(0, 10)})`);
          return { result: "ok", commit: tip, pushed: true };
        }
        const f = describePushFailure(r.text);
        // Ziel hat sich zwischen ls-remote und Push geändert: einmal neu prüfen.
        if (f.kind === "stale" && round === 0) continue;
        throw new PushRunError(f);
      }

      // Ziel ist weiter, das Brain nur „hinten“.
      if (remoteTip && remoteKnown && (await isAncestor(gitDir, tip, remoteTip))) {
        await saveState(l, {
          status: "BEHIND",
          branch,
          lastRunAt: now,
          lastRemoteCommit: remoteTip,
          lastError: null,
          ...CLEAR_DIVERGENCE,
          divergenceNote: "Das Ziel hat neuere Commits als das Brain. „Stand vom Ziel holen“ übernimmt sie.",
        });
        return { result: "behind", remote: remoteTip };
      }

      // Auseinandergelaufen: nichts überschreiben, Brain-Stand auf den Nebenzweig.
      const sideTip = refs.get(sideRef) ?? null;
      let sideOnTarget = sideTip === tip;
      let sidePushed = false;
      let note: string | null = null;
      if (!sideOnTarget) {
        const ours =
          sideTip === null || sideTip === t.sideBranchCommit || ((await hasObject(gitDir, sideTip)) && (await isAncestor(gitDir, sideTip, tip)));
        if (!ours) {
          note = `Am Ziel gibt es schon einen Branch „${side}“ mit fremden Commits — er wurde nicht überschrieben. Bitte dort umbenennen oder löschen; beim nächsten Lauf legt das Brain ihn neu an.`;
        } else {
          const r = await pushRefs(gitDir, prep, [`${tip}:${sideRef}`], [{ ref: sideRef, expect: sideTip ?? "" }], opts.signal);
          if (r.ok) sideOnTarget = sidePushed = true;
          else {
            const f = describePushFailure(r.text);
            if (f.retry) throw new PushRunError(f);
            note = f.kind === "stale" ? `Der Branch „${side}“ am Ziel hat sich gleichzeitig geändert — nicht überschrieben.` : `Nebenzweig „${side}“ nicht übertragen: ${f.message}`;
          }
        }
      }
      let pullRequestUrl: string | null = null;
      let actionUrl: string | null = null;
      if (sideOnTarget) {
        const proposal = await proposeMerge(prep, repo.name, tip, branch, side, opts);
        pullRequestUrl = proposal.pullRequestUrl;
        actionUrl = proposal.actionUrl;
        note = proposal.note;
      }
      await saveState(l, {
        status: "DIVERGED",
        branch,
        lastRunAt: now,
        lastRemoteCommit: remoteTip,
        lastError: null,
        sideBranch: side,
        ...(sideOnTarget ? { sideBranchCommit: tip } : {}),
        divergenceNote: note,
        pullRequestUrl,
        actionUrl,
      });
      opts.log?.(`Push-Ziel ${repo.id}: Ziel weicht ab — ${sideOnTarget ? `Nebenzweig ${side}` : "Nebenzweig nicht übertragen"}`);
      return { result: "diverged", remote: remoteTip!, sidePushed, pullRequestUrl, actionUrl, note };
    }
  } catch (err) {
    const f = failureOf(err, prep);
    const message = clean(prep, f.message).slice(0, 500);
    await saveState(l, { status: "FAILED", lastRunAt: new Date(), lastError: message }).catch(() => undefined);
    opts.log?.(`Push-Ziel ${repo.id} fehlgeschlagen: ${message}`);
    return { result: "failed", error: message, retry: f.retry };
  }
}

/** Zusammenführen am Ziel vorschlagen: GitHub-Pull-Request oder vorbereitender Link. */
async function proposeMerge(
  prep: PreparedRemote,
  repoName: string,
  tip: string,
  branch: string,
  side: string,
  opts: PushRunOptions,
): Promise<{ pullRequestUrl: string | null; actionUrl: string | null; note: string | null }> {
  const gh = opts.github?.repo ?? githubRepoOfUrl(prep.url);
  const link = gh ? `https://github.com/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.name)}/compare/${encodeBranch(branch)}...${encodeBranch(side)}?expand=1` : mergeProposalUrl(prep.url, branch, side);
  if (!gh) return { pullRequestUrl: null, actionUrl: link, note: `Brain-Stand liegt im Branch „${side}“ am Ziel — bitte dort zusammenführen.` };
  if (!prep.token) return { pullRequestUrl: null, actionUrl: link, note: "Nebenzweig übertragen, Pull Request bitte selbst anlegen (kein Token hinterlegt)." };
  const text = pullRequestText(repoName, tip, side, branch);
  const pr = await ensurePullRequest(gh, prep.token, { head: side, base: branch, ...text }, opts.github ?? {});
  if (pr.kind === "denied") return { pullRequestUrl: null, actionUrl: link, note: `Nebenzweig übertragen, Pull Request bitte selbst anlegen. ${clean(prep, pr.reason)}` };
  return { pullRequestUrl: pr.url, actionUrl: null, note: null };
}

// ---------------------------------------------------------------------------
// Ausdrückliche Aktionen (Rechte prüft push-mirror-service.ts)
// ---------------------------------------------------------------------------

function requireUsable(l: LoadedTarget | null): asserts l is LoadedTarget {
  if (!l) throw new ValidationError("Für dieses Repo ist kein Push-Ziel eingerichtet.");
  if (l.repo.kind !== "HOSTED") throw new ValidationError("Ein Push-Ziel gibt es nur für eigene Repos.");
}

/**
 * „Brain-Stand erzwingen“: überschreibt den Ziel-Branch mit dem Brain-Stand —
 * aber nur, wenn er noch auf dem zuletzt gesehenen Stand steht
 * (`--force-with-lease=<ref>:<lastRemoteCommit>`). Hat sich das Ziel seitdem
 * erneut geändert, wird nichts überschrieben (ConflictError) und ein neuer
 * Prüflauf eingestellt.
 */
export async function forcePushToTarget(repoId: string, opts: { signal?: AbortSignal } = {}): Promise<{ branch: string; commit: string; previousRemote: string }> {
  const l = await loadTarget(repoId);
  requireUsable(l);
  const { target: t, repo } = l;
  if ((t.status !== "DIVERGED" && t.status !== "BEHIND") || !t.lastRemoteCommit) {
    throw new ValidationError("Das Ziel weicht nicht ab — es gibt nichts zu erzwingen.");
  }
  const branch = assertRefName(repo.defaultBranch, "Standard-Branch");
  const gitDir = repoGitDir(repo.id);
  const tip = (await repoExists(gitDir)) ? await branchTip(gitDir, branch) : null;
  if (!tip) throw new ValidationError("Das Repo ist leer.");
  const mainRef = `refs/heads/${branch}`;
  let prep: PreparedRemote | null = null;
  let r: { ok: boolean; text: string };
  try {
    prep = await prepareRemote(t);
    r = await pushRefs(gitDir, prep, [`${tip}:${mainRef}`], [{ ref: mainRef, expect: t.lastRemoteCommit }], opts.signal);
  } catch (err) {
    throw new ValidationError(failureOf(err, prep).message);
  }
  if (!r.ok) {
    const f = describePushFailure(r.text);
    if (f.kind === "stale") {
      await requestPushMirror(repo.id, { manual: true, delayMs: 0 }).catch(() => undefined);
      throw new ConflictError("Das Ziel hat sich seit der letzten Prüfung erneut geändert — nichts wurde überschrieben. Der Stand wird neu geprüft; danach bitte erneut entscheiden.");
    }
    throw new ValidationError(f.message);
  }
  const now = new Date();
  await saveState(l, { status: "OK", branch, lastRunAt: now, lastSuccessAt: now, lastPushedCommit: tip, lastRemoteCommit: tip, lastError: null, ...CLEAR_DIVERGENCE });
  return { branch, commit: tip, previousRemote: t.lastRemoteCommit };
}

export type PullOutcome = {
  /** same: gleich; ahead: Brain ist schon weiter; fast-forward: Brain nachgezogen; branch: als ziel/<branch> abgelegt. */
  result: "same" | "ahead" | "fast-forward" | "branch";
  branch: string;
  /** Betroffener Branch im Brain (Standard-Branch bzw. ziel/<branch>). */
  targetBranch: string;
  commit: string;
  previous: string | null;
};

/**
 * „Stand vom Ziel holen“: holt den Ziel-Branch ins Brain-Repo. Ist der
 * Brain-Stand ein Vorfahre, wird der Standard-Branch per Fast-Forward
 * nachgezogen (wie nach einem Push: HEAD, `lastPushedAt`, Index, Ereignis —
 * aber KEIN neuer Push-Lauf, der Stand ist ja gleich). Sonst landet der
 * Ziel-Stand als eigener Branch `ziel/<branch>` (der Branch gehört dem Brain
 * und wird bei jedem Holen neu gesetzt); zusammengeführt wird mit dem eigenen
 * Git-Client, nie automatisch im Brain.
 */
export async function pullFromTarget(repoId: string, opts: { signal?: AbortSignal } = {}): Promise<PullOutcome> {
  const l = await loadTarget(repoId);
  requireUsable(l);
  const { target: t, repo } = l;
  const branch = assertRefName(repo.defaultBranch, "Standard-Branch");
  const gitDir = repoGitDir(repo.id);
  if (!(await repoExists(gitDir))) throw new ValidationError("Repo nicht gefunden.");
  const tip = await branchTip(gitDir, branch);
  const mainRef = `refs/heads/${branch}`;
  let prep: PreparedRemote | null = null;
  let fetched: string;
  try {
    prep = await prepareRemote(t);
    const remoteTip = (await lsRemote(gitDir, prep, [mainRef], opts.signal)).get(mainRef);
    if (!remoteTip) throw new ValidationError(`Am Ziel gibt es den Branch „${branch}“ (noch) nicht.`);
    if (remoteTip === tip) return { result: "same", branch, targetBranch: branch, commit: tip, previous: tip };
    if (tip && (await hasObject(gitDir, remoteTip)) && (await isAncestor(gitDir, remoteTip, tip))) {
      return { result: "ahead", branch, targetBranch: branch, commit: tip, previous: tip };
    }
    fetched = await fetchIncoming(gitDir, prep, branch, opts.signal);
  } catch (err) {
    if (err instanceof ValidationError || err instanceof ConflictError) throw new ValidationError(clean(prep, err.message));
    throw new ValidationError(failureOf(err, prep).message);
  }

  try {
    if (!tip || (await isAncestor(gitDir, tip, fetched))) {
      const expected = tip ?? "0".repeat(fetched.length);
      const r = await runGit(["update-ref", "-m", "Stand vom Push-Ziel geholt", mainRef, fetched, expected], { gitDir, okCodes: [0, 1, 128] });
      if (r.code !== 0) throw new ConflictError("Das Repo hat sich währenddessen geändert — bitte erneut holen.");
      if ((await headBranch(gitDir)) !== branch) await setHeadBranch(gitDir, branch);
      const updated = await prisma.repo.update({ where: { id: repo.id }, data: { lastPushedAt: new Date() } });
      await requestIndex("REPO", repo.id);
      await publish("git.pushed", { repoId: repo.id, projectId: updated.projectId, topicId: updated.topicId });
      const now = new Date();
      // Brain und Ziel sind jetzt gleich — kein Push-Lauf nötig (keine Schleife).
      await saveState(l, { status: "OK", branch, lastRunAt: now, lastSuccessAt: now, lastPushedCommit: fetched, lastRemoteCommit: fetched, lastError: null, ...CLEAR_DIVERGENCE });
      return { result: "fast-forward", branch, targetBranch: branch, commit: fetched, previous: tip };
    }
    const pullBranch = pullBranchName(branch);
    assertRefName(pullBranch, "Branch-Name");
    const previous = await branchTip(gitDir, pullBranch);
    const r = await runGit(["update-ref", "-m", "Stand vom Push-Ziel geholt", `refs/heads/${pullBranch}`, fetched], { gitDir, okCodes: [0, 1, 128] });
    if (r.code !== 0) throw new ValidationError(`Branch „${pullBranch}“ lässt sich im Repo nicht anlegen (Name belegt?).`);
    const row = await prisma.repo.findUnique({ where: { id: repo.id }, select: { projectId: true, topicId: true } });
    if (row) await publish("git.pushed", { repoId: repo.id, projectId: row.projectId, topicId: row.topicId });
    await saveState(l, { lastRemoteCommit: fetched });
    return { result: "branch", branch, targetBranch: pullBranch, commit: fetched, previous };
  } finally {
    await runGit(["update-ref", "-d", INCOMING_REF], { gitDir, okCodes: [0, 1, 128] }).catch(() => undefined);
  }
}

/** Ziel-Branch auf den vorläufigen Ref holen — Objekte geprüft, Größe überwacht. */
async function fetchIncoming(gitDir: string, prep: PreparedRemote, branch: string, signal?: AbortSignal): Promise<string> {
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  signal?.addEventListener("abort", onOuterAbort, { once: true });
  const objectsDir = path.join(gitDir, "objects");
  const before = await dirSize(objectsDir);
  const max = mirrorMaxBytes();
  let tooLarge = false;
  const watch = setInterval(() => {
    void dirSize(objectsDir).then((size) => {
      if (size - before > max) {
        tooLarge = true;
        controller.abort();
      }
    });
  }, 2000);
  try {
    await runGit(
      ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-auto-gc", "--end-of-options", prep.remote, `+refs/heads/${branch}:${INCOMING_REF}`],
      {
        gitDir,
        config: [
          ...prep.config,
          // Fremde Objekte prüfen wie beim Push ins Brain (receive.fsckObjects).
          ["fetch.fsckObjects", "true"],
          ["fetch.fsck.zeroPaddedFilemode", "warn"],
          ["fetch.fsck.badTimezone", "warn"],
          ["fetch.fsck.missingSpaceBeforeDate", "warn"],
        ] as GitConfig,
        allowProtocols: prep.allowProtocols,
        timeoutMs: pushMirrorTimeoutMs(),
        signal: controller.signal,
      },
    );
  } catch (err) {
    if (tooLarge) throw new ValidationError(`Der Stand des Ziels ist größer als erlaubt (${Math.round(max / 1024 / 1024)} MB).`);
    throw err;
  } finally {
    clearInterval(watch);
    signal?.removeEventListener("abort", onOuterAbort);
  }
  const out = await gitText(["rev-parse", "--verify", "--quiet", "--end-of-options", `${INCOMING_REF}^{commit}`], { gitDir });
  const oid = out.trim();
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(oid)) throw new ValidationError("Stand vom Ziel ließ sich nicht holen.");
  return oid;
}
