/**
 * MCP `commit_repo_files` über den echten Handler und echtes git — Regel 5b
 * (enge Ausnahme: Commit per Key nur mit Schalter `repoWrite`, wirksam EDITOR,
 * HOSTED, nicht archiviert). Rechte zuerst, dann Funktion: anlegen, ändern,
 * löschen (übrige Dateien bleiben), base_commit/Konflikt, neuer Branch, leeres
 * Repo, Pfad-Angriffe, Grenzen, base64, unverändert, Audit, Index-Job,
 * Lesewerkzeuge danach, Herkunft im Verlauf, Rate-Limit.
 */
import { createHash } from "node:crypto";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { beforeEach, describe, expect, it } from "vitest";

import { actorFromApiKey, createApiKey, updateApiKey } from "@/lib/auth/api-keys";
import { AccessDeniedError, ArchivedProjectError, NotFoundError } from "@/lib/errors";
import { gitText } from "@/lib/git/exec";
import { repoGitDir } from "@/lib/git/paths";
import { commitRepoFiles, createRepo, repoCommitOrigins } from "@/lib/git/service";
import { prisma } from "@/lib/prisma";
import { resetRateLimits } from "@/lib/rate-limit";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3460/api/mcp";
const TOOL = "commit_repo_files";

async function connect(secret: string): Promise<Client> {
  const client = new Client({ name: "vitest", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: (input, init) => handleMcpPost(new Request(input, init)),
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  });
  await client.connect(transport);
  return client;
}

