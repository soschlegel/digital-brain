/**
 * „Index neu aufbauen“ an einem Repo (Issue #192): Der Neuaufbau erzeugt die
 * Abschnitte ALLER Dateien neu, der normale Lauf überspringt Unverändertes.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccessDeniedError } from "@/lib/errors";
import { REPO_INDEX_LIMITS } from "@/lib/git/index-source";
import { repoGitDir } from "@/lib/git/paths";
import { createRepo, rebuildRepoIndex } from "@/lib/git/service";
import { prisma } from "@/lib/prisma";
import { runIndexJob } from "@/lib/rag/indexing";

import { hasTestDb, makeProject, makeUser } from "./helpers";

/** Dateinamen, deren Textauszug gerade „abstürzt“ (Fehler der Umgebung, nicht der Datei). */
const crashing = vi.hoisted(() => new Set<string>());
vi.mock("@/lib/rag/extract-safe", async (original) => {
  const real = await original<typeof import("@/lib/rag/extract-safe")>();
  return {
    ...real,
    extractDocument: async (...args: Parameters<typeof real.extractDocument>) => {
      if (crashing.has(args[1].name)) throw new Error("Textauszug abgebrochen: Test");
      return real.extractDocument(...args);
    },
  };
});

const work = mkdtempSync(path.join(tmpdir(), "db-reindex-test-"));
const FILES = ["a.md", "b.md", "c.md"];
const VECTOR = Array.from({ length: 384 }, (_, i) => (i === 0 ? 1 : 0));

