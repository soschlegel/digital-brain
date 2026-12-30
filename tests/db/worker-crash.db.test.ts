import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { dataDir, dataPath, type DataArea } from "@/lib/data-dir";
import { requeueOwnOrphans, workerId } from "@/lib/jobs/orphans";
import { claimJobs, enqueue } from "@/lib/jobs/queue";
import type { JobType } from "@/lib/jobs/types";
import { runOrphanCleanup } from "@/lib/maintenance/cleanup";
import { checkDataDirOwnership, instanceMarkerPath } from "@/lib/maintenance/instance";
import { cleanupWorkDirsAtStart, removeOrphanWorkDirs } from "@/lib/maintenance/work-dirs";
import { prisma } from "@/lib/prisma";

import { hasTestDb } from "./helpers";

const UUID = "0b5f2f0e-1c1d-4c7e-9a55-0123456789ab";
const A = "cmaaaaaaaaaaaaaaaaaaaaaaa";
const B = "cmbbbbbbbbbbbbbbbbbbbbbbb";
const AREAS: DataArea[] = ["texterkennung", "transkription", "github-sicherung", "models"];

/** Legt einen Arbeitsordner mit Inhalt (bzw. bei `file` eine Datei) an, wie ihn ein älterer Lauf hinterließ. */
async function leave(area: DataArea, name: string, opts: { file?: boolean; fresh?: boolean } = {}): Promise<string> {
  const p = path.join(dataPath(area), name);
  await mkdir(opts.file ? path.dirname(p) : p, { recursive: true });
  await writeFile(opts.file ? p : path.join(p, "seite-1.png"), "privat");
  const at = new Date(Date.now() + (opts.fresh ? 60_000 : -60_000));
  await utimes(p, at, at);
  return p;
}

const running = (type: JobType, payload: object) => prisma.job.create({ data: { type, payload, status: "RUNNING", lockedAt: new Date(), lockedBy: "anderer-rechner:7" } });

/** Prozessnummer, die es gab und nicht mehr gibt. */
const deadPid = () => spawnSync(process.execPath, ["-e", ""]).pid;

