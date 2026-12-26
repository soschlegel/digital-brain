/**
 * Git mit Datenbank und ECHTEM git: Dienste, Rechte, inkrementelle
 * Indexierung, Smart-HTTP (git-Client gegen einen Test-HTTP-Server mit
 * handleGitHttp) und Spiegel (lokale Quelle über die E2E-/Test-Freigabe).
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApiKey } from "@/lib/auth/api-keys";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { handleGitHttp } from "@/lib/git/http";
import { runMirrorSync } from "@/lib/git/mirror";
import { repoGitDir } from "@/lib/git/paths";
import {
  createRepo,
  deleteRepo,
  getRepo,
  getRepoCommit,
  getRepoFile,
  getRepoLog,
  getRepoTree,
  listRepoRefs,
  listRepos,
  updateRepo,
} from "@/lib/git/service";
import { prisma } from "@/lib/prisma";
import { runIndexJob } from "@/lib/rag/indexing";
import { searchHits as search } from "./search-hits";

import { hasTestDb, makeProject, makeUser } from "./helpers";

// ---------------------------------------------------------------------------
// git-Client für die Tests (eigene, leere Konfiguration)
// ---------------------------------------------------------------------------

const work = mkdtempSync(path.join(tmpdir(), "db-git-test-"));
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

function git(args: string[], cwd: string, ok = true) {
  const r = spawnSync("git", args, { cwd, env: clientEnv, encoding: "utf8" });
  if (ok && r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r;
}

/** Asynchron — nötig, wenn der Server im selben Prozess läuft (spawnSync blockierte ihn). */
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

function newWorkdir(name: string): string {
  const dir = path.join(work, name);
  mkdirSync(dir, { recursive: true });
  git(["init", "-q"], dir);
  return dir;
}

function commitFile(dir: string, file: string, content: string | Buffer, msg: string) {
  const p = path.join(dir, file);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, content);
  git(["add", "-A"], dir);
  git(["commit", "-q", "-m", msg], dir);
}

const appTs = Array.from({ length: 120 }, (_, i) =>
  i === 60 ? "export function berechneMehrwertsteuer(netto: number) { return netto * 0.19; }" : `const zeile${i} = ${i};`,
).join("\n");

