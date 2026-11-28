import { afterEach, describe, expect, it } from "vitest";

import { claimJobs, completeJob, enqueue, failJob, recoverStaleJobs } from "@/lib/jobs/queue";
import { prisma } from "@/lib/prisma";
import { publish, subscribeEvents, type RealtimeEnvelope } from "@/lib/realtime/events";
import { startWorker } from "@/worker/runner";

import { hasTestDb } from "./helpers";

describe.skipIf(!hasTestDb)("Warteschlange und Ereignisse", () => {
  afterEach(async () => {
    await prisma.job.deleteMany({});
  });

  it("zwei Worker greifen nie denselben Job (SKIP LOCKED)", async () => {
    for (let i = 0; i < 6; i++) await enqueue("system.noop", { note: String(i) });
    const [a, b] = await Promise.all([claimJobs("w1", ["system.noop"], 4), claimJobs("w2", ["system.noop"], 4)]);
    const ids = [...a, ...b].map((j) => j.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(6);
    expect(a.every((j) => j.attempts === 1)).toBe(true);
  });

  it("Fehler: Wiederholung mit Backoff, dann FAILED", async () => {
    const { id } = await enqueue("system.noop", {}, { maxAttempts: 2 });
    let [job] = await claimJobs("w", ["system.noop"], 1);
    expect(await failJob(job, new Error("eins"))).toBe("PENDING");
    let row = await prisma.job.findUniqueOrThrow({ where: { id } });
    expect(row.runAt.getTime()).toBeGreaterThan(Date.now());
    expect(row.lastError).toContain("eins");
    // Nicht fällig → nicht abholbar.
    expect(await claimJobs("w", ["system.noop"], 1)).toHaveLength(0);
    await prisma.job.update({ where: { id }, data: { runAt: new Date(Date.now() - 1000) } });
    [job] = await claimJobs("w", ["system.noop"], 1);
    expect(job.attempts).toBe(2);
    expect(await failJob(job, "zwei")).toBe("FAILED");
    row = await prisma.job.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("FAILED");
    expect(row.finishedAt).not.toBeNull();
  });

  it("dedupeKey: höchstens ein offener Job", async () => {
    const a = await enqueue("system.noop", {}, { dedupeKey: "k1" });
    const b = await enqueue("system.noop", {}, { dedupeKey: "k1" });
    expect(b).toEqual({ id: a.id, deduplicated: true });
    const [job] = await claimJobs("w", ["system.noop"], 1);
    await completeJob(job.id);
    const c = await enqueue("system.noop", {}, { dedupeKey: "k1" });
    expect(c.deduplicated).toBe(false);
  });

  it("verwaiste RUNNING-Jobs werden wieder eingereiht", async () => {
    const { id } = await enqueue("system.noop", {});
    await claimJobs("w", ["system.noop"], 1);
    await prisma.job.update({ where: { id }, data: { lockedAt: new Date(Date.now() - 3_600_000) } });
    expect(await recoverStaleJobs(60_000)).toBe(1);
    expect((await prisma.job.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING");
  });

  it("NOTIFY/LISTEN: Ereignis kommt beim Abonnenten an", async () => {
    const sub = subscribeEvents({ log: () => {} });
    try {
      const got = new Promise<RealtimeEnvelope>((resolve) => sub.on("job.enqueued", (e) => resolve(e)));
      // LISTEN braucht einen Moment; mehrfach senden, bis es ankommt.
      let received: RealtimeEnvelope | undefined;
      void got.then((e) => (received = e));
      for (let i = 0; i < 50 && !received; i++) {
        await publish("job.enqueued", { jobType: "probe" });
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(received?.data).toEqual({ jobType: "probe" });
    } finally {
      await sub.close();
    }
  });

  it("Worker führt Jobs aus und beendet sich sauber", async () => {
    const seen: string[] = [];
    const worker = startWorker({
      handlers: {
        "system.noop": async (payload) => {
          seen.push(payload.note ?? "");
        },
      },
      pollMs: 100,
      log: () => {},
    });
    const { id } = await enqueue("system.noop", { note: "hallo" });
    for (let i = 0; i < 50 && seen.length === 0; i++) await new Promise((r) => setTimeout(r, 100));
    await worker.stop();
    expect(seen).toEqual(["hallo"]);
    expect((await prisma.job.findUniqueOrThrow({ where: { id } })).status).toBe("DONE");
  });
});

describe.skipIf(!hasTestDb)("Chunk-Tabelle (pgvector, Volltext)", () => {
  it("speichert Vektoren, füllt tsv per Trigger und sucht", async () => {
    const owner = await prisma.user.create({ data: { email: `c-${Date.now()}@test.invalid` } });
    const project = await prisma.project.create({ data: { slug: `c-${Date.now()}`, name: "c", ownerId: owner.id } });
    const id1 = `c1-${project.id}`;
    const id2 = `c2-${project.id}`;
    const vec = (x: number) => `[${Array.from({ length: 384 }, (_, i) => (i === 0 ? x : 0.001)).join(",")}]`;
    await prisma.$executeRaw`INSERT INTO "Chunk" ("id","sourceType","sourceId","projectId","position","content","embedding")
      VALUES (${id1},'NOTE','n1',${project.id},0,'Apfelkuchen mit Zimt',${vec(1)}::vector),
             (${id2},'NOTE','n2',${project.id},0,'Datenbank Indizes',${vec(-1)}::vector)`;
    const nearest = await prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Chunk" WHERE "embedding" IS NOT NULL AND "projectId" = ${project.id}
      ORDER BY "embedding" <=> ${vec(0.9)}::vector LIMIT 1`;
    expect(nearest[0].id).toBe(id1);
    const text = await prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Chunk" WHERE "tsv" @@ plainto_tsquery('simple', 'datenbank') AND "projectId" = ${project.id}`;
    expect(text.map((r) => r.id)).toEqual([id2]);
    await prisma.project.delete({ where: { id: project.id } });
    expect(await prisma.chunk.count({ where: { projectId: project.id } })).toBe(0);
  });
});
