/**
 * Sicherung nach GitHub (docs/komponenten/github-sicherung.md): Dienste und
 * Lauf gegen ein LOKALES Bare-Repo als Ersatz für github.com — die
 * GitHub-API ist ersetzt, es gibt keinen Netzverkehr. Geprüft: erster Lauf
 * legt an, zweiter ohne Änderung committet nicht, Gelöschtes verschwindet,
 * abweichender Stand auf GitHub → Fehler ohne Force, Rechteverlust →
 * Fehler, öffentliches Ziel → kein Push, zu große Dateien, Rechte der
 * Dienste, Entprellen, AuditLog ohne Token.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access/types";
import { createFile } from "@/lib/content/files";
import { createNote, deleteNote } from "@/lib/content/notes";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import type { GithubFetch } from "@/lib/github-backup/api";
import type { BackupEndpoints } from "@/lib/github-backup/config";
import { runGithubBackup } from "@/lib/github-backup/run";
import { getGithubBackup, removeGithubBackup, requestGithubBackup, saveGithubBackup } from "@/lib/github-backup/service";
import { gitText, runGit } from "@/lib/git/exec";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const TOKEN = "github_pat_TESTTOKEN0123456789abcdefghijklmnop";
const work = mkdtempSync(path.join(tmpdir(), "db-gh-backup-"));

let apiAnswer: { status: number; body: unknown } = { status: 200, body: { private: true, default_branch: "main", permissions: { push: true } } };
const apiCalls: string[] = [];
const fakeApi: GithubFetch = async (url, init) => {
  apiCalls.push(url);
  expect(String((init.headers as Record<string, string>).Authorization)).toBe(`Bearer ${TOKEN}`);
  return new Response(JSON.stringify(apiAnswer.body), { status: apiAnswer.status });
};
const privateRepo = () => {
  apiAnswer = { status: 200, body: { private: true, default_branch: "main", permissions: { push: true } } };
};

async function bareRepo(name: string): Promise<string> {
  const dir = path.join(work, `${name}.git`);
  await runGit(["init", "--bare", "--quiet", "--template=", dir]);
  return dir;
}

function endpointsFor(dir: string): BackupEndpoints {
  return { apiBase: "http://127.0.0.1:1", remote: () => ({ url: pathToFileURL(dir).toString(), protocol: "file" }), test: true };
}

async function tip(dir: string, branch = "main"): Promise<string | null> {
  const out = await gitText(["for-each-ref", "--format=%(objectname)", `refs/heads/${branch}`], { gitDir: dir });
  return out.trim() || null;
}

async function tree(dir: string, branch = "main"): Promise<string[]> {
  const out = await gitText(["ls-tree", "-r", "--name-only", "-z", `refs/heads/${branch}`], { gitDir: dir });
  return out.split("\0").filter(Boolean).sort();
}

async function show(dir: string, file: string, branch = "main"): Promise<string> {
  return gitText(["cat-file", "blob", `refs/heads/${branch}:${file}`], { gitDir: dir });
}

async function commitCount(dir: string, branch = "main"): Promise<number> {
  return Number((await gitText(["rev-list", "--count", `refs/heads/${branch}`], { gitDir: dir })).trim());
}

describe.skipIf(!hasTestDb)("Sicherung nach GitHub", () => {
  let owner: Awaited<ReturnType<typeof makeUser>>;
  let manager: Awaited<ReturnType<typeof makeUser>>;
  let editor: Awaited<ReturnType<typeof makeUser>>;
  let viewer: Awaited<ReturnType<typeof makeUser>>;
  let project: Awaited<ReturnType<typeof makeProject>>;
  let topic: { id: string; slug: string };
  let hidden: { id: string; slug: string };

  beforeAll(async () => {
    owner = await makeUser();
    manager = await makeUser();
    editor = await makeUser();
    viewer = await makeUser();
    project = await makeProject(owner.user.id, ["geheim", "notizen-topic"]);
    hidden = project.topics[0];
    topic = project.topics[1];
    await prisma.projectMember.createMany({
      data: [
        { projectId: project.id, userId: manager.user.id, role: "MANAGER" },
        { projectId: project.id, userId: editor.user.id, role: "EDITOR" },
        { projectId: project.id, userId: viewer.user.id, role: "VIEWER" },
      ],
    });
    // Der Manager darf das Topic „geheim“ nicht lesen: es gehört nicht in SEINE Sicherung.
    await prisma.topicMember.create({ data: { topicId: hidden.id, userId: manager.user.id, role: "NONE" } });
    await createNote(owner.actor, { projectId: project.id, title: "Plan", content: "# Plan\n\n- [ ] Rasen mähen" });
    await createNote(owner.actor, { projectId: project.id, topicId: topic.id, title: "Im Topic", content: "Hallo" });
    await createNote(owner.actor, { projectId: project.id, topicId: hidden.id, title: "Geheim", content: "psst" });
  });

  afterAll(() => {
    rmSync(work, { recursive: true, force: true });
  });

  it("Einrichten: nur Verwalter über Web, mit Privat-Prüfung; Token nie in Ansicht oder AuditLog", async () => {
    const place = { projectId: project.id };
    const input = { repo: "besitzer/sicherung", branch: "main", token: TOKEN };
    await expect(saveGithubBackup(editor.actor, place, input, { fetchFn: fakeApi })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(saveGithubBackup(viewer.actor, place, input, { fetchFn: fakeApi })).rejects.toBeInstanceOf(AccessDeniedError);
    const stranger = await makeUser();
    await expect(saveGithubBackup(stranger.actor, place, input, { fetchFn: fakeApi })).rejects.toBeInstanceOf(NotFoundError);
    const key: Actor = { kind: "apiKey", userId: owner.user.id, userRole: "USER", apiKeyId: "k", scopes: [{ projectId: project.id, access: "WRITE" }] };
    await expect(saveGithubBackup(key, place, input, { fetchFn: fakeApi })).rejects.toBeInstanceOf(AccessDeniedError);

    apiAnswer = { status: 200, body: { private: false, permissions: { push: true } } };
    await expect(saveGithubBackup(manager.actor, place, input, { fetchFn: fakeApi })).rejects.toThrow(/öffentlich/);
    await expect(saveGithubBackup(manager.actor, place, { ...input, repo: "https://gitlab.com/a/b" }, { fetchFn: fakeApi })).rejects.toThrow();
    privateRepo();
    await expect(saveGithubBackup(manager.actor, place, { ...input, token: "" }, { fetchFn: fakeApi })).rejects.toBeInstanceOf(ValidationError);

    const view = await saveGithubBackup(manager.actor, place, input, { fetchFn: fakeApi });
    expect(view.label).toBe("besitzer/sicherung");
    expect(JSON.stringify(view)).not.toContain(TOKEN);
    const row = await prisma.githubBackupTarget.findFirstOrThrow({ where: { projectId: project.id, topicId: null } });
    expect(row.tokenEnc).not.toContain(TOKEN);
    expect(row.configuredById).toBe(manager.user.id);
    const logs = await prisma.auditLog.findMany({ where: { entityId: row.id } });
    expect(logs.map((l) => l.action)).toContain("github_backup.create");
    expect(JSON.stringify(logs)).not.toContain(TOKEN);

    // Lesen ab VIEWER, ohne Token; Einrichten/Auslösen nach Rolle.
    const forViewer = await getGithubBackup(viewer.actor, place);
    expect(forViewer.target?.label).toBe("besitzer/sicherung");
    expect(forViewer.canRun).toBe(false);
    expect(forViewer.canConfigure).toBe(false);
    expect((await getGithubBackup(editor.actor, place)).canRun).toBe(true);
  });

  it("Auslösen: ab EDITOR, entprellt, AuditLog; ohne Ziel verständlicher Fehler", async () => {
    const place = { projectId: project.id };
    await expect(requestGithubBackup(viewer.actor, place)).rejects.toBeInstanceOf(AccessDeniedError);
    const readKey: Actor = { kind: "apiKey", userId: editor.user.id, userRole: "USER", apiKeyId: "k", scopes: [{ projectId: project.id, access: "READ" }] };
    await expect(requestGithubBackup(readKey, place)).rejects.toBeInstanceOf(AccessDeniedError);
    const first = await requestGithubBackup(editor.actor, place);
    const second = await requestGithubBackup(editor.actor, place);
    expect(first.queued).toBe(true);
    expect(second.queued).toBe(false);
    const jobs = await prisma.job.findMany({ where: { type: "github.backup", dedupeKey: `github-backup:${first.target.id}`, status: { in: ["PENDING", "RUNNING"] } } });
    expect(jobs).toHaveLength(1);
    expect((await getGithubBackup(editor.actor, place)).target?.state).toBe("queued");
    const triggers = await prisma.auditLog.count({ where: { entityId: first.target.id, action: "github_backup.trigger" } });
    expect(triggers).toBe(2);
    // Eingereihten Job entfernen, die Läufe unten rufen den Lauf direkt auf.
    await prisma.job.deleteMany({ where: { id: { in: jobs.map((j) => j.id) } } });
    await expect(requestGithubBackup(editor.actor, { projectId: project.id, topicId: topic.id })).rejects.toThrow(/keine Sicherung/);
  });

  it("Lauf: erster legt an, zweiter ohne Änderung committet nicht, Gelöschtes verschwindet", async () => {
    const remote = await bareRepo("lauf");
    const row = await prisma.githubBackupTarget.findFirstOrThrow({ where: { projectId: project.id, topicId: null } });
    const opts = { endpoints: endpointsFor(remote), fetchFn: fakeApi };
    apiCalls.length = 0;

    const r1 = await runGithubBackup(row.id, opts);
    expect(r1.result).toBe("pushed");
    expect(apiCalls).toHaveLength(1);
    const files = await tree(remote);
    expect(files).toEqual(expect.arrayContaining(["README.md", "notizen/Plan.md", "aufgaben.md", "topics/notizen-topic/notizen/Im Topic.md"]));
    // Topic ohne Leserecht des Einrichtenden fehlt.
    expect(files.some((f) => f.startsWith("topics/geheim/"))).toBe(false);
    expect(await show(remote, "notizen/Plan.md")).toContain("title: \"Plan\"");
    expect(await show(remote, "README.md")).toContain("# Sicherung aus Digital Brain");
    const author = await gitText(["log", "-1", "--format=%an <%ae>|%s", "refs/heads/main"], { gitDir: remote });
    expect(author).toMatch(/^Digital Brain <sicherung@digital-brain\.invalid>\|Sicherung aus Digital Brain/);
    let saved = await prisma.githubBackupTarget.findUniqueOrThrow({ where: { id: row.id } });
    expect(saved.status).toBe("OK");
    expect(saved.lastChanged).toBe(true);
    expect(saved.lastCommit).toBe(await tip(remote));

    const r2 = await runGithubBackup(row.id, opts);
    expect(r2.result).toBe("unchanged");
    expect(await commitCount(remote)).toBe(1);
    saved = await prisma.githubBackupTarget.findUniqueOrThrow({ where: { id: row.id } });
    expect(saved.lastChanged).toBe(false);

    const gone = await createNote(owner.actor, { projectId: project.id, title: "Wird gelöscht", content: "weg" });
    expect((await runGithubBackup(row.id, opts)).result).toBe("pushed");
    expect(await tree(remote)).toContain("notizen/Wird gelöscht.md");
    await deleteNote(owner.actor, gone.id);
    expect((await runGithubBackup(row.id, opts)).result).toBe("pushed");
    expect(await tree(remote)).not.toContain("notizen/Wird gelöscht.md");
    // Im Verlauf bleibt sie.
    expect(await commitCount(remote)).toBe(3);
    const old = await gitText(["log", "--format=%H", "--all", "--", "notizen/Wird gelöscht.md"], { gitDir: remote });
    expect(old.trim().split("\n")).toHaveLength(2);
    // Arbeitsordner ist weg.
    const { backupWorkDir } = await import("@/lib/github-backup/run");
    const { existsSync } = await import("node:fs");
    expect(existsSync(backupWorkDir(row.id))).toBe(false);
  });

  it("abweichender Stand auf GitHub: Fehler, kein Force, nichts überschrieben", async () => {
    const remote = await bareRepo("abweichend");
    const row = await prisma.githubBackupTarget.findFirstOrThrow({ where: { projectId: project.id, topicId: null } });
    await prisma.githubBackupTarget.update({ where: { id: row.id }, data: { lastCommit: null } });
    const opts = { endpoints: endpointsFor(remote), fetchFn: fakeApi };
    expect((await runGithubBackup(row.id, opts)).result).toBe("pushed");
    const ours = await tip(remote);
    // Jemand committet direkt auf GitHub (hier: im Bare-Repo).
    const t = (await gitText(["rev-parse", `${ours}^{tree}`], { gitDir: remote })).trim();
    const foreign = (
      await gitText(["commit-tree", t, "-p", ours!, "-m", "fremd"], {
        gitDir: remote,
        env: { GIT_AUTHOR_NAME: "x", GIT_AUTHOR_EMAIL: "x@example.invalid", GIT_COMMITTER_NAME: "x", GIT_COMMITTER_EMAIL: "x@example.invalid" },
      })
    ).trim();
    await runGit(["update-ref", "refs/heads/main", foreign], { gitDir: remote });
    await createNote(owner.actor, { projectId: project.id, title: "Neu nach Abweichung", content: "x" });

    const r = await runGithubBackup(row.id, opts);
    expect(r.result).toBe("failed");
    expect(r.result === "failed" && r.error).toMatch(/weicht vom letzten Stand/);
    expect(await tip(remote)).toBe(foreign);
    const saved = await prisma.githubBackupTarget.findUniqueOrThrow({ where: { id: row.id } });
    expect(saved.status).toBe("FAILED");
    expect(saved.lastCommit).toBe(ours);
  });

  it("öffentliches Ziel beim Lauf: kein Push", async () => {
    const remote = await bareRepo("oeffentlich");
    const row = await prisma.githubBackupTarget.findFirstOrThrow({ where: { projectId: project.id, topicId: null } });
    await prisma.githubBackupTarget.update({ where: { id: row.id }, data: { lastCommit: null } });
    apiAnswer = { status: 200, body: { private: false, permissions: { push: true } } };
    const r = await runGithubBackup(row.id, { endpoints: endpointsFor(remote), fetchFn: fakeApi });
    privateRepo();
    expect(r.result === "failed" && r.error).toMatch(/Ziel ist öffentlich/);
    expect(await tip(remote)).toBeNull();
  });

  it("Rechteverlust der einrichtenden Person: Fehler statt Sicherung", async () => {
    const remote = await bareRepo("rechte");
    const row = await prisma.githubBackupTarget.findFirstOrThrow({ where: { projectId: project.id, topicId: null } });
    await prisma.githubBackupTarget.update({ where: { id: row.id }, data: { lastCommit: null } });
    await prisma.projectMember.update({ where: { projectId_userId: { projectId: project.id, userId: manager.user.id } }, data: { role: "EDITOR" } });
    try {
      const r = await runGithubBackup(row.id, { endpoints: endpointsFor(remote), fetchFn: fakeApi });
      expect(r.result === "failed" && r.error).toMatch(/darf es nicht mehr verwalten/);
      expect(await tip(remote)).toBeNull();
    } finally {
      await prisma.projectMember.update({ where: { projectId_userId: { projectId: project.id, userId: manager.user.id } }, data: { role: "MANAGER" } });
    }
  });

  it("zu große Dateien: ausgelassen, im Repo und am Ziel benannt; Fehlertexte ohne Token", async () => {
    const remote = await bareRepo("gross");
    await createFile(owner.actor, { projectId: project.id, topicId: topic.id, name: "riesig.bin", content: Buffer.alloc(2048, 1) });
    const place = { projectId: project.id, topicId: topic.id };
    await saveGithubBackup(owner.actor, place, { repo: "besitzer/topic-sicherung", branch: "sicherung", token: TOKEN }, { fetchFn: fakeApi });
    const row = await prisma.githubBackupTarget.findFirstOrThrow({ where: { topicId: topic.id } });
    const r = await runGithubBackup(row.id, { endpoints: endpointsFor(remote), fetchFn: fakeApi, limits: { maxFileBytes: 1024 } });
    expect(r.result).toBe("pushed");
    const files = await tree(remote, "sicherung");
    expect(files).toContain("ausgelassene-dateien.md");
    expect(files).not.toContain("dateien/riesig.bin");
    expect(await show(remote, "ausgelassene-dateien.md", "sicherung")).toContain("dateien/riesig.bin");
    expect(await show(remote, "README.md", "sicherung")).toContain("ausgelassene-dateien.md");
    const saved = await prisma.githubBackupTarget.findUniqueOrThrow({ where: { id: row.id } });
    expect(saved.lastSkipped).toEqual(["dateien/riesig.bin"]);
    expect(saved.lastSkippedCount).toBe(1);

    // Ziel nicht erreichbar: Fehlertext ohne Token, Status FAILED.
    const missing = { apiBase: "http://127.0.0.1:1", remote: () => ({ url: pathToFileURL(path.join(work, "fehlt.git")).toString(), protocol: "file" as const }), test: true };
    const failed = await runGithubBackup(row.id, { endpoints: missing, fetchFn: fakeApi });
    expect(failed.result).toBe("failed");
    const after = await prisma.githubBackupTarget.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.lastError).toBeTruthy();
    expect(after.lastError).not.toContain(TOKEN);
    const logs = await prisma.auditLog.findMany({ where: { entityId: row.id } });
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["github_backup.create", "github_backup.run"]));
    expect(JSON.stringify(logs)).not.toContain(TOKEN);
  });

  it("Ändern ohne neues Token behält es; Entfernen nur für Verwalter, eingereihter Lauf entfällt", async () => {
    const place = { projectId: project.id, topicId: topic.id };
    const before = await prisma.githubBackupTarget.findFirstOrThrow({ where: { topicId: topic.id } });
    await saveGithubBackup(owner.actor, place, { repo: "besitzer/topic-sicherung", branch: "sicherung", token: "" }, { fetchFn: fakeApi });
    const same = await prisma.githubBackupTarget.findFirstOrThrow({ where: { topicId: topic.id } });
    expect(same.tokenEnc).toBe(before.tokenEnc);
    expect(same.lastCommit).toBe(before.lastCommit);
    await saveGithubBackup(owner.actor, place, { repo: "besitzer/anderes", branch: "sicherung", token: "" }, { fetchFn: fakeApi });
    expect((await prisma.githubBackupTarget.findFirstOrThrow({ where: { topicId: topic.id } })).lastCommit).toBeNull();

    const r = await requestGithubBackup(editor.actor, place);
    await expect(removeGithubBackup(editor.actor, place)).rejects.toBeInstanceOf(AccessDeniedError);
    await removeGithubBackup(owner.actor, place);
    expect(await prisma.githubBackupTarget.count({ where: { topicId: topic.id } })).toBe(0);
    expect(await prisma.job.count({ where: { dedupeKey: `github-backup:${r.target.id}`, status: "PENDING" } })).toBe(0);
    expect((await runGithubBackup(r.target.id)).result).toBe("skipped");
  });

  it("privates Projekt: nur der Eigentümer richtet ein, auch kein Projekt-Manager", async () => {
    const p = await makeProject(owner.user.id);
    await prisma.project.update({ where: { id: p.id }, data: { isPrivate: true } });
    await prisma.projectMember.create({ data: { projectId: p.id, userId: manager.user.id, role: "MANAGER" } });
    const input = { repo: "besitzer/privat", branch: "main", token: TOKEN };
    await expect(saveGithubBackup(manager.actor, { projectId: p.id }, input, { fetchFn: fakeApi })).rejects.toBeInstanceOf(AccessDeniedError);
    await saveGithubBackup(owner.actor, { projectId: p.id }, input, { fetchFn: fakeApi });
    // Der Manager darf auslösen (EDITOR genügt), der Lauf sichert mit den Rechten des Eigentümers.
    const r = await requestGithubBackup(manager.actor, { projectId: p.id });
    expect(r.queued).toBe(true);
    await prisma.job.deleteMany({ where: { dedupeKey: `github-backup:${r.target.id}` } });
  });
});
