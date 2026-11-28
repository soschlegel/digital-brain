import { beforeEach, describe, expect, it } from "vitest";

import { claimJobs, completeJob, enqueue, failJob } from "@/lib/jobs/queue";
import { ensurePeriodicJobs, PERIODIC_TASKS, runPurgeJobs, startPeriodicScheduler, type PeriodicTask } from "@/lib/maintenance/periodic";
import { prisma } from "@/lib/prisma";

import { hasTestDb } from "./helpers";

const HOUR = 3600_000;
const task: PeriodicTask = { type: "system.noop", everyMs: HOUR, maxAttempts: 1 };

describe.skipIf(!hasTestDb)("Wiederkehrende Jobs", () => {
  beforeEach(async () => {
    await prisma.job.deleteMany({});
  });

  it("plant genau einen offenen Job je Aufgabe, auch bei gleichzeitigen Aufrufen", async () => {
    const results = await Promise.all([ensurePeriodicJobs([task]), ensurePeriodicJobs([task]), ensurePeriodicJobs([task])]);
    expect(results.flat()).toEqual(["system.noop"]);
    expect(await prisma.job.count({ where: { type: "system.noop" } })).toBe(1);
    expect(await ensurePeriodicJobs([task])).toEqual([]);
  });

  it("nächster Lauf ein Intervall nach dem letzten Ende — auch nach endgültigem Scheitern", async () => {
    await ensurePeriodicJobs([task]);
    const [job] = await claimJobs("w", ["system.noop"], 1);
    // Läuft gerade → nichts Neues.
    expect(await ensurePeriodicJobs([task])).toEqual([]);
    expect(await failJob(job, new Error("kaputt"))).toBe("FAILED");

    const now = new Date();
    expect(await ensurePeriodicJobs([task], now)).toEqual(["system.noop"]);
    const next = await prisma.job.findFirstOrThrow({ where: { type: "system.noop", status: "PENDING" } });
    expect(Math.abs(next.runAt.getTime() - (Date.now() + HOUR))).toBeLessThan(60_000);
    expect(next.dedupeKey).toBe("periodic:system.noop");
  });

  it("lange nicht gelaufen → sofort fällig", async () => {
    await ensurePeriodicJobs([task]);
    const [job] = await claimJobs("w", ["system.noop"], 1);
    await completeJob(job.id);
    await prisma.job.update({ where: { id: job.id }, data: { finishedAt: new Date(Date.now() - 5 * HOUR) } });
    await ensurePeriodicJobs([task]);
    const next = await prisma.job.findFirstOrThrow({ where: { type: "system.noop", status: "PENDING" } });
    expect(next.runAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("ein offener Job aus anderem Anlass (z. B. Selbst-Neuplanung) genügt", async () => {
    await enqueue("system.noop", {}, { dedupeKey: "anderer:schluessel", runAt: new Date(Date.now() + 10 * HOUR) });
    expect(await ensurePeriodicJobs([task])).toEqual([]);
  });

  it("die festen Aufgaben: Aufräumen, Transfer, Spiegel, alte Jobs", async () => {
    const created = await ensurePeriodicJobs();
    expect(created.sort()).toEqual(PERIODIC_TASKS.map((t) => t.type).sort());
    expect(created).toEqual(expect.arrayContaining(["maintenance.cleanup", "drops.cleanup", "git.mirror.ensure", "maintenance.purge-jobs"]));
    // Transfer behält seinen Schlüssel, damit „früherer Termin gewinnt“ weiter greift.
    expect((await prisma.job.findFirstOrThrow({ where: { type: "drops.cleanup" } })).dedupeKey).toBe("drops:cleanup");
  });

  it("Planer im Worker: Aufgaben ohne Handler werden übersprungen", async () => {
    const s = startPeriodicScheduler({ handledTypes: ["system.noop"], tasks: [task, { type: "drops.cleanup", everyMs: HOUR }], log: () => undefined });
    await s.tick();
    s.stop();
    expect(await prisma.job.count({ where: { type: "system.noop" } })).toBe(1);
    expect(await prisma.job.count({ where: { type: "drops.cleanup" } })).toBe(0);
  });

  it("alte erledigte und sehr alte gescheiterte Jobs werden gelöscht", async () => {
    const mk = async (status: "DONE" | "FAILED", ageMs: number) =>
      (await prisma.job.create({ data: { type: "system.noop", status, finishedAt: new Date(Date.now() - ageMs) } })).id;
    const oldDone = await mk("DONE", 8 * 24 * HOUR);
    const newDone = await mk("DONE", HOUR);
    const oldFailed = await mk("FAILED", 31 * 24 * HOUR);
    const newFailed = await mk("FAILED", 8 * 24 * HOUR);
    const r = await runPurgeJobs();
    expect(r).toEqual({ done: 1, failed: 1 });
    const left = new Set((await prisma.job.findMany({ select: { id: true } })).map((j) => j.id));
    expect(left.has(oldDone) || left.has(oldFailed)).toBe(false);
    expect(left.has(newDone) && left.has(newFailed)).toBe(true);
  });
});
