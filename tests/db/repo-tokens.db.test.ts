/**
 * Repo-Zugriffstokens mit Datenbank und echtem git-Client: Dienste
 * (anlegen, auflisten, widerrufen, löschen, Rechte, Obergrenze, Audit), Git-HTTP
 * (lesen, schreiben, falsches Repo, abgelaufen, widerrufen, Rolle entzogen,
 * Spiegel, Archiv, gesperrt, verschoben, gelöscht), Bearer an `/api/mcp`
 * abgelehnt, Aufräumen.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readableScope, requireContentRole, requireGitRepoRole, type Actor } from "@/lib/access";
import { REPO_TOKEN_MAX_ACTIVE } from "@/lib/auth/repo-token-format";
import { REMOTE_ADDR_HEADER } from "@/lib/client-ip";
import { AccessDeniedError, ArchivedProjectError, NotFoundError, ValidationError } from "@/lib/errors";
import { handleGitHttp } from "@/lib/git/http";
import { runMirrorSync } from "@/lib/git/mirror";
import { actorFromRepoToken, createRepoToken, deleteEndedRepoTokens, deleteRepoToken, listRepoTokens, purgeRepoTokens, revokeRepoToken } from "@/lib/git/repo-tokens";
import { createRepo, deleteRepo, getRepoFile, moveRepo } from "@/lib/git/service";
import { prisma } from "@/lib/prisma";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

// ---------------------------------------------------------------------------
// git-Client für die Tests (eigene, leere Konfiguration; wie git.db.test.ts)
// ---------------------------------------------------------------------------

const work = mkdtempSync(path.join(tmpdir(), "db-repo-token-"));
const clientHome = path.join(work, "home");
mkdirSync(clientHome, { recursive: true });
writeFileSync(
  path.join(clientHome, ".gitconfig"),
  "[user]\n\tname = Test\n\temail = test@example.invalid\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n",
);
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
  GCM_INTERACTIVE: "never",
} as unknown as NodeJS.ProcessEnv;

function git(args: string[], cwd: string) {
  const r = spawnSync("git", args, { cwd, env: clientEnv, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r;
}

/** Asynchron — der Server läuft im selben Prozess (spawnSync blockierte ihn). */
function gitAsync(args: string[], cwd: string, ok = true): Promise<{ status: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd, env: clientEnv });
    let stderr = "";
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.stdout.resume();
    child.on("error", reject);
    child.on("close", (status) => {
      if (ok && status !== 0) reject(new Error(`git ${args.join(" ")}: ${stderr}`));
      else resolve({ status, stderr });
    });
  });
}

function commitFile(dir: string, file: string, content: string, msg: string) {
  writeFileSync(path.join(dir, file), content);
  git(["add", "-A"], dir);
  git(["commit", "-q", "-m", msg], dir);
}

let n = 0;
const dirName = (label: string) => path.join(work, `${label}-${++n}`);

afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