/** Deterministisches Ersatz-Embedding (wie in content-rag.db.test.ts). */
function fakeVector(text: string): number[] {
  const v = new Array<number>(384).fill(0);
  for (const w of text.toLowerCase().replace(/^(query|passage): /, "").match(/[\p{L}\p{N}]+/gu) ?? []) {
    let h = 7;
    for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    v[h % 384] += 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

describe.skipIf(!hasTestDb)("Git mit Datenbank", () => {
  it("Dienste: anlegen, pushen, Baum/Datei/Verlauf/Diff lesen, Rechte, umbenennen, löschen", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: viewer } = await makeUser();
    const { actor: stranger } = await makeUser();
    const project = await makeProject(owner.id);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });

    const repo = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "Mein Werkzeug" });
    expect(repo.slug).toBe("mein-werkzeug");
    expect(repo.gitPath).toBe(`/git/${project.slug}/mein-werkzeug.git`);
    const gitDir = repoGitDir(repo.id);
    expect(existsSync(path.join(gitDir, "HEAD"))).toBe(true);
    // Keine Beispiel-Hooks aus Vorlagen
    expect(existsSync(path.join(gitDir, "hooks"))).toBe(false);

    // Rechte
    await expect(createRepo(viewer, { kind: "HOSTED", projectId: project.id, name: "x" })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(getRepo(stranger, repo.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteRepo(viewer, repo.id)).rejects.toBeInstanceOf(AccessDeniedError);
    expect((await getRepo(viewer, repo.id)).canEdit).toBe(false);
    expect((await listRepos(viewer, { projectId: project.id })).map((r) => r.id)).toEqual([repo.id]);

    // Leeres Repo
    expect((await listRepoRefs(actor, repo.id)).empty).toBe(true);
    expect(await getRepoTree(actor, repo.id)).toBeNull();

    // Inhalt hineinpushen (direkt per Dateipfad)
    const wd = newWorkdir("svc");
    commitFile(wd, "README.md", "# Werkzeug\n\nEin Test.\n", "Erster Commit");
    commitFile(wd, "src/app.ts", appTs, "App");
    commitFile(wd, "bild.bin", Buffer.from([0, 1, 2, 3, 0, 255]), "Binär");
    git(["push", "-q", gitDir, "main"], wd);
    git(["tag", "v1.0"], wd);
    git(["push", "-q", gitDir, "v1.0"], wd);
    commitFile(wd, "src/app.ts", appTs.replace("const zeile3 = 3;", "const zeile3 = 333;"), "Zeile 3 geändert");
    git(["checkout", "-q", "-b", "feature/x"], wd);
    commitFile(wd, "neu.txt", "nur im Feature\n", "Feature");
    git(["push", "-q", gitDir, "main", "feature/x"], wd);

    const refs = await listRepoRefs(viewer, repo.id);
    expect(refs.empty).toBe(false);
    expect(refs.branches.map((b) => b.name).sort()).toEqual(["feature/x", "main"]);
    expect(refs.tags.map((t) => t.name)).toEqual(["v1.0"]);

    const root = (await getRepoTree(viewer, repo.id))!;
    expect(root.ref).toBe("main");
    expect(root.entries.map((e) => e.name)).toEqual(["src", "bild.bin", "README.md"]);
    expect((await getRepoTree(viewer, repo.id, { ref: "feature/x" }))!.entries.map((e) => e.name)).toContain("neu.txt");
    expect((await getRepoTree(viewer, repo.id, { path: "src" }))!.entries.map((e) => e.path)).toEqual(["src/app.ts"]);
    await expect(getRepoTree(viewer, repo.id, { path: "fehlt" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(getRepoTree(viewer, repo.id, { path: "../etc" })).rejects.toBeInstanceOf(ValidationError);
    await expect(getRepoTree(viewer, repo.id, { ref: "--upload-pack=x" })).rejects.toBeInstanceOf(ValidationError);
    await expect(getRepoTree(viewer, repo.id, { ref: "gibtsnicht" })).rejects.toBeInstanceOf(NotFoundError);

    const file = await getRepoFile(viewer, repo.id, { path: "src/app.ts" });
    expect(file.binary).toBe(false);
    expect(file.text).toContain("const zeile3 = 333;");
    expect((await getRepoFile(viewer, repo.id, { path: "src/app.ts", ref: "v1.0" })).text).toContain("const zeile3 = 3;");
    expect((await getRepoFile(viewer, repo.id, { path: "bild.bin" })).binary).toBe(true);
    const small = await getRepoFile(viewer, repo.id, { path: "src/app.ts", maxBytes: 10 });
    expect(small.truncated).toBe(true);
    expect(small.text).toHaveLength(10);
    await expect(getRepoFile(viewer, repo.id, { path: "src" })).rejects.toBeInstanceOf(NotFoundError);

    const logAll = (await getRepoLog(viewer, repo.id, { limit: 2 }))!;
    expect(logAll.commits.map((c) => c.subject)).toEqual(["Zeile 3 geändert", "Binär"]);
    expect(logAll.hasMore).toBe(true);
    const page2 = (await getRepoLog(viewer, repo.id, { limit: 2, page: 2 }))!;
    expect(page2.commits.map((c) => c.subject)).toEqual(["App", "Erster Commit"]);
    expect(page2.hasMore).toBe(false);
    const fileLog = (await getRepoLog(viewer, repo.id, { path: "src/app.ts" }))!;
    expect(fileLog.commits.map((c) => c.subject)).toEqual(["Zeile 3 geändert", "App"]);

    const c = await getRepoCommit(viewer, repo.id, logAll.commits[0].oid);
    expect(c.commit.subject).toBe("Zeile 3 geändert");
    expect(c.diff.files).toEqual([expect.objectContaining({ status: "M", path: "src/app.ts", additions: 1, deletions: 1 })]);
    expect(c.diff.patches[0].patch).toContain("+const zeile3 = 333;");
    const first = await getRepoCommit(viewer, repo.id, page2.commits[1].oid.slice(0, 10));
    expect(first.diff.files.map((f) => f.status + f.path)).toEqual(["AREADME.md"]);
    const bin = await getRepoCommit(viewer, repo.id, logAll.commits[1].oid);
    expect(bin.diff.files[0].binary).toBe(true);

    // Umbenennen, Standard-Branch
    const renamed = await updateRepo(actor, repo.id, { name: "Werkzeug 2", slug: "werkzeug2", defaultBranch: "feature/x" });
    expect(renamed.gitPath).toBe(`/git/${project.slug}/werkzeug2.git`);
    expect((await getRepoTree(viewer, repo.id))!.ref).toBe("feature/x");
    await expect(updateRepo(actor, repo.id, { defaultBranch: "gibtsnicht" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateRepo(actor, repo.id, { syncIntervalMinutes: 5 })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateRepo(viewer, repo.id, { name: "nein" })).rejects.toBeInstanceOf(AccessDeniedError);

    // Löschen entfernt Verzeichnis
    await deleteRepo(actor, repo.id);
    expect(existsSync(gitDir)).toBe(false);
    await expect(getRepo(actor, repo.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.auditLog.count({ where: { entityType: "Repo", entityId: repo.id } })).toBeGreaterThanOrEqual(3);
  });

  it("Aufräumen: Verzeichnisse ohne Repo-Zeile (z. B. nach Löschen des Projekts) verschwinden", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const repo = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "verwaist" });
    const keep = await createRepo(actor, { kind: "HOSTED", projectId: (await makeProject(owner.id)).id, name: "bleibt" });
    await prisma.project.delete({ where: { id: project.id } }); // Kaskade: Repo-Zeile weg, Verzeichnis bleibt
    expect(existsSync(repoGitDir(repo.id))).toBe(true);
    const { removeOrphanRepoDirs } = await import("@/lib/git/cleanup");
    expect(await removeOrphanRepoDirs({ minAgeMs: 60_000 })).not.toContain(repo.id); // zu jung
    const removed = await removeOrphanRepoDirs({ minAgeMs: 0 });
    expect(removed).toContain(repo.id);
    expect(existsSync(repoGitDir(repo.id))).toBe(false);
    expect(existsSync(repoGitDir(keep.id))).toBe(true);
  });

  it("Index: dateiweise, inkrementell nach Blob, Treffer mit Zeilen, Rechte, Löschen", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: stranger } = await makeUser();
    const project = await makeProject(owner.id, ["code"]);
    const topic = project.topics[0];
    const repo = await createRepo(actor, { kind: "HOSTED", projectId: project.id, topicId: topic.id, name: "Rechner" });
    const gitDir = repoGitDir(repo.id);

    const wd = newWorkdir("idx");
    commitFile(wd, "src/steuer.ts", appTs, "Steuer");
    commitFile(wd, "docs/anleitung.md", "# Anleitung\n\n## Installation\n\nMit npm install einrichten.\n", "Doku");
    commitFile(wd, "node_modules/x/index.js", "module.exports = 1;\n", "Abhängigkeit");
    commitFile(wd, "package-lock.json", "{}\n", "Lock");
    commitFile(wd, "daten.bin", Buffer.from([0, 0, 0, 1]), "Binär");
    git(["push", "-q", gitDir, "main"], wd);

    const embedded: string[] = [];
    const embed = async (texts: string[]) => {
      embedded.push(...texts);
      return texts.map(fakeVector);
    };
    const out1 = await runIndexJob("REPO", repo.id, { embed });
    expect(out1.result).toBe("indexed");
    const paths = await prisma.chunk.findMany({ where: { sourceType: "REPO", sourceId: repo.id }, select: { sourcePath: true, topicId: true, projectId: true } });
    expect(new Set(paths.map((p) => p.sourcePath))).toEqual(new Set(["src/steuer.ts", "docs/anleitung.md"]));
    expect(paths.every((p) => p.topicId === topic.id && p.projectId === project.id)).toBe(true);
    const status = await prisma.indexStatus.findUnique({ where: { sourceType_sourceId: { sourceType: "REPO", sourceId: repo.id } } });
    expect(status?.state).toBe("INDEXED");
    expect(status?.message).toMatch(/2 Dateien aus main/);
    const firstCount = embedded.length;
    expect(firstCount).toBeGreaterThan(1);

    // Unverändert → nichts neu eingebettet
    embedded.length = 0;
    await runIndexJob("REPO", repo.id, { embed });
    expect(embedded).toHaveLength(0);

    // Eine Datei geändert, eine gelöscht → nur die geänderte neu
    commitFile(wd, "docs/anleitung.md", "# Anleitung\n\n## Installation\n\nMit pnpm install einrichten.\n", "Doku 2");
    git(["rm", "-q", "src/steuer.ts"], wd);
    git(["commit", "-q", "-m", "weg"], wd);
    commitFile(wd, "src/neu.ts", "export const mehrwertsteuerSatz = 0.19;\n", "neu");
    git(["push", "-q", gitDir, "main"], wd);
    embedded.length = 0;
    await runIndexJob("REPO", repo.id, { embed });
    expect(embedded.every((t) => /anleitung\.md|neu\.ts/.test(t))).toBe(true);
    expect(embedded.length).toBeGreaterThan(0);
    const after = await prisma.chunk.findMany({ where: { sourceType: "REPO", sourceId: repo.id }, select: { sourcePath: true } });
    expect(new Set(after.map((p) => p.sourcePath))).toEqual(new Set(["docs/anleitung.md", "src/neu.ts"]));

    // Suche: Treffer mit Link auf Datei (und Zeilen bei Code), Rechtefilter
    const deps = { embedQuery: async (q: string) => fakeVector(q) };
    const hits = await search(actor, { query: "mehrwertsteuerSatz", sourceTypes: ["REPO"] }, deps);
    expect(hits[0].title).toBe("Rechner: src/neu.ts");
    expect(hits[0].href).toBe(`/projekte/${project.slug}/topics/code/repos/rechner/datei/src/neu.ts?zeilen=1#L1`);
    expect(hits[0].position.lineStart).toBe(1);
    expect(await search(stranger, { query: "mehrwertsteuerSatz" }, deps)).toEqual([]);

    // Löschen → Chunks und Status weg
    await deleteRepo(actor, repo.id);
    expect(await prisma.chunk.count({ where: { sourceType: "REPO", sourceId: repo.id } })).toBe(0);
    expect(await prisma.indexStatus.count({ where: { sourceType: "REPO", sourceId: repo.id } })).toBe(0);
  });

  describe("Smart-HTTP mit echtem git-Client", () => {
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

    it("clone/push mit API-Key, Lese-Key, falscher Key, fremder Key, Spiegel", async () => {
      const { user: owner, actor } = await makeUser();
      const { user: other, actor: otherActor } = await makeUser();
      const project = await makeProject(owner.id);
      const otherProject = await makeProject(other.id);
      const repo = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "http" });
      const write = await createApiKey(actor, { name: "w", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
      const read = await createApiKey(actor, { name: "r", expiresAt: null, scopes: [{ projectId: project.id, access: "READ" }] });
      const foreign = await createApiKey(otherActor, { name: "f", expiresAt: null, scopes: [{ projectId: otherProject.id, access: "WRITE" }] });
      const urlWith = (key: string, slug = repo.slug) => `${base.replace("http://", `http://x:${key}@`)}/git/${project.slug}/${slug}.git`;

      // Ohne Anmeldung 401 + WWW-Authenticate, dumme Zugriffe 404
      const anon = await fetch(`${base}/git/${project.slug}/${repo.slug}.git/info/refs?service=git-upload-pack`);
      expect(anon.status).toBe(401);
      expect(anon.headers.get("www-authenticate")).toMatch(/^Basic/);
      const dumb = await fetch(`${base}/git/${project.slug}/${repo.slug}.git/HEAD`, { headers: { Authorization: `Basic ${Buffer.from(`x:${write.secret}`).toString("base64")}` } });
      expect(dumb.status).toBe(404);

      // Klonen (leer), committen, pushen
      const cloneDir = path.join(work, "http-clone");
      await gitAsync(["clone", "-q", urlWith(write.secret), cloneDir], work);
      commitFile(cloneDir, "hallo.txt", "Hallo Welt\n", "Hallo");
      await gitAsync(["push", "-q", "origin", "main"], cloneDir);
      const after = await getRepo(actor, repo.id);
      expect(after.lastPushedAt).not.toBeNull();
      expect((await getRepoFile(actor, repo.id, { path: "hallo.txt" })).text).toBe("Hallo Welt\n");
      expect(await prisma.job.count({ where: { dedupeKey: `index:REPO:${repo.id}`, status: "PENDING" } })).toBe(1);
      expect(await prisma.auditLog.count({ where: { action: "repo.push", entityId: repo.id, channel: "API_KEY" } })).toBe(1);

      // Erster Push von "master" in ein Repo mit Standard "main" → Standard-Branch zieht nach
      const repo2 = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "master-repo" });
      const wd = newWorkdir("http-master");
      git(["checkout", "-q", "-b", "master"], wd);
      commitFile(wd, "a.txt", "a\n", "a");
      await gitAsync(["push", "-q", urlWith(write.secret, repo2.slug), "master"], wd);
      expect((await getRepo(actor, repo2.id)).defaultBranch).toBe("master");

      // Lese-Key: klonen ja, pushen nein
      const readDir = path.join(work, "http-read");
      await gitAsync(["clone", "-q", urlWith(read.secret), readDir], work);
      commitFile(readDir, "b.txt", "b\n", "b");
      const denied = await gitAsync(["push", "-q", "origin", "main"], readDir, false);
      expect(denied.status).not.toBe(0);
      expect(denied.stderr).toMatch(/Kein Schreibrecht/);

      // Falscher Key → 401; fremder Key → nicht gefunden
      const wrong = await gitAsync(["clone", "-q", urlWith("dbk_000000000000_falschfalschfalschfalschfalschfalschfalschfa"), path.join(work, "http-wrong")], work, false);
      expect(wrong.status).not.toBe(0);
      expect(wrong.stderr).toMatch(/Authentication failed|401/i);
      const strangerClone = await gitAsync(["clone", "-q", urlWith(foreign.secret), path.join(work, "http-foreign")], work, false);
      expect(strangerClone.status).not.toBe(0);
      expect(strangerClone.stderr).toMatch(/not found|404/i);

      // Spiegel: Push abgelehnt
      process.env.GIT_MIRROR_ALLOW_LOCAL = "e2e-only";
      try {
        const mirror = await createRepo(actor, { kind: "MIRROR", projectId: project.id, name: "spiegel", remoteUrl: pathToFileURL(cloneDir).toString(), syncIntervalMinutes: 0 });
        expect((await runMirrorSync(mirror.id)).result).toBe("synced");
        const mirrorDir = path.join(work, "http-mirror");
        await gitAsync(["clone", "-q", urlWith(write.secret, mirror.slug), mirrorDir], work);
        commitFile(mirrorDir, "c.txt", "c\n", "c");
        const rejected = await gitAsync(["push", "-q", "origin", "main"], mirrorDir, false);
        expect(rejected.status).not.toBe(0);
        expect(rejected.stderr).toMatch(/Spiegel/);
      } finally {
        delete process.env.GIT_MIRROR_ALLOW_LOCAL;
      }
    });
  });

  it("Spiegel: abholen, aktualisieren, Fehler ohne Token im Text, SSRF-Schutz im Worker", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const source = newWorkdir("mirror-src");
    commitFile(source, "lib.py", "def hallo():\n    return 'welt'\n", "eins");

    process.env.GIT_MIRROR_ALLOW_LOCAL = "e2e-only";
    try {
      // Ohne https nur mit Freigabe
      const mirror = await createRepo(actor, {
        kind: "MIRROR",
        projectId: project.id,
        name: "Quelle",
        remoteUrl: pathToFileURL(source).toString(),
        accessToken: "supergeheimestoken123",
        syncIntervalMinutes: 30,
      });
      expect(mirror.hasToken).toBe(true);
      expect(await prisma.job.count({ where: { dedupeKey: `mirror:${mirror.id}` } })).toBe(1);
      const row = await prisma.repo.findUniqueOrThrow({ where: { id: mirror.id } });
      expect(row.accessTokenEnc).not.toContain("supergeheim");

      expect((await runMirrorSync(mirror.id)).result).toBe("synced");
      expect((await getRepoFile(actor, mirror.id, { path: "lib.py" })).text).toContain("welt");
      expect((await getRepo(actor, mirror.id)).lastSyncedAt).not.toBeNull();
      // Kein Token und keine Quelle in der Repo-Konfiguration
      const cfg = spawnSync("git", ["--git-dir", repoGitDir(mirror.id), "config", "--list", "--local"], { env: clientEnv, encoding: "utf8" }).stdout;
      expect(cfg).not.toMatch(/supergeheim|remote\./);

      commitFile(source, "lib.py", "def hallo():\n    return 'Welt!'\n", "zwei");
      git(["branch", "-q", "weiterer"], source);
      expect((await runMirrorSync(mirror.id)).result).toBe("synced");
      expect((await getRepoFile(actor, mirror.id, { path: "lib.py" })).text).toContain("Welt!");
      expect((await listRepoRefs(actor, mirror.id)).branches.map((b) => b.name).sort()).toEqual(["main", "weiterer"]);
      // Prune: gelöschter Branch verschwindet
      git(["branch", "-q", "-D", "weiterer"], source);
      await runMirrorSync(mirror.id);
      expect((await listRepoRefs(actor, mirror.id)).branches.map((b) => b.name)).toEqual(["main"]);

      // Fehler: Quelle weg → Meldung ohne Token
      await updateRepo(actor, mirror.id, { remoteUrl: pathToFileURL(path.join(work, "gibtsnicht")).toString() });
      const failed = await runMirrorSync(mirror.id);
      expect(failed.result).toBe("failed");
      const after = await getRepo(actor, mirror.id);
      expect(after.lastSyncError).toBeTruthy();
      expect(after.lastSyncError).not.toContain("supergeheim");
    } finally {
      delete process.env.GIT_MIRROR_ALLOW_LOCAL;
    }

    // Ohne Freigabe: Dienst lehnt file:// und interne Adressen ab …
    await expect(createRepo(actor, { kind: "MIRROR", projectId: project.id, name: "x", remoteUrl: pathToFileURL(source).toString() })).rejects.toBeInstanceOf(ValidationError);
    await expect(createRepo(actor, { kind: "MIRROR", projectId: project.id, name: "x", remoteUrl: "https://127.0.0.1/a.git" })).rejects.toBeInstanceOf(ValidationError);
    // … und der Worker prüft erneut (z. B. alte Einträge, DNS-Änderungen).
    const sneaky = await prisma.repo.create({
      data: { projectId: project.id, slug: "sneaky", name: "sneaky", kind: "MIRROR", remoteUrl: "https://localhost/a.git", createdById: owner.id },
    });
    const res = await runMirrorSync(sneaky.id);
    expect(res).toEqual({ result: "failed", error: expect.stringMatching(/Interne Adressen/) });
  });
});
