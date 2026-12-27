/**
 * Push-Spiegel mit Datenbank und ECHTEM git: lokale Bare-Repos als „Ziel“
 * (über die Test-Freigabe GIT_MIRROR_ALLOW_LOCAL=e2e-only, wirksam nur mit
 * *_test-Datenbank), GitHub-API als Schein-HTTP-Server. Kein Netzverkehr.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { resetRateLimits } from "@/lib/rate-limit";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";
import { AccessDeniedError, ArchivedProjectError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { repoGitDir } from "@/lib/git/paths";
import { pushMirrorDedupeKey, requestPushMirror, runPushMirror } from "@/lib/git/push-mirror";
import {
  forcePushToTargetNow,
  getPushTarget,
  pullFromPushTarget,
  pushToTargetNow,
  removePushTarget,
  savePushTarget,
} from "@/lib/git/push-mirror-service";
import { createRepo, getRepo, listRepoRefs } from "@/lib/git/service";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const TOKEN = "supergeheimes-push-token-4711";

const work = mkdtempSync(path.join(tmpdir(), "db-push-mirror-"));
const clientHome = path.join(work, "home");
mkdirSync(clientHome, { recursive: true });
writeFileSync(path.join(clientHome, ".gitconfig"), "[user]\n\tname = Test\n\temail = test@example.invalid\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n");
const clientEnv = {
  PATH: process.env.PATH,
  Path: process.env.Path,
  SystemRoot: process.env.SystemRoot,
  TEMP: process.env.TEMP,
  TMP: process.env.TMP,
  HOME: clientHome,
  USERPROFILE: clientHome,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: path.join(clientHome, ".gitconfig"),
  GIT_TERMINAL_PROMPT: "0",
} as unknown as NodeJS.ProcessEnv;

function git(args: string[], cwd: string): string {
  const r = spawnSync("git", args, { cwd, env: clientEnv, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

let counter = 0;
function newDir(name: string): string {
  const dir = path.join(work, `${name}-${++counter}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Leeres Bare-Repo als Ziel. */
function newTarget(): string {
  const dir = newDir("ziel.git");
  git(["init", "-q", "--bare", "-b", "main"], dir);
  return dir;
}

/** Arbeitskopie, die in ein Bare-Repo schreibt. */
function newWorkdir(): string {
  const dir = newDir("wd");
  git(["init", "-q"], dir);
  return dir;
}

function commit(dir: string, file: string, content: string, msg = file): string {
  writeFileSync(path.join(dir, file), content);
  git(["add", "-A"], dir);
  git(["commit", "-q", "-m", msg], dir);
  return git(["rev-parse", "HEAD"], dir);
}