function git(args: string[]) {
  const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false"];
  const r = spawnSync("git", [...identity, ...args], { cwd: work, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
}

let embedded: string[] = [];
/** Zählt je Lauf, welche Dateien eingebettet wurden. */
const embed = async (texts: string[]) => {
  embedded.push(...texts);
  return texts.map(() => VECTOR);
};
const embeddedFiles = () => FILES.filter((f) => embedded.some((t) => t.includes(f)));

async function rows(repoId: string) {
  return prisma.$queryRaw<Array<{ id: string; path: string; content: string; vector: string | null }>>`
    SELECT "id", "sourcePath" AS path, "content", "embedding"::text AS vector
    FROM "Chunk" WHERE "sourceType" = 'REPO' AND "sourceId" = ${repoId} ORDER BY "sourcePath", "position"`;
}

const batchFiles = REPO_INDEX_LIMITS.batchFiles;

describe.skipIf(!hasTestDb)("Repo: Index neu aufbauen", () => {
  beforeEach(() => {
    embedded = [];
    crashing.clear();
    // Eine Datei je Stapel: So lässt sich ein Lauf zwischen zwei Dateien unterbrechen.
    REPO_INDEX_LIMITS.batchFiles = 1;
  });
  afterEach(() => {
    REPO_INDEX_LIMITS.batchFiles = batchFiles;
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  async function indexedRepo() {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const repo = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "Garten" });
    rmSync(path.join(work, ".git"), { recursive: true, force: true });
    git(["init", "-q", "-b", "main"]);
    for (const f of FILES) writeFileSync(path.join(work, f), `# Datei ${f}\n\nInhalt von ${f}.\n`);
    git(["add", "-A"]);
    git(["commit", "-q", "-m", "Anfang"]);
    git(["push", "-q", repoGitDir(repo.id), "main"]);
    expect((await runIndexJob("REPO", repo.id, { embed })).result).toBe("indexed");
    expect(embeddedFiles()).toEqual(FILES);
    embedded = [];
    return { actor, project, repo };
  }

  it("erzeugt auch Abschnitte unveränderter Dateien neu; der normale Lauf überspringt sie", async () => {
    const { actor, repo } = await indexedRepo();
    const before = await rows(repo.id);
    // Falscher Text, fehlender Vektor, ganz fehlende Datei (z. B. Auszug war gescheitert).
    await prisma.$executeRaw`UPDATE "Chunk" SET "content" = 'verfälscht' WHERE "sourceId" = ${repo.id} AND "sourcePath" = 'a.md'`;
    await prisma.$executeRaw`UPDATE "Chunk" SET "embedding" = NULL WHERE "sourceId" = ${repo.id} AND "sourcePath" = 'b.md'`;
    await prisma.chunk.deleteMany({ where: { sourceId: repo.id, sourcePath: "c.md" } });

    await runIndexJob("REPO", repo.id, { embed });
    expect(embedded).toEqual([]);
    expect((await rows(repo.id)).map((r) => r.path)).toEqual(["a.md", "b.md"]);

    await rebuildRepoIndex(actor, repo.id);
    const sizes: number[] = [];
    await runIndexJob("REPO", repo.id, {
      embed: async (texts) => {
        sizes.push((await rows(repo.id)).length);
        return embed(texts);
      },
    });
    expect(embeddedFiles()).toEqual(FILES);
    const after = await rows(repo.id);
    expect(after.map(({ path: p, content, vector }) => ({ p, content, vector }))).toEqual(
      before.map(({ path: p, content, vector }) => ({ p, content, vector })),
    );
    const oldIds = new Set(before.map((r) => r.id));
    expect(after.some((r) => oldIds.has(r.id))).toBe(false);
    // Alte Abschnitte bleiben, bis die neuen fertig sind: Der Index ist nie leer.
    expect(sizes).toEqual([2, 2, 2]);

    // Danach gilt wieder: Unverändertes bleibt.
    embedded = [];
    await runIndexJob("REPO", repo.id, { embed });
    expect(embedded).toEqual([]);
  });

  it("macht nach einem Abbruch dort weiter, wo er war, auch wenn inzwischen gepusht wurde", async () => {
    const { actor, repo } = await indexedRepo();
    await rebuildRepoIndex(actor, repo.id);
    let calls = 0;
    await expect(
      runIndexJob("REPO", repo.id, {
        embed: async (texts) => {
          if (++calls === 2) throw new Error("Worker beendet");
          return embed(texts);
        },
      }),
    ).rejects.toThrow("Worker beendet");
    expect(embeddedFiles()).toEqual(["a.md"]);

    writeFileSync(path.join(work, "neu.md"), "# Neu\n\nText.\n");
    git(["add", "-A"]);
    git(["commit", "-q", "-m", "neu"]);
    git(["push", "-q", repoGitDir(repo.id), "main"]);
    rmSync(path.join(work, "neu.md"));
    embedded = [];
    await runIndexJob("REPO", repo.id, { embed });
    expect(embeddedFiles()).toEqual(["b.md", "c.md"]);
    expect(embedded.some((t) => t.includes("neu.md"))).toBe(true);
  });

  it("ein während eines Laufs angeforderter Neuaufbau geht nicht verloren", async () => {
    const { actor, repo } = await indexedRepo();
    await rebuildRepoIndex(actor, repo.id);
    let calls = 0;
    const running = await runIndexJob("REPO", repo.id, {
      embed: async (texts) => {
        if (++calls === 2) await rebuildRepoIndex(actor, repo.id);
        return embed(texts);
      },
    });
    expect(running.result).toBe("stale");
    embedded = [];
    await runIndexJob("REPO", repo.id, { embed });
    expect(embeddedFiles()).toEqual(FILES);
  });

  it("stürzt der Textauszug ab, bleiben die alten Abschnitte und der nächste Lauf holt die Datei nach", async () => {
    const { actor, repo } = await indexedRepo();
    const before = (await rows(repo.id)).filter((r) => r.path === "b.md");
    await rebuildRepoIndex(actor, repo.id);
    crashing.add("b.md");
    await runIndexJob("REPO", repo.id, { embed });
    expect(embeddedFiles()).toEqual(["a.md", "c.md"]);
    expect((await rows(repo.id)).filter((r) => r.path === "b.md")).toEqual(before);

    crashing.clear();
    embedded = [];
    await runIndexJob("REPO", repo.id, { embed });
    expect(embeddedFiles()).toEqual(["b.md"]);
  });

  it("braucht Bearbeitungsrecht", async () => {
    const { project, repo } = await indexedRepo();
    const { actor: viewer } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });
    await expect(rebuildRepoIndex(viewer, repo.id)).rejects.toThrow(AccessDeniedError);
  });
});
