import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { PassThrough } from "node:stream";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createFile, deleteFile } from "@/lib/content/files";
import { blobExists, blobPath, commitBlob, lockBlob, stageBlob } from "@/lib/content/storage";
import { dataPath } from "@/lib/data-dir";
import { createFileDrop } from "@/lib/drops/service";
import { createRepo } from "@/lib/git/service";
import { repoGitDir } from "@/lib/git/paths";
import { CLEANUP_AFTER_DELETE_KEY, runOrphanCleanup } from "@/lib/maintenance/cleanup";
import { checkDataDirOwnership, instanceMarkerPath } from "@/lib/maintenance/instance";
import { prisma } from "@/lib/prisma";
import { deleteProject, deleteTopic } from "@/lib/projects/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const OLD = new Date(Date.now() - 3 * 24 * 3600_000);

async function makeOld(p: string) {
  await utimes(p, OLD, OLD);
}

/**
 * Zahl der Sitzungen, die auf die Advisory-Sperre eines Inhalts warten
 * (lockBlob: pg_advisory_xact_lock(hashtext('blob:<sha>'))). Ein bigint-Schlüssel
 * steht in pg_locks geteilt in classid (obere) und objid (untere 32 Bit).
 */
async function waitersOnBlobLock(sha256: string): Promise<number> {
  const rows = await prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pg_locks l, (SELECT hashtext(${`blob:${sha256}`})::bigint AS k) h
    WHERE l.locktype = 'advisory' AND NOT l.granted
      AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
      AND l.classid::bigint = (h.k >> 32) & 4294967295 AND l.objid::bigint = h.k & 4294967295 AND l.objsubid = 1`;
  return rows[0]?.n ?? 0;
}

describe.skipIf(!hasTestDb)("Aufräumen verwaister Daten", () => {
  let owner: Awaited<ReturnType<typeof makeUser>>;

  beforeAll(async () => {
    owner = await makeUser();
    // Kennungsdatei passend zur Testdatenbank (frühere Läufe gegen eine andere DB).
    if (!(await checkDataDirOwnership()).ok) await rm(instanceMarkerPath(), { force: true });
  });

  afterAll(async () => {
    await prisma.job.deleteMany({ where: { type: "maintenance.cleanup" } });
  });

  it("Löschen eines Projekts stellt den Aufräumlauf ein; Inhalte und Repo verschwinden, geteilte Inhalte bleiben", async () => {
    const keep = await makeProject(owner.user.id);
    const doomed = await makeProject(owner.user.id, ["t1"]);
    const shared = randomBytes(2048);
    const own = randomBytes(2048);
    const kept = await createFile(owner.actor, { projectId: keep.id, name: "geteilt.bin", content: shared });
    await createFile(owner.actor, { projectId: doomed.id, name: "geteilt.bin", content: shared });
    const gone = await createFile(owner.actor, { projectId: doomed.id, topicId: doomed.topics[0].id, name: "eigen.bin", content: own });
    const repo = await createRepo(owner.actor, { kind: "HOSTED", projectId: doomed.id, name: "Repo weg" });
    expect(existsSync(repoGitDir(repo.id))).toBe(true);
    // Indexstatus der Datei existiert (requestIndex) — nach dem Löschen ohne Quelle.
    expect(await prisma.indexStatus.count({ where: { sourceId: gone.id } })).toBe(1);

    await prisma.job.deleteMany({ where: { dedupeKey: CLEANUP_AFTER_DELETE_KEY } });
    await deleteProject(owner.actor, doomed.id);
    const job = await prisma.job.findFirst({ where: { dedupeKey: CLEANUP_AFTER_DELETE_KEY, status: "PENDING" } });
    expect(job?.type).toBe("maintenance.cleanup");

    // Ohne Mindestalter 0 bleibt der frisch geschriebene Inhalt noch liegen.
    const early = await runOrphanCleanup({ repoMinAgeMs: 0 });
    expect(early.skipped).toBe(false);
    expect(await blobExists(gone.sha256)).toBe(true);
    expect(existsSync(repoGitDir(repo.id))).toBe(false);

    const r = await runOrphanCleanup({ orphanMinAgeMs: 0, repoMinAgeMs: 0 });
    expect(r.skipped).toBe(false);
    expect(await blobExists(gone.sha256)).toBe(false);
    expect(await blobExists(kept.sha256)).toBe(true);
    expect(await prisma.indexStatus.count({ where: { sourceId: gone.id } })).toBe(0);
    expect(await prisma.indexStatus.count({ where: { sourceId: kept.id } })).toBe(1);
  });

  it("Löschen eines Topics stellt den Aufräumlauf ein", async () => {
    const p = await makeProject(owner.user.id, ["weg"]);
    await prisma.job.deleteMany({ where: { dedupeKey: CLEANUP_AFTER_DELETE_KEY } });
    await deleteTopic(owner.actor, p.topics[0].id);
    expect(await prisma.job.count({ where: { dedupeKey: CLEANUP_AFTER_DELETE_KEY, status: "PENDING" } })).toBe(1);
  });

  it("Wettlauf: Inhalt liegt schon an seinem Platz, die Zeile ist noch nicht festgeschrieben → bleibt", async () => {
    const p = await makeProject(owner.user.id);
    const staged = await stageBlob(randomBytes(4096));
    let placed!: () => void;
    let release!: () => void;
    const isPlaced = new Promise<void>((r) => (placed = r));
    const gate = new Promise<void>((r) => (release = r));
    const upload = prisma.$transaction(
      async (tx) => {
        await lockBlob(tx, staged.sha256);
        await commitBlob(staged);
        placed();
        await gate;
        const f = await tx.fileEntry.create({
          data: { projectId: p.id, name: "rennen.bin", mimeType: "application/octet-stream", size: staged.size, sha256: staged.sha256 },
        });
        await tx.fileVersion.create({ data: { fileId: f.id, version: 1, name: f.name, mimeType: f.mimeType, size: f.size, sha256: f.sha256 } });
      },
      { timeout: 30_000 },
    );
    await isPlaced;
    // Alt aussehen lassen: Das Mindestalter allein schützt hier nicht — die Sperre muss es.
    await makeOld(blobPath(staged.sha256));
    const cleanup = runOrphanCleanup({ orphanMinAgeMs: 0 });
    try {
      // Erst freigeben, wenn der Aufräumlauf nachweislich auf die Sperre des
      // Inhalts wartet — sonst wäre der Test auch ohne Sperre grün.
      await expect.poll(() => waitersOnBlobLock(staged.sha256), { timeout: 10_000, interval: 50 }).toBeGreaterThan(0);
    } finally {
      release();
    }
    await upload;
    const r = await cleanup;
    expect(r.skipped).toBe(false);
    expect(await blobExists(staged.sha256)).toBe(true);
  });

  it("Wettlauf: gleicher Inhalt wird hochgeladen, während der verwaiste gelöscht wird → Datei bleibt lesbar", async () => {
    const p = await makeProject(owner.user.id);
    for (let i = 0; i < 5; i++) {
      const content = randomBytes(1024);
      const first = await createFile(owner.actor, { projectId: p.id, name: `a${i}.bin`, content });
      await deleteFile(owner.actor, first.id);
      // removeUnreferencedBlobs hat den Inhalt schon entfernt — wieder hinlegen und alt machen,
      // als wäre er nach einem Projekt-Löschen liegengeblieben.
      const st = await stageBlob(content);
      await commitBlob(st);
      await makeOld(blobPath(st.sha256));
      const [, f] = await Promise.all([runOrphanCleanup({ orphanMinAgeMs: 0 }), createFile(owner.actor, { projectId: p.id, name: `b${i}.bin`, content })]);
      expect(await blobExists(f.sha256)).toBe(true);
      expect((await readFile(blobPath(f.sha256))).equals(content)).toBe(true);
    }
  });

  it("files/tmp: laufender Upload und frische Dateien bleiben, alte verschwinden", async () => {
    const tmpDir = path.join(dataPath("files"), "tmp");
    await mkdir(tmpDir, { recursive: true });
    const stale = path.join(tmpDir, `alt-${randomUUID()}`);
    const fresh = path.join(tmpDir, `frisch-${randomUUID()}`);
    await writeFile(stale, "x");
    await writeFile(fresh, "y");
    await makeOld(stale);

    const stream = new PassThrough();
    const staging = stageBlob(stream);
    stream.write(randomBytes(1000));
    const r = await runOrphanCleanup({ orphanMinAgeMs: 0 });
    stream.end(randomBytes(1000));
    const staged = await staging;

    expect(r.skipped).toBe(false);
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    expect(existsSync(staged.tempPath)).toBe(true);
    expect(staged.size).toBe(2000);
    await rm(fresh, { force: true });
    await rm(staged.tempPath, { force: true });
  });

  it("Transfer-Dateien: mit Zeile bleiben, ohne Zeile erst nach dem Mindestalter weg", async () => {
    const drop = await createFileDrop(owner.actor, { name: "d.txt", content: Buffer.from("hallo") });
    const row = await prisma.drop.findUniqueOrThrow({ where: { id: drop.id } });
    const own = path.join(dataPath("drops"), row.storageKey!);
    await makeOld(own);
    const stray = path.join(dataPath("drops"), randomBytes(16).toString("hex"));
    await writeFile(stray, "verwaist");

    await runOrphanCleanup();
    expect(existsSync(stray)).toBe(true); // zu jung: könnte gerade entstehen
    await makeOld(stray);
    await runOrphanCleanup();
    expect(existsSync(stray)).toBe(false);
    expect(existsSync(own)).toBe(true);
  });

  it("Indexstatus und Chunks ohne Quelle verschwinden (erst nach dem Mindestalter)", async () => {
    const p = await makeProject(owner.user.id);
    const ghost = `ghost${randomUUID().replace(/-/g, "").slice(0, 20)}`;
    await prisma.indexStatus.create({ data: { sourceType: "NOTE", sourceId: ghost, state: "INDEXED" } });
    await prisma.$executeRaw`INSERT INTO "Chunk" ("id", "sourceType", "sourceId", "projectId", "position", "content")
      VALUES (${`c${ghost}`}, 'NOTE', ${ghost}, ${p.id}, 0, 'Geisterinhalt')`;

    await runOrphanCleanup();
    expect(await prisma.indexStatus.count({ where: { sourceId: ghost } })).toBe(1);

    await prisma.$executeRaw`UPDATE "IndexStatus" SET "updatedAt" = ${OLD} WHERE "sourceId" = ${ghost}`;
    await prisma.$executeRaw`UPDATE "Chunk" SET "createdAt" = ${OLD} WHERE "sourceId" = ${ghost}`;
    const r = await runOrphanCleanup();
    expect(r.skipped).toBe(false);
    expect(await prisma.indexStatus.count({ where: { sourceId: ghost } })).toBe(0);
    expect(await prisma.chunk.count({ where: { sourceId: ghost } })).toBe(0);
  });

  it("gehört der Datenordner zu einer anderen Datenbank, wird nichts gelöscht", async () => {
    const stray = path.join(dataPath("drops"), randomBytes(16).toString("hex"));
    await writeFile(stray, "fremd");
    await makeOld(stray);
    const marker = instanceMarkerPath();
    const original = await readFile(marker, "utf8");
    try {
      await writeFile(marker, JSON.stringify({ instanceId: randomUUID() }));
      const r = await runOrphanCleanup({ orphanMinAgeMs: 0 });
      expect(r.skipped).toBe(true);
      expect(existsSync(stray)).toBe(true);
    } finally {
      await writeFile(marker, original);
    }
    expect((await runOrphanCleanup()).skipped).toBe(false);
    expect(existsSync(stray)).toBe(false);
  });

  it("fehlt die Kennungsdatei, beansprucht der erste Lauf den Ordner", async () => {
    await rm(instanceMarkerPath(), { force: true });
    const r = await checkDataDirOwnership();
    expect(r.ok && r.claimed).toBe(true);
    const again = await checkDataDirOwnership();
    expect(again.ok && !again.claimed).toBe(true);
  });
});