function tipOf(bare: string, ref: string): string | null {
  const r = spawnSync("git", ["--git-dir", bare, "rev-parse", "--verify", "--quiet", ref], { env: clientEnv, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function refsOf(bare: string): string[] {
  return git(["--git-dir", bare, "for-each-ref", "--format=%(refname)"], work).split("\n").filter(Boolean).sort();
}

/** Projekt, Repo mit erstem Commit und Push-Ziel auf ein leeres Bare-Repo. */
async function setup(opts: { withTarget?: boolean } = {}) {
  const { user: owner, actor } = await makeUser();
  const project = await makeProject(owner.id);
  const repo = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: `r${++counter}` });
  const gitDir = repoGitDir(repo.id);
  const wd = newWorkdir();
  commit(wd, "a.txt", "eins\n");
  git(["push", "-q", gitDir, "main"], wd);
  const target = newTarget();
  if (opts.withTarget !== false) await savePushTarget(actor, repo.id, { url: pathToFileURL(target).toString(), token: TOKEN });
  return { owner, actor, project, repo, gitDir, wd, target };
}

/** Jemand schreibt direkt ans Ziel (eigene Arbeitskopie vom Ziel). */
function foreignCommit(target: string, file: string, branch = "main"): string {
  const dir = newDir("fremd");
  git(["clone", "-q", "-b", branch, target, dir], work);
  const c = commit(dir, file, `fremd ${file}\n`);
  git(["push", "-q", "origin", `HEAD:${branch}`], dir);
  return c;
}

beforeEach(() => {
  process.env.GIT_MIRROR_ALLOW_LOCAL = "e2e-only";
});
afterEach(() => {
  delete process.env.GIT_MIRROR_ALLOW_LOCAL;
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

// Reine Laufzeit, keine Wartezeit: Der längste Test startet rund 80 git-Prozesse
// (dazu deren Kindprozesse) nacheinander; die Dauer wächst gleichmäßig mit der
// Last des Rechners (0,9 s frei, 10 s bei zwölffacher Überlast unter Linux;
// unter Windows kostet jeder Prozessstart ein Vielfaches). Issue #142.
describe.skipIf(!hasTestDb)("Push-Spiegel", { timeout: 120_000 }, () => {
  it("erster Push in ein leeres Ziel, Fast-Forward, nur der Standard-Branch", async () => {
    const { actor, repo, gitDir, wd, target } = await setup();
    // Andere Branches/Tags im Brain bleiben im Brain …
    git(["tag", "v1"], wd);
    git(["branch", "nebenbei"], wd);
    git(["push", "-q", gitDir, "v1", "nebenbei"], wd);
    // … und Fremdes am Ziel bleibt unberührt.
    const other = newWorkdir();
    commit(other, "x.txt", "x\n");
    git(["push", "-q", target, "main:fremd", "main:refs/tags/fremd-tag"], other);

    expect(await prisma.job.count({ where: { dedupeKey: pushMirrorDedupeKey(repo.id), status: "PENDING" } })).toBe(1);
    const first = await runPushMirror(repo.id, { manual: true });
    expect(first).toEqual({ result: "ok", commit: tipOf(gitDir, "main"), pushed: true });
    expect(tipOf(target, "refs/heads/main")).toBe(tipOf(gitDir, "main"));
    expect(refsOf(target)).toEqual(["refs/heads/fremd", "refs/heads/main", "refs/tags/fremd-tag"]);

    const c2 = commit(wd, "b.txt", "zwei\n");
    git(["push", "-q", gitDir, "main"], wd);
    expect(await runPushMirror(repo.id)).toEqual({ result: "ok", commit: c2, pushed: true });
    expect(tipOf(target, "refs/heads/main")).toBe(c2);
    // Schon übertragen: ohne „manual“ kein Netzverkehr, Ergebnis gleich.
    expect(await runPushMirror(repo.id)).toEqual({ result: "ok", commit: c2, pushed: false });

    const info = await getPushTarget(actor, repo.id);
    expect(info.target).toMatchObject({ status: "OK", branch: "main", lastPushedCommit: c2, lastRemoteCommit: c2, lastError: null, hasToken: true });
    expect((await getRepo(actor, repo.id)).pushTarget).toMatchObject({ status: "OK", lastPushedCommit: c2, host: "lokal" });
  });

  it("Abweichung: nichts überschrieben, Brain-Stand auf brain/<branch>; fremder Nebenzweig bleibt stehen", async () => {
    const { actor, repo, gitDir, wd, target } = await setup();
    await runPushMirror(repo.id, { manual: true });
    const foreign = foreignCommit(target, "fremd.txt");
    const mine = commit(wd, "mein.txt", "mein\n");
    git(["push", "-q", gitDir, "main"], wd);

    const out = await runPushMirror(repo.id);
    expect(out).toMatchObject({ result: "diverged", remote: foreign, sidePushed: true });
    expect(tipOf(target, "refs/heads/main")).toBe(foreign);
    expect(tipOf(target, "refs/heads/brain/main")).toBe(mine);
    const info = await getPushTarget(actor, repo.id);
    expect(info.target).toMatchObject({ status: "DIVERGED", sideBranch: "brain/main", lastRemoteCommit: foreign, pullRequestUrl: null });
    expect(info.target?.divergenceNote).toMatch(/brain\/main/);

    // Nächster Brain-Commit: Nebenzweig gehört dem Brain → wird nachgezogen.
    const mine2 = commit(wd, "mein2.txt", "mein2\n");
    git(["push", "-q", gitDir, "main"], wd);
    expect(await runPushMirror(repo.id)).toMatchObject({ result: "diverged", sidePushed: true });
    expect(tipOf(target, "refs/heads/brain/main")).toBe(mine2);

    // Fremder Commit auf dem Nebenzweig: das Brain überschreibt ihn nicht.
    const foreignSide = foreignCommit(target, "neben.txt", "brain/main");
    commit(wd, "mein3.txt", "mein3\n");
    git(["push", "-q", gitDir, "main"], wd);
    const out3 = await runPushMirror(repo.id);
    expect(out3).toMatchObject({ result: "diverged", sidePushed: false });
    expect(out3.result === "diverged" && out3.note).toMatch(/fremden Commits/);
    expect(tipOf(target, "refs/heads/brain/main")).toBe(foreignSide);
    expect(tipOf(target, "refs/heads/main")).toBe(foreign);
  });

  it("Stand vom Ziel holen: Fast-Forward bzw. Branch ziel/<branch>, ohne Push-Schleife", async () => {
    const { actor, repo, gitDir, wd, target } = await setup();
    await runPushMirror(repo.id, { manual: true });
    // Ziel ist weiter → BEHIND
    const ahead = foreignCommit(target, "neu-am-ziel.txt");
    // Ohne „manual“ prüft der Lauf nach einem Push ins Brain; hier hat sich nur das Ziel geändert.
    expect(await runPushMirror(repo.id)).toMatchObject({ result: "ok", pushed: false });
    expect(await runPushMirror(repo.id, { manual: true })).toEqual({ result: "behind", remote: ahead });
    // Fremde Objekte zur Unterscheidung geholt, aber kein Branch daraus.
    expect(refsOf(gitDir).filter((r) => r.startsWith("refs/digital-brain/"))).toEqual([]);
    expect((await getPushTarget(actor, repo.id)).target?.status).toBe("BEHIND");

    await prisma.job.deleteMany({ where: { dedupeKey: pushMirrorDedupeKey(repo.id) } });
    const ff = await pullFromPushTarget(actor, repo.id);
    expect(ff).toMatchObject({ result: "fast-forward", targetBranch: "main", commit: ahead });
    expect(tipOf(gitDir, "refs/heads/main")).toBe(ahead);
    expect((await getPushTarget(actor, repo.id)).target).toMatchObject({ status: "OK", lastPushedCommit: ahead });
    expect(await prisma.job.count({ where: { dedupeKey: pushMirrorDedupeKey(repo.id) } })).toBe(0);
    expect((await getRepo(actor, repo.id)).lastPushedAt).not.toBeNull();
    // Vorläufiger Ref ist wieder weg.
    expect(refsOf(gitDir).filter((r) => r.startsWith("refs/digital-brain/"))).toEqual([]);
    // Gleich → nichts zu tun
    expect((await pullFromPushTarget(actor, repo.id)).result).toBe("same");

    // Auseinandergelaufen → ziel/main, Brain-main unverändert
    git(["pull", "-q", gitDir, "main"], wd);
    const foreign = foreignCommit(target, "fremd2.txt");
    const mine = commit(wd, "mein.txt", "mein\n");
    git(["push", "-q", gitDir, "main"], wd);
    const br = await pullFromPushTarget(actor, repo.id);
    expect(br).toMatchObject({ result: "branch", targetBranch: "ziel/main", commit: foreign });
    expect(tipOf(gitDir, "refs/heads/main")).toBe(mine);
    expect(tipOf(gitDir, "refs/heads/ziel/main")).toBe(foreign);
    expect((await listRepoRefs(actor, repo.id)).branches.map((b) => b.name)).toContain("ziel/main");
    // Brain weiter als Ziel → nichts zu holen
    git(["fetch", "-q", gitDir, "ziel/main"], wd);
    git(["merge", "-q", "--no-edit", "FETCH_HEAD"], wd);
    git(["push", "-q", gitDir, "main"], wd);
    expect((await pullFromPushTarget(actor, repo.id)).result).toBe("ahead");
    // … und der nächste Lauf ist wieder ein Fast-Forward.
    expect(await runPushMirror(repo.id)).toMatchObject({ result: "ok", pushed: true });
    expect(tipOf(target, "refs/heads/main")).toBe(tipOf(gitDir, "main"));

    const audits = await prisma.auditLog.findMany({ where: { entityId: repo.id, action: "repo.push_target.pull" } });
    expect(audits.map((a) => (a.details as { result: string }).result).sort()).toEqual(["ahead", "branch", "fast-forward", "same"]);
  });

  it("Brain-Stand erzwingen mit Lease: scheitert, wenn sich das Ziel seitdem erneut geändert hat", async () => {
    const { actor, repo, gitDir, wd, target } = await setup();
    await runPushMirror(repo.id, { manual: true });
    foreignCommit(target, "f1.txt");
    const mine = commit(wd, "mein.txt", "mein\n");
    git(["push", "-q", gitDir, "main"], wd);
    expect((await runPushMirror(repo.id)).result).toBe("diverged");
    // Seit der Prüfung erneut geändert → nichts überschrieben
    const again = foreignCommit(target, "f2.txt");
    await expect(forcePushToTargetNow(actor, repo.id, { confirm: true })).rejects.toBeInstanceOf(ConflictError);
    expect(tipOf(target, "refs/heads/main")).toBe(again);
    // Ohne Bestätigung gar nicht
    await expect(forcePushToTargetNow(actor, repo.id, { confirm: false })).rejects.toThrow();
    // Neu geprüft → Lease passt → überschrieben
    expect((await runPushMirror(repo.id)).result).toBe("diverged");
    const r = await forcePushToTargetNow(actor, repo.id, { confirm: true });
    expect(r).toMatchObject({ commit: mine, previousRemote: again });
    expect(tipOf(target, "refs/heads/main")).toBe(mine);
    expect((await getPushTarget(actor, repo.id)).target?.status).toBe("OK");
    // Nichts mehr zu erzwingen
    await expect(forcePushToTargetNow(actor, repo.id, { confirm: true })).rejects.toBeInstanceOf(ValidationError);
    expect(await prisma.auditLog.count({ where: { entityId: repo.id, action: "repo.push_target.force" } })).toBe(1);
  });

  it("Rechte: Leser, Bearbeiter, Verwalter, fremde Person, API-Key, privat, Rechteverlust", async () => {
    const { owner, actor, project, repo, target } = await setup();
    const { actor: viewer } = await makeUser();
    const { actor: editor } = await makeUser();
    const { actor: manager } = await makeUser();
    const { actor: stranger } = await makeUser();
    await prisma.projectMember.createMany({
      data: [
        { projectId: project.id, userId: viewer.userId, role: "VIEWER" },
        { projectId: project.id, userId: editor.userId, role: "EDITOR" },
        { projectId: project.id, userId: manager.userId, role: "MANAGER" },
      ],
    });
    const url = pathToFileURL(target).toString();

    const asViewer = await getPushTarget(viewer, repo.id);
    expect(asViewer).toMatchObject({ canConfigure: false, canRun: false, canPull: false });
    expect(JSON.stringify(asViewer)).not.toContain(TOKEN);
    expect(asViewer.target?.url).toBe(url);
    await expect(savePushTarget(viewer, repo.id, { url })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(pushToTargetNow(viewer, repo.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(pullFromPushTarget(viewer, repo.id)).rejects.toBeInstanceOf(AccessDeniedError);

    expect(await getPushTarget(editor, repo.id)).toMatchObject({ canConfigure: false, canRun: true, canPull: true });
    await expect(savePushTarget(editor, repo.id, { url })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(removePushTarget(editor, repo.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(forcePushToTargetNow(editor, repo.id, { confirm: true })).rejects.toBeInstanceOf(AccessDeniedError);
    await pushToTargetNow(editor, repo.id);

    expect(await getPushTarget(manager, repo.id)).toMatchObject({ canConfigure: true });
    await savePushTarget(manager, repo.id, { url, enabled: true });
    await expect(getPushTarget(stranger, repo.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(savePushTarget(stranger, repo.id, { url })).rejects.toBeInstanceOf(NotFoundError);

    // API-Key (WRITE): sehen und „Jetzt übertragen“, aber nie verwalten oder holen.
    const key = await createApiKey(actor, { name: "k", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }], repoWrite: true });
    const keyActor = (await actorFromApiKey(key.secret))!;
    expect(await getPushTarget(keyActor, repo.id)).toMatchObject({ canConfigure: false, canRun: true, canPull: false });
    await expect(savePushTarget(keyActor, repo.id, { url })).rejects.toThrow(/Web-Oberfläche/);
    await expect(pullFromPushTarget(keyActor, repo.id)).rejects.toThrow(/Web-Oberfläche/);
    await expect(forcePushToTargetNow(keyActor, repo.id, { confirm: true })).rejects.toBeInstanceOf(AccessDeniedError);

    // Spiegel haben kein Push-Ziel.
    const mirror = await prisma.repo.create({ data: { projectId: project.id, slug: `sp${counter}`, name: "sp", kind: "MIRROR", remoteUrl: url, createdById: owner.id } });
    await expect(savePushTarget(actor, mirror.id, { url })).rejects.toThrow(/eigene Repos/);

    // Privates Projekt: nur der Eigentümer, kein Manager.
    await prisma.project.update({ where: { id: project.id }, data: { isPrivate: true } });
    expect((await getPushTarget(manager, repo.id)).canConfigure).toBe(false);
    expect((await getPushTarget(actor, repo.id)).canConfigure).toBe(true);
    await prisma.project.update({ where: { id: project.id }, data: { isPrivate: false } });

    // Rechteverlust der einrichtenden Person (zuletzt: manager) → Lauf überträgt nichts.
    await prisma.projectMember.updateMany({ where: { projectId: project.id, userId: manager.userId }, data: { role: "EDITOR" } });
    const lost = await runPushMirror(repo.id, { manual: true });
    expect(lost).toMatchObject({ result: "failed", retry: false });
    expect(lost.result === "failed" && lost.error).toMatch(/nicht mehr verwalten/);
    expect(tipOf(target, "refs/heads/main")).toBeNull();

    await removePushTarget(actor, repo.id);
    expect((await getPushTarget(viewer, repo.id)).target).toBeNull();
    const actions = (await prisma.auditLog.findMany({ where: { entityId: repo.id, action: { startsWith: "repo.push_target." } } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["repo.push_target.create", "repo.push_target.update", "repo.push_target.trigger", "repo.push_target.delete"]));
    for (const a of await prisma.auditLog.findMany({ where: { entityId: repo.id } })) expect(JSON.stringify(a.details)).not.toContain(TOKEN);
  });

  it("Archiv: Push-Ziel ruht (kein Lauf, keine Planung, nichts einrichten)", async () => {
    const { actor, project, repo, gitDir, target } = await setup();
    await prisma.job.deleteMany({ where: { dedupeKey: pushMirrorDedupeKey(repo.id) } });
    await prisma.project.update({ where: { id: project.id }, data: { archivedAt: new Date() } });
    expect(await runPushMirror(repo.id, { manual: true })).toEqual({ result: "skipped", reason: "Projekt archiviert" });
    expect(await requestPushMirror(repo.id)).toBe(false);
    expect(await prisma.job.count({ where: { dedupeKey: pushMirrorDedupeKey(repo.id) } })).toBe(0);
    expect(tipOf(target, "refs/heads/main")).toBeNull();
    await expect(savePushTarget(actor, repo.id, { url: pathToFileURL(target).toString() })).rejects.toBeInstanceOf(ArchivedProjectError);
    await expect(pushToTargetNow(actor, repo.id)).rejects.toBeInstanceOf(ArchivedProjectError);
    await expect(pullFromPushTarget(actor, repo.id)).rejects.toBeInstanceOf(ArchivedProjectError);
    expect((await getPushTarget(actor, repo.id)).canConfigure).toBe(false);
    // Wiederhergestellt: der nächste Schreibvorgang plant wieder ein.
    await prisma.project.update({ where: { id: project.id }, data: { archivedAt: null } });
    expect(await requestPushMirror(repo.id)).toBe(true);
    expect(tipOf(gitDir, "main")).not.toBeNull();
  });

  it("Adress-Schutz: http, interne Adressen, Zugangsdaten in der Adresse; Prüfung auch im Lauf", async () => {
    const { actor, project, repo, owner } = await setup({ withTarget: false });
    delete process.env.GIT_MIRROR_ALLOW_LOCAL;
    for (const url of ["http://example.com/a.git", "https://127.0.0.1/a.git", "https://10.1.2.3/a.git", "https://localhost/a.git", "https://[::1]/a.git", "file:///tmp/a.git"]) {
      await expect(savePushTarget(actor, repo.id, { url, token: TOKEN })).rejects.toBeInstanceOf(ValidationError);
    }
    await expect(savePushTarget(actor, repo.id, { url: "https://nutzer:passwort@example.com/a.git" })).rejects.toThrow(/Zugangsdaten/);
    // Alter oder untergeschobener Eintrag: der Lauf prüft erneut.
    const other = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: `x${++counter}` });
    const wd = newWorkdir();
    commit(wd, "a.txt", "a\n");
    git(["push", "-q", repoGitDir(other.id), "main"], wd);
    await prisma.repoPushTarget.create({ data: { repoId: other.id, url: "https://localhost/a.git", configuredById: owner.id } });
    const res = await runPushMirror(other.id, { manual: true });
    expect(res).toMatchObject({ result: "failed", error: expect.stringMatching(/Interne Adressen/) });
  });

  it("Token: weder im Log noch im Fehlertext noch in .git/config oder in Ausgaben", async () => {
    const { actor, repo, gitDir, target } = await setup();
    const logs: string[] = [];
    await runPushMirror(repo.id, { manual: true, log: (m) => logs.push(m) });
    // Ziel verschwindet → Fehler
    rmSync(target, { recursive: true, force: true });
    const failed = await runPushMirror(repo.id, { manual: true, log: (m) => logs.push(m) });
    expect(failed.result).toBe("failed");
    const row = await prisma.repoPushTarget.findUniqueOrThrow({ where: { repoId: repo.id } });
    expect(row.tokenEnc).not.toContain(TOKEN);
    expect(row.lastError).toBeTruthy();
    expect(row.lastError).not.toContain(TOKEN);
    expect(logs.join("\n")).not.toContain(TOKEN);
    expect(readFileSync(path.join(gitDir, "config"), "utf8")).not.toMatch(new RegExp(`${TOKEN}|remote|extraheader`, "i"));
    expect(JSON.stringify(await getRepo(actor, repo.id))).not.toContain(TOKEN);
    expect(JSON.stringify(await getPushTarget(actor, repo.id))).not.toContain(TOKEN);
  });

  it("MCP: Stand lesbar (ohne Token), kein Werkzeug zum Einrichten; commit_repo_files plant die Übertragung", async () => {
    resetMcpLimits();
    resetRateLimits();
    const { actor, project, repo, target } = await setup();
    await runPushMirror(repo.id, { manual: true });
    await prisma.job.deleteMany({ where: { dedupeKey: pushMirrorDedupeKey(repo.id) } });
    const key = await createApiKey(actor, { name: "mcp", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }], repoWrite: true });
    const client = new Client({ name: "vitest", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("http://localhost:3460/api/mcp"), {
        fetch: (input, init) => handleMcpPost(new Request(input, init)),
        requestInit: { headers: { Authorization: `Bearer ${key.secret}` } },
      }),
    );
    try {
      const names = (await client.listTools()).tools.map((t) => t.name);
      expect(names.filter((n) => /push/i.test(n))).toEqual([]);
      const res = (await client.callTool({ name: "list_repos", arguments: { project: project.slug } })) as CallToolResult;
      const text = res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
      expect(text).toContain(`push target ${pathToFileURL(target).toString()} (up to date`);
      expect(JSON.stringify(res)).not.toContain(TOKEN);
      const data = res.structuredContent as { repos: Array<{ id: string; pushTarget: { status: string } | null }> };
      expect(data.repos.find((r) => r.id === repo.id)?.pushTarget?.status).toBe("OK");

      const tip = tipOf(repoGitDir(repo.id), "main")!;
      const c = (await client.callTool({
        name: "commit_repo_files",
        arguments: { repo_id: repo.id, base_commit: tip, message: "über MCP", files: [{ path: "neu.txt", content: "neu\n" }] },
      })) as CallToolResult;
      expect(c.isError).toBeFalsy();
      const job = await prisma.job.findFirst({ where: { dedupeKey: pushMirrorDedupeKey(repo.id), status: "PENDING" } });
      expect(job?.type).toBe("git.push-mirror");
      // Ruhezeit: nicht sofort fällig.
      expect(job!.runAt.getTime()).toBeGreaterThan(Date.now() + 5_000);
      expect(await runPushMirror(repo.id)).toMatchObject({ result: "ok", pushed: true });
      expect(tipOf(target, "refs/heads/main")).toBe(tipOf(repoGitDir(repo.id), "main"));
    } finally {
      await client.close();
    }
  });

  describe("GitHub-Pull-Request (Schein-API)", () => {
    let server: Server;
    let base = "";
    let mode: "ok" | "forbidden" = "ok";
    const pulls: Array<{ number: number; head: string; base: string }> = [];
    const seen: Array<{ method: string; url: string; auth: string | undefined }> = [];

    function handler(req: IncomingMessage, res: ServerResponse) {
      let body = "";
      req.on("data", (d: Buffer) => (body += d.toString("utf8")));
      req.on("end", () => {
        seen.push({ method: req.method ?? "", url: req.url ?? "", auth: req.headers.authorization });
        res.setHeader("Content-Type", "application/json");
        if (mode === "forbidden") {
          res.statusCode = 403;
          res.end(JSON.stringify({ message: "Resource not accessible by personal access token" }));
          return;
        }
        if (req.method === "GET" && req.url?.startsWith("/repos/eigner/ziel/pulls")) {
          const q = new URL(req.url, "http://x").searchParams;
          const open = pulls.filter((p) => `eigner:${p.head}` === q.get("head") && p.base === q.get("base"));
          res.end(JSON.stringify(open.map((p) => ({ html_url: `https://github.com/eigner/ziel/pull/${p.number}`, number: p.number }))));
          return;
        }
        if (req.method === "POST" && req.url === "/repos/eigner/ziel/pulls") {
          const b = JSON.parse(body) as { head: string; base: string; title: string };
          const n = pulls.length + 1;
          pulls.push({ number: n, head: b.head, base: b.base });
          res.statusCode = 201;
          res.end(JSON.stringify({ html_url: `https://github.com/eigner/ziel/pull/${n}`, number: n }));
          return;
        }
        res.statusCode = 404;
        res.end("{}");
      });
    }

    it("angelegt, wiederverwendet, 403 → Hinweis mit Link", async () => {
      server = createServer(handler);
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      try {
        const { actor, repo, gitDir, wd, target } = await setup();
        const github = { apiBase: base, repo: { owner: "eigner", name: "ziel" } };
        await runPushMirror(repo.id, { manual: true, github });
        foreignCommit(target, "f.txt");
        commit(wd, "m.txt", "m\n");
        git(["push", "-q", gitDir, "main"], wd);

        const first = await runPushMirror(repo.id, { github });
        expect(first).toMatchObject({ result: "diverged", pullRequestUrl: "https://github.com/eigner/ziel/pull/1", actionUrl: null });
        expect(pulls).toHaveLength(1);
        expect(pulls[0]).toMatchObject({ head: "brain/main", base: "main" });
        expect(seen.every((s) => s.auth === `Bearer ${TOKEN}`)).toBe(true);

        commit(wd, "m2.txt", "m2\n");
        git(["push", "-q", gitDir, "main"], wd);
        const second = await runPushMirror(repo.id, { github });
        expect(second).toMatchObject({ result: "diverged", pullRequestUrl: "https://github.com/eigner/ziel/pull/1" });
        expect(pulls).toHaveLength(1);
        expect((await getPushTarget(actor, repo.id)).target?.pullRequestUrl).toBe("https://github.com/eigner/ziel/pull/1");

        mode = "forbidden";
        commit(wd, "m3.txt", "m3\n");
        git(["push", "-q", gitDir, "main"], wd);
        const denied = await runPushMirror(repo.id, { github });
        expect(denied).toMatchObject({ result: "diverged", sidePushed: true, pullRequestUrl: null, actionUrl: "https://github.com/eigner/ziel/compare/main...brain/main?expand=1" });
        expect(denied.result === "diverged" && denied.note).toMatch(/Pull Request bitte selbst anlegen/);
        expect(JSON.stringify(denied)).not.toContain(TOKEN);
        expect((await getPushTarget(actor, repo.id)).target?.status).toBe("DIVERGED");
      } finally {
        await new Promise<void>((r) => server.close(() => r()));
      }
    });
  });
});