describe.skipIf(!hasTestDb)("Repo-Zugriffstokens", () => {
  let server: Server;
  let base = "";
  beforeAll(async () => {
    server = createServer((req, res) => {
      Promise.resolve(handleGitHttp(req, res)).catch((err) => {
        console.error(err);
        if (!res.headersSent) res.statusCode = 500;
        res.end();
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  const urlWith = (secret: string, projectSlug: string, repoSlug: string) => `${base.replace("http://", `http://token:${secret}@`)}/git/${projectSlug}/${repoSlug}.git`;
  const basic = (secret: string) => ({ Authorization: `Basic ${Buffer.from(`token:${secret}`).toString("base64")}` });
  const refs = (projectSlug: string, repoSlug: string, secret: string, service = "git-upload-pack") =>
    fetch(`${base}/git/${projectSlug}/${repoSlug}.git/info/refs?service=${service}`, { headers: basic(secret) });

  async function setup() {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["thema"]);
    const repo = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "werkzeug" });
    return { owner, actor, project, repo };
  }

  it("Dienste: anlegen (Klartext einmal, nur Hash gespeichert), Rechte, Liste, Widerruf, Audit", async () => {
    const { actor, project, repo } = await setup();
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

    const t = await createRepoToken(editor, repo.id, { name: "Cloud", access: "WRITE", days: 7 });
    expect(t.secret).toMatch(/^dbr_[A-Za-z0-9_-]{48}$/);
    expect(t.expiresAt.getTime() - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    const row = await prisma.repoToken.findUniqueOrThrow({ where: { id: t.id } });
    expect(JSON.stringify(row)).not.toContain(t.secret);
    expect(row.prefix).toBe(t.secret.slice(0, 12));
    const createAudit = await prisma.auditLog.findFirstOrThrow({ where: { action: "repo_token.create", entityId: t.id } });
    expect(createAudit.channel).toBe("WEB");
    expect(createAudit.projectId).toBe(project.id);
    expect(JSON.stringify(createAudit.details)).not.toContain(t.secret);

    // Standard-Gültigkeit 30 Tage
    const d = await createRepoToken(viewer, repo.id, { name: "Lesen", access: "READ" });
    expect(Math.round((d.expiresAt.getTime() - Date.now()) / 86_400_000)).toBe(30);

    // Leser: nur Lese-Token; Fremder: nicht gefunden; ungültige Gültigkeit
    await expect(createRepoToken(viewer, repo.id, { name: "x", access: "WRITE" })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(createRepoToken(stranger, repo.id, { name: "x", access: "READ" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(createRepoToken(editor, repo.id, { name: "x", access: "READ", days: 2 })).rejects.toThrow();
    await expect(createRepoToken(editor, repo.id, { name: " ", access: "READ" })).rejects.toThrow();

    // API-Key und Token dürfen nicht anlegen, auflisten, widerrufen
    const keyActor: Actor = { kind: "apiKey", userId: editor.userId, userRole: "USER", apiKeyId: "k", scopes: [{ projectId: project.id, access: "WRITE" }] };
    await expect(createRepoToken(keyActor, repo.id, { name: "x", access: "READ" })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(listRepoTokens(keyActor, repo.id)).rejects.toBeInstanceOf(AccessDeniedError);
    const tokenActor = await actorFromRepoToken(t.secret);
    expect(tokenActor).not.toBeNull();
    await expect(createRepoToken(tokenActor!, repo.id, { name: "x", access: "READ" })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(revokeRepoToken(keyActor, t.id)).rejects.toBeInstanceOf(AccessDeniedError);

    // Liste: eigene bzw. als Verwalter alle (mit Ersteller), nie Hash
    const asEditor = await listRepoTokens(editor, repo.id);
    expect(asEditor.tokens.map((x) => x.name)).toEqual(["Cloud"]);
    expect(asEditor.canManageAll).toBe(false);
    expect(asEditor.canCreateWrite).toBe(true);
    const asViewer = await listRepoTokens(viewer, repo.id);
    expect(asViewer.tokens.map((x) => x.name)).toEqual(["Lesen"]);
    expect(asViewer.canCreateWrite).toBe(false);
    const asManager = await listRepoTokens(manager, repo.id);
    expect(asManager.canManageAll).toBe(true);
    expect(asManager.tokens.map((x) => x.name).sort()).toEqual(["Cloud", "Lesen"]);
    expect(asManager.tokens.every((x) => x.creator !== null && !x.own)).toBe(true);
    expect(JSON.stringify(asManager)).not.toMatch(/tokenHash|dbr_[A-Za-z0-9_-]{48}/);
    const asOwner = await listRepoTokens(actor, repo.id);
    expect(asOwner.tokens).toHaveLength(2);
    await expect(listRepoTokens(stranger, repo.id)).rejects.toBeInstanceOf(NotFoundError);

    // Widerrufen: Bearbeiter kein fremdes, Verwalter jedes, Fremder „nicht gefunden“
    await expect(revokeRepoToken(editor, d.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(revokeRepoToken(stranger, d.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(revokeRepoToken(editor, "gibt-es-nicht")).rejects.toBeInstanceOf(NotFoundError);
    await revokeRepoToken(manager, d.id);
    await revokeRepoToken(manager, d.id); // zweimal still
    expect((await listRepoTokens(viewer, repo.id)).tokens[0].state).toBe("revoked");
    const revAudit = await prisma.auditLog.findMany({ where: { action: "repo_token.revoke", entityId: d.id } });
    expect(revAudit).toHaveLength(1);
    expect(revAudit[0].details).toMatchObject({ ownerId: viewer.userId, name: "Lesen" });
    await revokeRepoToken(editor, t.id);
    expect(await actorFromRepoToken(t.secret)).toBeNull();
  });

  it("Löschen: eigene in jedem Zustand, danach ungültig; Rechte wie beim Widerrufen; Audit ohne Hash", async () => {
    const { actor, project, repo } = await setup();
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
    const other = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "nebenan" });

    // Eigenes aktives Token: gelöscht → Zeile weg, sofort ungültig (Dienst und Git-HTTP)
    const active = await createRepoToken(viewer, repo.id, { name: "aktiv", access: "READ" });
    expect((await refs(project.slug, repo.slug, active.secret)).status).toBe(200);
    await deleteRepoToken(viewer, active.id);
    expect(await prisma.repoToken.count({ where: { id: active.id } })).toBe(0);
    expect(await actorFromRepoToken(active.secret)).toBeNull();
    expect((await refs(project.slug, repo.slug, active.secret)).status).toBe(401);
    const delAudit = await prisma.auditLog.findMany({ where: { action: "repo_token.delete", entityId: active.id } });
    expect(delAudit).toHaveLength(1);
    expect(delAudit[0].channel).toBe("WEB");
    expect(delAudit[0].projectId).toBe(project.id);
    expect(delAudit[0].details).toMatchObject({ repoId: repo.id, name: "aktiv", prefix: active.prefix, state: "active", wasActive: true });
    expect(delAudit[0].details).not.toHaveProperty("ownerId");
    expect(JSON.stringify(delAudit[0].details)).not.toContain(active.secret);
    expect(JSON.stringify(delAudit[0].details)).not.toMatch(/[0-9a-f]{64}/);
    // Zweites Löschen: nicht mehr da → 404
    await expect(deleteRepoToken(viewer, active.id)).rejects.toBeInstanceOf(NotFoundError);

    // Abgelaufen und widerrufen: ebenfalls löschbar, Audit nennt den Zustand
    const expired = await createRepoToken(viewer, repo.id, { name: "abgelaufen", access: "READ" });
    await prisma.repoToken.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const revoked = await createRepoToken(viewer, repo.id, { name: "widerrufen", access: "READ" });
    await revokeRepoToken(viewer, revoked.id);
    await deleteRepoToken(viewer, expired.id);
    await deleteRepoToken(viewer, revoked.id);
    expect((await listRepoTokens(viewer, repo.id)).tokens).toHaveLength(0);
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: "repo_token.delete", entityId: expired.id } })).details).toMatchObject({ state: "expired", wasActive: false });
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: "repo_token.delete", entityId: revoked.id } })).details).toMatchObject({ state: "revoked", wasActive: false });

    // Fremdes Token: Bearbeiter/Leser/Fremder → 404 ohne Auskunft, Token bleibt gültig
    const foreign = await createRepoToken(editor, repo.id, { name: "fremd", access: "WRITE" });
    await expect(deleteRepoToken(viewer, foreign.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteRepoToken(stranger, foreign.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteRepoToken(editor, "gibt-es-nicht")).rejects.toBeInstanceOf(NotFoundError);
    // Akteure ohne Web-Sitzung: API-Key (auch mit Schreibrecht) und das Token selbst
    const keyActor: Actor = { kind: "apiKey", userId: editor.userId, userRole: "USER", apiKeyId: "k", scopes: [{ projectId: project.id, access: "WRITE" }] };
    await expect(deleteRepoToken(keyActor, foreign.id)).rejects.toBeInstanceOf(AccessDeniedError);
    const tokenActor = (await actorFromRepoToken(foreign.secret))!;
    await expect(deleteRepoToken(tokenActor, foreign.id)).rejects.toBeInstanceOf(AccessDeniedError);
    expect(await actorFromRepoToken(foreign.secret)).not.toBeNull();

    // Verwalter des Orts löscht fremdes Token; Audit nennt den Eigentümer
    await deleteRepoToken(manager, foreign.id);
    expect(await actorFromRepoToken(foreign.secret)).toBeNull();
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: "repo_token.delete", entityId: foreign.id } })).details).toMatchObject({ ownerId: editor.userId, wasActive: true });

    // Token eines anderen Repos am selben Ort: Bearbeiter (nicht Ersteller) nicht, Ersteller schon
    const elsewhere = await createRepoToken(actor, other.id, { name: "nebenan", access: "READ" });
    await expect(deleteRepoToken(editor, elsewhere.id)).rejects.toBeInstanceOf(NotFoundError);
    await deleteRepoToken(actor, elsewhere.id);

    // Rolle entzogen: eigenes Token nicht mehr verwaltbar (wie beim Widerrufen) — das Token wirkt dann ohnehin nicht
    const lost = await createRepoToken(editor, repo.id, { name: "entzogen", access: "READ" });
    await prisma.projectMember.delete({ where: { projectId_userId: { projectId: project.id, userId: editor.userId } } });
    await expect(revokeRepoToken(editor, lost.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteRepoToken(editor, lost.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await refs(project.slug, repo.slug, lost.secret)).status).toBe(404);
    await deleteRepoToken(manager, lost.id);
  });

  it("Löschen im Archiv geht; Obergrenze: gelöschtes Token gibt den Platz frei", async () => {
    const { actor, project, repo } = await setup();
    for (let i = 0; i < REPO_TOKEN_MAX_ACTIVE; i++) await createRepoToken(actor, repo.id, { name: `t${i}`, access: "READ", days: 1 });
    await expect(createRepoToken(actor, repo.id, { name: "zu viel", access: "READ" })).rejects.toBeInstanceOf(ValidationError);
    const first = await prisma.repoToken.findFirstOrThrow({ where: { repoId: repo.id, name: "t0" } });
    await deleteRepoToken(actor, first.id);
    await createRepoToken(actor, repo.id, { name: "wieder frei", access: "READ" });

    await prisma.project.update({ where: { id: project.id }, data: { archivedAt: new Date() } });
    const second = await prisma.repoToken.findFirstOrThrow({ where: { repoId: repo.id, name: "t1" } });
    await deleteRepoToken(actor, second.id);
    expect(await prisma.repoToken.count({ where: { id: second.id } })).toBe(0);
  });

  it("Alle beendeten löschen: nur beendete, nur verwaltbare, nur dieses Repo; aktive bleiben gültig; Audit je Token", async () => {
    const { actor, project, repo } = await setup();
    const { actor: viewer } = await makeUser();
    const { actor: manager } = await makeUser();
    const { actor: stranger } = await makeUser();
    await prisma.projectMember.createMany({
      data: [
        { projectId: project.id, userId: viewer.userId, role: "VIEWER" },
        { projectId: project.id, userId: manager.userId, role: "MANAGER" },
      ],
    });
    const other = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "andere" });
    const past = { expiresAt: new Date(Date.now() - 1000) };

    // Leser: eigenes aktives, eigenes abgelaufenes, eigenes widerrufenes
    const vActive = await createRepoToken(viewer, repo.id, { name: "v-aktiv", access: "READ" });
    const vExpired = await createRepoToken(viewer, repo.id, { name: "v-abgelaufen", access: "READ" });
    await prisma.repoToken.update({ where: { id: vExpired.id }, data: past });
    const vRevoked = await createRepoToken(viewer, repo.id, { name: "v-widerrufen", access: "READ" });
    await revokeRepoToken(viewer, vRevoked.id);
    // Fremdes beendetes Token am selben Repo (Eigentümer) und beendetes am anderen Repo
    const oExpired = await createRepoToken(actor, repo.id, { name: "o-abgelaufen", access: "READ" });
    await prisma.repoToken.update({ where: { id: oExpired.id }, data: past });
    const oActive = await createRepoToken(actor, repo.id, { name: "o-aktiv", access: "WRITE" });
    const vOther = await createRepoToken(viewer, other.id, { name: "v-anderes", access: "READ" });
    await revokeRepoToken(viewer, vOther.id);

    // Ohne Web-Sitzung oder ohne Leserecht: wie beim Einzel-Löschen
    const keyActor: Actor = { kind: "apiKey", userId: manager.userId, userRole: "USER", apiKeyId: "k", scopes: [{ projectId: project.id, access: "WRITE" }] };
    await expect(deleteEndedRepoTokens(keyActor, repo.id)).rejects.toBeInstanceOf(AccessDeniedError);
    const tokenActor = (await actorFromRepoToken(oActive.secret))!;
    await expect(deleteEndedRepoTokens(tokenActor, repo.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(deleteEndedRepoTokens(stranger, repo.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteEndedRepoTokens(viewer, "gibt-es-nicht")).rejects.toBeInstanceOf(NotFoundError);

    // Leser löscht nur seine beendeten an diesem Repo
    expect(await deleteEndedRepoTokens(viewer, repo.id)).toBe(2);
    const left = (await prisma.repoToken.findMany({ where: { repoId: { in: [repo.id, other.id] } }, select: { id: true } })).map((r) => r.id).sort();
    expect(left).toEqual([vActive.id, oExpired.id, oActive.id, vOther.id].sort());
    expect(await actorFromRepoToken(vActive.secret)).not.toBeNull();
    expect((await refs(project.slug, repo.slug, vActive.secret)).status).toBe(200);
    const bulkAudit = await prisma.auditLog.findMany({ where: { action: "repo_token.delete", entityId: { in: [vExpired.id, vRevoked.id] } } });
    expect(bulkAudit).toHaveLength(2);
    expect(bulkAudit.every((a) => (a.details as { bulk?: boolean; wasActive?: boolean }).bulk === true && (a.details as { wasActive?: boolean }).wasActive === false)).toBe(true);
    // Nichts mehr da → 0
    expect(await deleteEndedRepoTokens(viewer, repo.id)).toBe(0);

    // Verwalter: auch fremde beendete, aktive nie
    expect(await deleteEndedRepoTokens(manager, repo.id)).toBe(1);
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: "repo_token.delete", entityId: oExpired.id } })).details).toMatchObject({ ownerId: actor.userId, bulk: true });
    expect(await actorFromRepoToken(oActive.secret)).not.toBeNull();
    expect(await prisma.repoToken.count({ where: { id: { in: [vActive.id, oActive.id, vOther.id] } } })).toBe(3);

    // „Beendet“ zum Zeitpunkt des Löschens: ein Token, das erst später abläuft, bleibt
    const soon = await createRepoToken(viewer, repo.id, { name: "bald", access: "READ" });
    await prisma.repoToken.update({ where: { id: soon.id }, data: { expiresAt: new Date(Date.now() + 60_000) } });
    expect(await deleteEndedRepoTokens(viewer, repo.id)).toBe(0);
    expect(await deleteEndedRepoTokens(viewer, repo.id, new Date(Date.now() + 120_000))).toBe(1);

    // Archiv: geht weiterhin
    await prisma.project.update({ where: { id: project.id }, data: { archivedAt: new Date() } });
    await revokeRepoToken(viewer, vActive.id);
    expect(await deleteEndedRepoTokens(viewer, repo.id)).toBe(1);
  });

  it("privates Projekt: Admin ohne Mitgliedschaft löscht kein Token (404)", async () => {
    const { actor, project, repo } = await setup();
    const t = await createRepoToken(actor, repo.id, { name: "privat", access: "READ" });
    await prisma.project.update({ where: { id: project.id }, data: { isPrivate: true } });
    const { actor: admin } = await makeUser("ADMIN");
    await expect(revokeRepoToken(admin, t.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteRepoToken(admin, t.id)).rejects.toBeInstanceOf(NotFoundError);
    await prisma.repoToken.update({ where: { id: t.id }, data: { revokedAt: new Date() } });
    await expect(deleteEndedRepoTokens(admin, repo.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.repoToken.count({ where: { id: t.id } })).toBe(1);
  });

  it("Obergrenze aktiver Tokens je Person und Repo", async () => {
    const { actor, repo } = await setup();
    for (let i = 0; i < REPO_TOKEN_MAX_ACTIVE; i++) await createRepoToken(actor, repo.id, { name: `t${i}`, access: "READ", days: 1 });
    await expect(createRepoToken(actor, repo.id, { name: "zu viel", access: "READ" })).rejects.toBeInstanceOf(ValidationError);
    const first = await prisma.repoToken.findFirstOrThrow({ where: { repoId: repo.id, name: "t0" } });
    await revokeRepoToken(actor, first.id);
    await createRepoToken(actor, repo.id, { name: "wieder frei", access: "READ" });
  });

  it("Spiegel: nur Lese-Tokens, Push abgelehnt; Archiv: kein Schreib-Token, Push gesperrt, clone bleibt", async () => {
    const { actor, project, repo } = await setup();
    // Inhalt für den Spiegel
    const src = dirName("src");
    mkdirSync(src, { recursive: true });
    git(["init", "-q"], src);
    commitFile(src, "a.txt", "a\n", "a");
    process.env.GIT_MIRROR_ALLOW_LOCAL = "e2e-only";
    try {
      const mirror = await createRepo(actor, { kind: "MIRROR", projectId: project.id, name: "spiegel", remoteUrl: pathToFileURL(src).toString(), syncIntervalMinutes: 0 });
      expect((await runMirrorSync(mirror.id)).result).toBe("synced");
      await expect(createRepoToken(actor, mirror.id, { name: "w", access: "WRITE" })).rejects.toThrow(/Spiegel/);
      const r = await createRepoToken(actor, mirror.id, { name: "r", access: "READ" });
      const dir = dirName("mirror-clone");
      await gitAsync(["clone", "-q", urlWith(r.secret, project.slug, mirror.slug), dir], work);
      commitFile(dir, "b.txt", "b\n", "b");
      const denied = await gitAsync(["push", "-q", "origin", "main"], dir, false);
      expect(denied.status).not.toBe(0);
      expect(denied.stderr).toMatch(/Spiegel/);
    } finally {
      delete process.env.GIT_MIRROR_ALLOW_LOCAL;
    }

    const w = await createRepoToken(actor, repo.id, { name: "w", access: "WRITE" });
    const dir = dirName("arch");
    await gitAsync(["clone", "-q", urlWith(w.secret, project.slug, repo.slug), dir], work);
    commitFile(dir, "a.txt", "a\n", "a");
    await prisma.project.update({ where: { id: project.id }, data: { archivedAt: new Date() } });
    await expect(createRepoToken(actor, repo.id, { name: "w2", access: "WRITE" })).rejects.toBeInstanceOf(ArchivedProjectError);
    await createRepoToken(actor, repo.id, { name: "r2", access: "READ" });
    const archived = await gitAsync(["push", "-q", "origin", "main"], dir, false);
    expect(archived.status).not.toBe(0);
    expect(archived.stderr).toMatch(/archiviert/);
    expect((await refs(project.slug, repo.slug, w.secret)).status).toBe(200);
    // Widerrufen geht auch im Archiv
    await revokeRepoToken(actor, w.id);
  });

  it("Git-HTTP: lesen, schreiben, falsches Repo, abgelaufen, widerrufen, Rolle entzogen, gesperrt", async () => {
    const { actor, project, repo } = await setup();
    const { user: editorUser, actor: editor } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: editor.userId, role: "EDITOR" } });
    const other = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "anderes" });

    const write = await createRepoToken(editor, repo.id, { name: "Schreiben", access: "WRITE" });
    const read = await createRepoToken(editor, repo.id, { name: "Lesen", access: "READ" });

    // Klonen (leer), committen, pushen
    const dir = dirName("w");
    await gitAsync(["clone", "-q", urlWith(write.secret, project.slug, repo.slug), dir], work);
    commitFile(dir, "hallo.txt", "Hallo\n", "Hallo");
    await gitAsync(["push", "-q", "origin", "main"], dir);
    expect((await getRepoFile(actor, repo.id, { path: "hallo.txt" })).text).toBe("Hallo\n");
    const push = await prisma.auditLog.findFirstOrThrow({ where: { action: "repo.push", entityId: repo.id } });
    expect(push.channel).toBe("REPO_TOKEN");
    expect(push.userId).toBe(editorUser.id);
    expect(push.apiKeyId).toBeNull();
    expect(push.details).toMatchObject({ repoToken: { id: write.id, name: "Schreiben", prefix: write.prefix } });
    expect(JSON.stringify(push.details)).not.toContain(write.secret);
    // Nacharbeiten wie bei jedem Push
    expect(await prisma.job.count({ where: { dedupeKey: `index:REPO:${repo.id}`, status: "PENDING" } })).toBe(1);
    // lastUsedAt gesetzt
    expect((await prisma.repoToken.findUniqueOrThrow({ where: { id: write.id } })).lastUsedAt).not.toBeNull();

    // Lese-Token: klonen ja, pushen nein
    const rdir = dirName("r");
    await gitAsync(["clone", "-q", urlWith(read.secret, project.slug, repo.slug), rdir], work);
    commitFile(rdir, "b.txt", "b\n", "b");
    const denied = await gitAsync(["push", "-q", "origin", "main"], rdir, false);
    expect(denied.status).not.toBe(0);
    expect(denied.stderr).toMatch(/Kein Schreibrecht/);
    const directPost = await fetch(`${base}/git/${project.slug}/${repo.slug}.git/git-receive-pack`, { method: "POST", headers: basic(read.secret) });
    expect(directPost.status).toBe(403);

    // Anderes Repo (sichtbar für die Person): wie unsichtbar → 404, gleiche Antwort wie ein unbekanntes Repo
    const wrongRepo = await refs(project.slug, other.slug, write.secret);
    const unknownRepo = await refs(project.slug, "gibt-es-nicht", write.secret);
    expect(wrongRepo.status).toBe(404);
    expect(await wrongRepo.text()).toBe(await unknownRepo.text());
    expect((await refs(project.slug, other.slug, write.secret, "git-receive-pack")).status).toBe(404);

    // Unbekannt / falsches Format → 401
    expect((await refs(project.slug, repo.slug, `dbr_${"A".repeat(48)}`)).status).toBe(401);
    expect((await refs(project.slug, repo.slug, "dbr_kurz")).status).toBe(401);

    // Rolle entzogen → sofort 404 (wie unsichtbar); zurückgegeben → wieder da
    await prisma.projectMember.update({ where: { projectId_userId: { projectId: project.id, userId: editor.userId } }, data: { role: "VIEWER" } });
    commitFile(dir, "c.txt", "c\n", "c");
    const viewerPush = await gitAsync(["push", "-q", "origin", "main"], dir, false);
    expect(viewerPush.status).not.toBe(0);
    expect(viewerPush.stderr).toMatch(/Kein Schreibrecht/);
    await prisma.projectMember.delete({ where: { projectId_userId: { projectId: project.id, userId: editor.userId } } });
    expect((await refs(project.slug, repo.slug, read.secret)).status).toBe(404);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: editor.userId, role: "EDITOR" } });
    expect((await refs(project.slug, repo.slug, read.secret)).status).toBe(200);

    // Gesperrt → 401
    await prisma.user.update({ where: { id: editor.userId }, data: { status: "BLOCKED" } });
    expect((await refs(project.slug, repo.slug, read.secret)).status).toBe(401);
    await prisma.user.update({ where: { id: editor.userId }, data: { status: "ACTIVE" } });

    // Abgelaufen → 401
    await prisma.repoToken.update({ where: { id: read.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await refs(project.slug, repo.slug, read.secret)).status).toBe(401);

    // Widerrufen → 401
    await revokeRepoToken(editor, write.id);
    expect((await refs(project.slug, repo.slug, write.secret)).status).toBe(401);
  });

  it("verschoben: Token folgt dem Repo, Rechte am neuen Ort; gelöscht: Token weg", async () => {
    const { owner, actor, project, repo } = await setup();
    const target = await makeProject(owner.id);
    const { actor: member } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: member.userId, role: "EDITOR" } });
    const t = await createRepoToken(member, repo.id, { name: "m", access: "READ" });
    const o = await createRepoToken(actor, repo.id, { name: "o", access: "READ" });

    // Topic desselben Projekts: Adresse gleich, weiter erreichbar
    const topicId = project.topics[0].id;
    await moveRepo(actor, repo.id, { topicId });
    expect((await refs(project.slug, repo.slug, t.secret)).status).toBe(200);

    // Anderes Projekt, in dem die Person nichts darf: 404 an der neuen Adresse, alte Adresse 404
    await moveRepo(actor, repo.id, { projectId: target.id, topicId: null });
    expect((await refs(target.slug, repo.slug, t.secret)).status).toBe(404);
    expect((await refs(project.slug, repo.slug, t.secret)).status).toBe(404);
    // Eigentümer des Ziels: Token geht an der neuen Adresse
    expect((await refs(target.slug, repo.slug, o.secret)).status).toBe(200);

    // Gelöscht → Tokens mit weg, 401
    await deleteRepo(actor, repo.id);
    expect(await prisma.repoToken.count({ where: { id: { in: [t.id, o.id] } } })).toBe(0);
    expect((await refs(target.slug, repo.slug, o.secret)).status).toBe(401);
  });

  it("privates Projekt: Admin ohne Mitgliedschaft legt nichts an und gewinnt über ein Token nichts", async () => {
    const { project, repo } = await setup();
    await prisma.project.update({ where: { id: project.id }, data: { isPrivate: true } });
    const { user: adminUser, actor: admin } = await makeUser("ADMIN");
    await expect(createRepoToken(admin, repo.id, { name: "a", access: "READ" })).rejects.toBeInstanceOf(NotFoundError);
    // Selbst ein (direkt eingetragenes) Token des Admins sieht nichts
    const fake = await prisma.repoToken.create({
      data: { repoId: repo.id, userId: adminUser.id, name: "x", tokenHash: randomBytes(32).toString("hex"), prefix: "dbr_x", access: "WRITE", expiresAt: new Date(Date.now() + 86_400_000) },
    });
    const tokenActor: Actor = { kind: "repoToken", userId: adminUser.id, userRole: "ADMIN", repoTokenId: fake.id, repoId: repo.id, access: "WRITE", tokenName: "x", tokenPrefix: "dbr_x" };
    await expect(requireGitRepoRole(tokenActor, { id: repo.id, projectId: project.id, topicId: null, kind: "HOSTED" }, "VIEWER")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("Token-Akteur darf außerhalb von Git nichts (Inhalte, Suche) und gilt nicht als Bearer an /api/mcp", async () => {
    const { actor, project, repo } = await setup();
    const t = await createRepoToken(actor, repo.id, { name: "t", access: "WRITE" });
    const tokenActor = (await actorFromRepoToken(t.secret))!;
    expect(tokenActor.kind).toBe("repoToken");
    await expect(requireContentRole(tokenActor, { projectId: project.id }, "VIEWER")).rejects.toBeInstanceOf(NotFoundError);
    expect(await readableScope(tokenActor)).toEqual({ projectIds: [], hiddenTopicIds: [], topicIds: [] });
    await expect(getRepoFile(tokenActor, repo.id, { path: "x" })).rejects.toBeInstanceOf(NotFoundError);

    resetMcpLimits();
    const res = await handleMcpPost(
      new Request("http://localhost:3460/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${t.secret}`, [REMOTE_ADDR_HEADER]: "203.0.113.50" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );
    expect(res.status).toBe(401);
    resetMcpLimits();
  });

  it("Aufräumen: seit über 30 Tagen abgelaufene oder widerrufene Tokens verschwinden, jüngere bleiben", async () => {
    const { actor, repo } = await setup();
    const day = 86_400_000;
    const mk = async (name: string, data: { expiresAt?: Date; revokedAt?: Date }) => {
      const t = await createRepoToken(actor, repo.id, { name, access: "READ" });
      await prisma.repoToken.update({ where: { id: t.id }, data });
      return t.id;
    };
    const oldExpired = await mk("alt-abgelaufen", { expiresAt: new Date(Date.now() - 31 * day) });
    const oldRevoked = await mk("alt-widerrufen", { revokedAt: new Date(Date.now() - 31 * day) });
    const newExpired = await mk("neu-abgelaufen", { expiresAt: new Date(Date.now() - 2 * day) });
    const newRevoked = await mk("neu-widerrufen", { revokedAt: new Date(Date.now() - 2 * day) });
    const active = await mk("aktiv", {});
    expect(await purgeRepoTokens()).toBeGreaterThanOrEqual(2);
    const left = (await prisma.repoToken.findMany({ where: { repoId: repo.id }, select: { id: true } })).map((r) => r.id);
    expect(left).not.toContain(oldExpired);
    expect(left).not.toContain(oldRevoked);
    expect(left).toEqual(expect.arrayContaining([newExpired, newRevoked, active]));
  });
});