describe.skipIf(!hasTestDb)("Nach hartem Ende des Workers (Issue #189)", () => {
  beforeAll(async () => {
    if (!(await checkDataDirOwnership()).ok) await rm(instanceMarkerPath(), { force: true });
  });
  beforeEach(async () => {
    await prisma.job.deleteMany({});
    for (const a of AREAS) await rm(dataPath(a), { recursive: true, force: true });
  });
  afterEach(async () => {
    await prisma.job.deleteMany({});
    for (const a of AREAS) await rm(dataPath(a), { recursive: true, force: true });
  });

  it("entfernt verwaiste Arbeitsordner aller Bereiche, die laufender Aufträge bleiben", async () => {
    const orphans = [
      await leave("texterkennung", `${A}-${UUID}`),
      await leave("texterkennung", `${A}-ki-${UUID}`),
      await leave("transkription", `${A}-0a1b2c3d`),
      await leave("github-sicherung", A),
      await leave("models", ".ggml-tiny.bin.0a1b2c3d4e5f.tmp", { file: true }),
    ];
    const inUse = [
      await leave("texterkennung", `${B}-${UUID}`),
      await leave("transkription", `${B}-0a1b2c3d`),
      await leave("github-sicherung", B),
      await leave("models", ".ggml-base.bin.0a1b2c3d4e5f.tmp", { file: true }),
    ];
    await running("ocr.run", { fileId: B, sha256: "x" });
    await running("transcription.run", { transcriptId: B });
    await running("github.backup", { targetId: B });
    await running("transcription.model.download", { model: "base" });
    // Ein wartender Auftrag hat noch keinen Ordner: schützt nicht.
    await enqueue("ocr.run", { fileId: A, sha256: "x" });

    expect(await removeOrphanWorkDirs()).toBe(orphans.length);
    expect(orphans.filter((p) => existsSync(p))).toEqual([]);
    expect(inUse.filter((p) => !existsSync(p))).toEqual([]);
  });

  it("der Ordner des Bildmodells bleibt, solange es läuft", async () => {
    const p = await leave("texterkennung", `${B}-ki-${UUID}`);
    const job = await running("llm.vision", { fileId: B, sha256: "x" });
    expect(await removeOrphanWorkDirs()).toBe(0);
    expect(existsSync(p)).toBe(true);
    await prisma.job.update({ where: { id: job.id }, data: { status: "DONE" } });
    expect(await removeOrphanWorkDirs()).toBe(1);
  });

  it("fasst nichts anderes an: fremde Namen, fertige Modelle, eben Angelegtes, Ziele von Links", async () => {
    const outside = path.join(dataDir(), "nicht-anfassen");
    await mkdir(outside, { recursive: true });
    await writeFile(path.join(outside, "wichtig.txt"), "bleibt");
    const kept = [
      await leave("texterkennung", "eigener-ordner"),
      await leave("texterkennung", `${A}-${UUID}.zip`, { file: true }),
      // Richtiger Name, aber eine Datei statt eines Ordners.
      await leave("transkription", `${A}-0a1b2c3d`, { file: true }),
      await leave("models", "ggml-tiny.bin", { file: true }),
      await leave("github-sicherung", A, { fresh: true }),
    ];
    // „junction“ geht unter Windows ohne besondere Rechte.
    const link = path.join(dataPath("texterkennung"), `${B}-${UUID}`);
    await symlink(outside, link, "junction");
    try {
      expect(await removeOrphanWorkDirs()).toBe(0);
      expect(kept.filter((p) => !existsSync(p))).toEqual([]);
      expect(existsSync(path.join(outside, "wichtig.txt"))).toBe(true);
    } finally {
      await rm(link, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("der Aufräumlauf nimmt sie mit; gehört der Datenordner einer anderen Datenbank, bleibt alles", async () => {
    await leave("texterkennung", `${A}-${UUID}`);
    expect(await runOrphanCleanup()).toMatchObject({ skipped: false, workDirs: 1 });

    const p = await leave("texterkennung", `${A}-${UUID}`);
    await writeFile(instanceMarkerPath(), JSON.stringify({ instanceId: UUID }));
    try {
      const logs: string[] = [];
      expect(await cleanupWorkDirsAtStart((m) => logs.push(m))).toBe(0);
      expect(logs.join()).toContain("anderen Datenbank");
      expect(existsSync(p)).toBe(true);
    } finally {
      await rm(instanceMarkerPath(), { force: true });
    }
    expect(await cleanupWorkDirsAtStart(() => undefined)).toBe(1);
  });

  it("reiht Aufträge des toten Vorgängers sofort ein, mit kurzer Pause; danach ist ihr Ordner frei", async () => {
    const claim = async (lockedBy: string, maxAttempts = 2) => {
      const { id } = await enqueue("ocr.run", { fileId: A, sha256: "x" }, { maxAttempts });
      expect(await claimJobs(lockedBy, ["ocr.run"], 1)).toHaveLength(1);
      return id;
    };
    const dead = await claim(`${hostname()}:${deadPid()}`);
    // Im Container hat der neue Prozess dieselbe Nummer wie sein Vorgänger.
    const samePid = await claim(workerId());
    const alive = await claim(`${hostname()}:${process.ppid}`);
    const elsewhere = await claim(`anderer-rechner:${process.pid}`);
    const lastTry = await claim(workerId(), 1);
    const p = await leave("texterkennung", `${A}-${UUID}`);

    const now = new Date();
    expect(await requeueOwnOrphans(now)).toBe(2);
    const rows = new Map((await prisma.job.findMany()).map((j) => [j.id, j]));
    for (const id of [dead, samePid]) {
      expect(rows.get(id)).toMatchObject({ status: "PENDING", attempts: 1, lockedBy: null, lockedAt: null });
      expect(rows.get(id)!.runAt.getTime()).toBe(now.getTime() + 10_000);
    }
    for (const id of [alive, elsewhere, lastTry]) expect(rows.get(id)!.status).toBe("RUNNING");

    // Noch halten andere die Datei; erst ohne sie ist der Ordner verwaist.
    expect(await removeOrphanWorkDirs()).toBe(0);
    await prisma.job.deleteMany({ where: { id: { in: [alive, elsewhere, lastTry] } } });
    expect(await removeOrphanWorkDirs()).toBe(1);
    expect(existsSync(p)).toBe(false);
  });
});