/** Werkzeugaufruf; ein vom SDK abgelehnter Aufruf (unbekanntes Werkzeug, Schema) zählt als Fehler. */
async function call(client: Client, name: string, args: Record<string, unknown>) {
  try {
    const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
    return { ...res, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") };
  } catch (err) {
    return { isError: true, text: (err as Error).message, structuredContent: undefined, content: [] };
  }
}

async function toolNames(client: Client): Promise<string[]> {
  return (await client.listTools()).tools.map((t) => t.name);
}

async function tip(repoId: string, branch = "main"): Promise<string> {
  return (await gitText(["rev-parse", `refs/heads/${branch}`], { gitDir: repoGitDir(repoId) })).trim();
}

type CommitData = { commit: string; previousCommit: string | null; changed: boolean; createdBranch: boolean; written: string[]; deleted: string[]; url: string; branch: string };

describe.skipIf(!hasTestDb)("MCP: in Repos committen (Regel 5b)", () => {
  beforeEach(() => {
    resetMcpLimits();
    resetRateLimits();
  });

  it("Rechte: Schalter, Scope, Nutzerrecht, Topic vs. Projekt, Spiegel, Archiv, fremd/privat", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["code"]);
    const [topic] = project.topics;
    const atProject = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "Am Projekt" });
    const inTopic = await createRepo(actor, { kind: "HOSTED", projectId: project.id, topicId: topic.id, name: "Im Topic" });
    const files = [{ path: "a.txt", content: "A" }];

    // Ohne Schalter: Werkzeug fehlt, Aufruf scheitert, Dienst lehnt ab.
    const plain = await createApiKey(actor, { name: "ohne", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
    const c1 = await connect(plain.secret);
    expect(await toolNames(c1)).not.toContain(TOOL);
    expect((await call(c1, TOOL, { repo_id: atProject.id, message: "m", files })).isError).toBe(true);
    await c1.close();
    await expect(commitRepoFiles((await actorFromApiKey(plain.secret))!, atProject.id, { message: "m", files })).rejects.toThrow(/Darf in Repos schreiben/);

    // Schalter, aber nur READ: kein Schreibwerkzeug überhaupt.
    const readOnly = await createApiKey(actor, { name: "lesen", expiresAt: null, scopes: [{ projectId: project.id, access: "READ" }], repoWrite: true });
    const c2 = await connect(readOnly.secret);
    expect(await toolNames(c2)).not.toContain(TOOL);
    await c2.close();
    await expect(commitRepoFiles((await actorFromApiKey(readOnly.secret))!, atProject.id, { message: "m", files })).rejects.toBeInstanceOf(AccessDeniedError);

    // Schalter + Topic-WRITE: Repo im Topic ja, Repo am Projekt nicht sichtbar.
    const topicKey = await createApiKey(actor, { name: "topic", expiresAt: null, scopes: [{ topicId: topic.id, access: "WRITE" }], repoWrite: true });
    const c3 = await connect(topicKey.secret);
    expect(await toolNames(c3)).toContain(TOOL);
    const okTopic = await call(c3, TOOL, { repo_id: inTopic.id, message: "Erster Commit", files });
    expect(okTopic.isError).toBeFalsy();
    const denied = await call(c3, TOOL, { repo_id: atProject.id, message: "m", files });
    expect(denied.text).toContain("[NOT_FOUND]");
    await c3.close();

    // Schalter + Projekt-READ, WRITE nur im Topic → Repo am Projekt sichtbar, aber [FORBIDDEN].
    const mixed = await createApiKey(actor, {
      name: "gemischt",
      expiresAt: null,
      scopes: [{ projectId: project.id, access: "READ" }, { topicId: topic.id, access: "WRITE" }],
      repoWrite: true,
    });
    const c4 = await connect(mixed.secret);
    const forbidden = await call(c4, TOOL, { repo_id: atProject.id, message: "m", files });
    expect(forbidden.text).toContain("[FORBIDDEN]");
    await c4.close();

    // Nutzer nur VIEWER, Key mit WRITE + Schalter: kein Werkzeug, Dienst lehnt ab.
    const viewer = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    const vk = await createApiKey(viewer.actor, { name: "v", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }], repoWrite: true });
    const cv = await connect(vk.secret);
    expect(await toolNames(cv)).not.toContain(TOOL);
    await cv.close();
    await expect(commitRepoFiles((await actorFromApiKey(vk.secret))!, atProject.id, { message: "m", files })).rejects.toBeInstanceOf(AccessDeniedError);

    // Spiegel → [FORBIDDEN] mit Hinweis.
    const mirror = await prisma.repo.create({
      data: { projectId: project.id, slug: "spiegel", name: "Spiegel", kind: "MIRROR", defaultBranch: "main", remoteUrl: "https://example.invalid/x.git", createdById: user.id },
    });
    // Zweites beschreibbares Projekt: Im Archiv bleibt das Werkzeug so sichtbar und meldet [ARCHIVED].
    const second = await makeProject(user.id);
    const full = await createApiKey(actor, {
      name: "voll",
      expiresAt: null,
      scopes: [
        { projectId: project.id, access: "WRITE" },
        { projectId: second.id, access: "WRITE" },
      ],
      repoWrite: true,
    });
    const c5 = await connect(full.secret);
    const m = await call(c5, TOOL, { repo_id: mirror.id, message: "m", files });
    expect(m.text).toContain("[FORBIDDEN]");
    expect(m.text).toMatch(/Spiegel/);

    // Fremdes privates Projekt → [NOT_FOUND].
    const stranger = await makeUser();
    const foreign = await makeProject(stranger.user.id);
    await prisma.project.update({ where: { id: foreign.id }, data: { isPrivate: true } });
    const foreignRepo = await createRepo(stranger.actor, { kind: "HOSTED", projectId: foreign.id, name: "Fremd" });
    expect((await call(c5, TOOL, { repo_id: foreignRepo.id, message: "m", files })).text).toContain("[NOT_FOUND]");

    // Archiviert → [ARCHIVED], nichts geschrieben.
    await prisma.project.update({ where: { id: project.id }, data: { archivedAt: new Date() } });
    const arch = await call(c5, TOOL, { repo_id: atProject.id, message: "m", files });
    expect(arch.text).toContain("[ARCHIVED]");
    await expect(commitRepoFiles((await actorFromApiKey(full.secret))!, atProject.id, { message: "m", files })).rejects.toBeInstanceOf(ArchivedProjectError);
    await c5.close();
    expect(await gitText(["for-each-ref", "refs/heads"], { gitDir: repoGitDir(atProject.id) })).toBe("");

    // Schalter wieder aus → Werkzeug verschwindet beim nächsten Aufruf.
    await prisma.project.update({ where: { id: project.id }, data: { archivedAt: null } });
    await updateApiKey(actor, full.id, { repoWrite: false });
    const c6 = await connect(full.secret);
    expect(await toolNames(c6)).not.toContain(TOOL);
    await c6.close();
    await expect(commitRepoFiles(actor, "gibt-es-nicht", { message: "m", files })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("Funktion: leeres Repo, ändern/löschen ohne Verlust, Konflikt, neuer Branch, Angriffe, base64, unverändert, Audit, Index, Lesen", async () => {
    const { user, actor } = await makeUser();
    await prisma.user.update({ where: { id: user.id }, data: { name: "Erika Beispiel" } });
    const project = await makeProject(user.id);
    const repo = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "Generator" });
    const key = await createApiKey(actor, { name: "Assistent", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }], repoWrite: true });
    const c = await connect(key.secret);

    const info = await call(c, "get_key_info", {});
    expect(info.text).toContain("may commit to repos: yes");
    expect((info.structuredContent as { repoWrite: boolean }).repoWrite).toBe(true);

    // Leeres Repo: base_commit nicht erlaubt; ohne → erster Commit.
    expect((await call(c, TOOL, { repo_id: repo.id, base_commit: "abcdef0", message: "m", files: [{ path: "a", content: "x" }] })).text).toContain("[VALIDATION]");
    const first = await call(c, TOOL, {
      repo_id: repo.id,
      message: "Grundgerüst",
      files: [
        { path: "README.md", content: "# Generator\n" },
        { path: "src/index.ts", content: "export const a = 1;\n" },
        { path: "src/alt.ts", content: "alt\n" },
        { path: "bin/run.sh", content: "#!/bin/sh\necho hi\n", executable: true },
      ],
    });
    expect(first.isError).toBeFalsy();
    const d1 = first.structuredContent as CommitData;
    expect(d1).toMatchObject({ changed: true, createdBranch: true, previousCommit: null, branch: "main" });
    expect(d1.url).toContain(`/commit/${d1.commit}`);
    expect(await tip(repo.id)).toBe(d1.commit);
    const repoRow = await prisma.repo.findUniqueOrThrow({ where: { id: repo.id } });
    expect(repoRow.lastPushedAt).not.toBeNull();
    const job = await prisma.job.findFirst({ where: { type: "rag.index", payload: { path: ["sourceId"], equals: repo.id } } });
    expect(job).not.toBeNull();

    // Ohne base_commit im vorhandenen Branch → Hinweis mit Spitze.
    const noBase = await call(c, TOOL, { repo_id: repo.id, message: "m", files: [{ path: "a", content: "x" }] });
    expect(noBase.text).toContain("[VALIDATION]");
    expect(noBase.text).toContain(d1.commit);

    // Ändern + Löschen: übrige Dateien bleiben; base64-Binärdatei; Modus bleibt.
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, 255]);
    const second = await call(c, TOOL, {
      repo_id: repo.id,
      base_commit: d1.commit.slice(0, 12),
      message: "Index ändern, alt weg",
      files: [
        { path: "src/index.ts", content: "export const a = 2;\n" },
        { path: "assets/logo.png", content: png.toString("base64"), encoding: "base64" },
        { path: "bin/run.sh", content: "#!/bin/sh\necho neu\n" },
      ],
      delete: ["src/alt.ts"],
    });
    expect(second.isError).toBeFalsy();
    const d2 = second.structuredContent as CommitData;
    expect(d2).toMatchObject({ changed: true, previousCommit: d1.commit, deleted: ["src/alt.ts"] });
    const tree = (await gitText(["ls-tree", "-r", d2.commit], { gitDir: repoGitDir(repo.id) })).trim().split("\n");
    expect(tree.map((l) => `${l.split(" ")[0]} ${l.split("\t")[1]}`).sort()).toEqual([
      "100644 README.md",
      "100644 assets/logo.png",
      "100644 src/index.ts",
      "100755 bin/run.sh",
    ]);
    // Binärinhalt unverändert angekommen (Größe und Blob-Id wie lokal berechnet).
    expect((await gitText(["cat-file", "-s", `${d2.commit}:assets/logo.png`], { gitDir: repoGitDir(repo.id) })).trim()).toBe(String(png.length));
    const header = Buffer.from(`blob ${png.length}\0`);
    const expectedOid = createHash("sha1").update(Buffer.concat([header, png])).digest("hex");
    expect((await gitText(["rev-parse", `${d2.commit}:assets/logo.png`], { gitDir: repoGitDir(repo.id) })).trim()).toBe(expectedOid);

    // Autor, Eintragender, Trailer.
    const meta = await gitText(["log", "-1", "--format=%an|%ae|%cn|%B", d2.commit], { gitDir: repoGitDir(repo.id) });
    expect(meta).toContain(`Erika Beispiel|nutzer-${user.id}@digital-brain.invalid|Digital Brain|Index ändern, alt weg`);
    expect(meta).toContain(`Digital-Brain-API-Key: Assistent (${key.prefix})`);

    // Lesewerkzeuge sehen den neuen Stand.
    const file = await call(c, "get_repo_file", { repo_id: repo.id, path: "src/index.ts" });
    expect(file.text).toContain("export const a = 2;");
    const log = await call(c, "get_repo_log", { repo_id: repo.id });
    expect((log.structuredContent as { commits: Array<{ oid: string }> }).commits[0].oid).toBe(d2.commit);
    expect((await call(c, "get_repo_file", { repo_id: repo.id, path: "assets/logo.png" })).text).toContain("Binary file");

    // Veralteter base_commit → [CONFLICT] mit Spitze, nichts geschrieben.
    const stale = await call(c, TOOL, { repo_id: repo.id, base_commit: d1.commit, message: "m", files: [{ path: "README.md", content: "überschrieben" }] });
    expect(stale.text).toContain("[CONFLICT]");
    expect(stale.text).toContain(d2.commit);
    expect(await tip(repo.id)).toBe(d2.commit);

    // Pfad-Angriffe und Datei/Ordner-Konflikte → [VALIDATION], Branch unverändert.
    for (const bad of [
      { files: [{ path: "../x", content: "x" }] },
      { files: [{ path: ".git/config", content: "x" }] },
      { files: [{ path: "/etc/passwd", content: "x" }] },
      { files: [{ path: "src\\x.ts", content: "x" }] },
      { files: [{ path: "src", content: "x" }] },
      { files: [{ path: "README.md/x", content: "x" }] },
      { files: [{ path: "a", content: "x" }, { path: "a", content: "y" }] },
      { delete: ["gibt-es-nicht.txt"] },
      { delete: ["src"] },
      { files: [{ path: "x.bin", content: "nicht base64!", encoding: "base64" }] },
    ]) {
      const res = await call(c, TOOL, { repo_id: repo.id, base_commit: d2.commit, message: "Angriff", ...bad });
      expect(res.isError, JSON.stringify(bad)).toBe(true);
      expect(res.text, JSON.stringify(bad)).toContain("[VALIDATION]");
    }
    expect(await tip(repo.id)).toBe(d2.commit);

    // Grenze: zu viele Dateien (Schema lehnt ab), nichts geschrieben.
    const many = Array.from({ length: 201 }, (_, i) => ({ path: `f${i}.txt`, content: "x" }));
    expect((await call(c, TOOL, { repo_id: repo.id, base_commit: d2.commit, message: "viele", files: many })).isError).toBe(true);
    expect(await tip(repo.id)).toBe(d2.commit);

    // Unveränderter Inhalt → kein Commit.
    const same = await call(c, TOOL, { repo_id: repo.id, base_commit: d2.commit, message: "gleich", files: [{ path: "README.md", content: "# Generator\n" }] });
    expect(same.isError).toBeFalsy();
    expect(same.structuredContent).toMatchObject({ changed: false, commit: d2.commit });
    expect(await tip(repo.id)).toBe(d2.commit);

    // Neuer Branch nur mit create_branch; Basis Standard-Branch; main bleibt.
    expect((await call(c, TOOL, { repo_id: repo.id, branch: "feature/neu", message: "m", files: [{ path: "f.txt", content: "F" }] })).text).toContain("create_branch");
    const fb = await call(c, TOOL, { repo_id: repo.id, branch: "feature/neu", create_branch: true, message: "Feature", files: [{ path: "f.txt", content: "F" }] });
    expect(fb.isError).toBeFalsy();
    expect(fb.structuredContent).toMatchObject({ createdBranch: true, previousCommit: null, branch: "feature/neu" });
    expect(await tip(repo.id, "feature/neu")).not.toBe(d2.commit);
    expect(await tip(repo.id)).toBe(d2.commit);
    expect((await call(c, TOOL, { repo_id: repo.id, branch: "HEAD", create_branch: true, message: "m", files: [{ path: "f", content: "F" }] })).text).toContain("[VALIDATION]");
    expect((await call(c, TOOL, { repo_id: repo.id, branch: "refs/heads/x", create_branch: true, message: "m", files: [{ path: "f", content: "F" }] })).text).toContain("[VALIDATION]");

    // Audit: Kanal API_KEY, Key-Id, Branch, alter/neuer Commit, Zahlen — keine Inhalte.
    const audits = await prisma.auditLog.findMany({ where: { action: "repo.commit", entityId: repo.id }, orderBy: { createdAt: "asc" } });
    expect(audits.length).toBe(4);
    const a2 = audits.find((a) => (a.details as { commit?: string }).commit === d2.commit)!;
    expect(a2).toMatchObject({ channel: "API_KEY", apiKeyId: key.id, projectId: project.id });
    expect(a2.details).toMatchObject({ branch: "main", previousCommit: d1.commit, commit: d2.commit, changed: true, files: 3, deleted: 1, keyName: "Assistent" });
    expect(JSON.stringify(audits.map((a) => a.details))).not.toContain("export const");

    // Herkunft für die Oberfläche (aus dem AuditLog, nur echte Commits).
    const origins = await repoCommitOrigins(actor, repo.id, [d1.commit, d2.commit, "f".repeat(40)]);
    expect(origins.get(d2.commit)?.keyName).toBe("Assistent");
    expect(origins.has("f".repeat(40))).toBe(false);
    await c.close();
  });

  it("Rate-Limit je Key", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const repo = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "R" });
    const key = await createApiKey(actor, { name: "k", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }], repoWrite: true });
    const c = await connect(key.secret);
    // Ungültige Aufrufe zählen mit (der Topf greift vor der Prüfung).
    for (let i = 0; i < 30; i++) expect((await call(c, TOOL, { repo_id: repo.id, message: "m" })).text).toContain("[VALIDATION]");
    expect((await call(c, TOOL, { repo_id: repo.id, message: "m" })).text).toContain("[RATE_LIMITED]");
    await c.close();
  });
});
