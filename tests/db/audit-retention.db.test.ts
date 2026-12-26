import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createNote, saveNote } from "@/lib/content/notes";
import { createRepo, repoCommitOrigins } from "@/lib/git/service";
import { purgeAuditLog } from "@/lib/maintenance/audit-retention";
import { loadSidebar, recordVisit } from "@/lib/navigation/service";
import { listRecentChanges } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";
import { maintenanceHandlers } from "@/worker/handlers/maintenance";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const DAY = 86_400_000;
const NOW = new Date("2026-12-26T12:00:00.000Z");
const at = (ms: number) => new Date(NOW.getTime() - ms);

describe.skipIf(!hasTestDb)("AuditLog: Aufbewahrung", () => {
  let mark: string;
  const row = (createdAt: Date, extra: object = {}) =>
    prisma.auditLog.create({ data: { channel: "SYSTEM", action: "test.audit", entityType: "Test", entityId: mark, createdAt, ...extra } });
  const left = () => prisma.auditLog.count({ where: { entityId: mark } });

  beforeEach(() => {
    mark = randomUUID();
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await prisma.auditLog.deleteMany({ where: { action: "test.audit" } });
  });

  it("löscht nur Älteres, genau am Stichtag bleibt; in Portionen; ein zweiter Lauf findet nichts", async () => {
    await purgeAuditLog({ now: NOW, days: 365 }); // Reste anderer Tests
    const edge = await row(at(365 * DAY));
    const young = await row(at(10 * DAY));
    for (let i = 1; i <= 5; i++) await row(at(365 * DAY + i));
    expect(await purgeAuditLog({ now: NOW, days: 365, batchSize: 2 })).toEqual({ days: 365, deleted: 5, batches: 3 });
    const ids = (await prisma.auditLog.findMany({ where: { entityId: mark }, select: { id: true } })).map((r) => r.id);
    expect(ids.sort()).toEqual([edge.id, young.id].sort());
    expect(await purgeAuditLog({ now: NOW, days: 365, batchSize: 2 })).toEqual({ days: 365, deleted: 0, batches: 0 });
  });

  it("0 = nie löschen; beim Beenden des Workers keine weitere Portion", async () => {
    await row(at(5000 * DAY));
    expect((await purgeAuditLog({ now: NOW, days: 0 })).deleted).toBe(0);
    expect((await purgeAuditLog({ now: NOW, days: 365, signal: AbortSignal.abort() })).deleted).toBe(0);
    expect(await left()).toBe(1);
  });

  it("der Aufräumlauf des Workers liest die Variable, löscht und nennt die Zahl", async () => {
    const run = async () => {
      const lines: string[] = [];
      const ctx = { log: (m: string) => lines.push(m), signal: new AbortController().signal } as never;
      await maintenanceHandlers["maintenance.cleanup"]!({}, {} as never, ctx);
      return lines.join("\n");
    };
    await row(new Date(Date.now() - 40 * DAY));
    vi.stubEnv("AUDIT_RETENTION_DAYS", "0");
    expect(await run()).toContain("Löschen ausgeschaltet");
    vi.stubEnv("AUDIT_RETENTION_DAYS", "Unsinn");
    expect(await run()).toMatch(/ungültig[\s\S]*älter als 365 Tage/);
    expect(await left()).toBe(1);
    vi.stubEnv("AUDIT_RETENTION_DAYS", "30");
    expect(await run()).toMatch(/AuditLog: \d+ Einträge älter als 30 Tage gelöscht/);
    expect(await left()).toBe(0);
  });

  it("Repos: Herkunft eines Commits und letzter Push bleiben, solange das Repo besteht", async () => {
    const { user, actor } = await makeUser();
    const { user: pusher } = await makeUser();
    const project = await makeProject(user.id);
    const repo = await createRepo(actor, { kind: "HOSTED", projectId: project.id, name: "Alt" });
    await prisma.repo.update({ where: { id: repo.id }, data: { lastPushedAt: at(700 * DAY) } });
    const oid = "a".repeat(40);
    const base = { entityType: "Repo", entityId: repo.id, projectId: project.id };
    await row(at(800 * DAY), { ...base, action: "repo.commit", channel: "API_KEY", details: { commit: oid, changed: true, keyName: "Alter Key" } });
    const oldPush = await row(at(750 * DAY), { ...base, action: "repo.push", userId: user.id });
    const lastPush = await row(at(700 * DAY), { ...base, action: "repo.push", userId: pusher.id });
    await row(at(700 * DAY), { ...base, action: "repo.commit", entityId: mark });

    await purgeAuditLog({ now: NOW, days: 365 });
    expect(await prisma.auditLog.findUnique({ where: { id: oldPush.id } })).toBeNull();
    expect(await prisma.auditLog.findUnique({ where: { id: lastPush.id } })).not.toBeNull();
    expect(await left()).toBe(0); // Repo gibt es nicht (mehr)
    expect((await repoCommitOrigins(actor, repo.id, [oid])).get(oid)).toEqual({ keyName: "Alter Key" });
    const recent = (await listRecentChanges(actor)).find((i) => i.id === repo.id);
    expect(recent?.whoId).toBe(pusher.id);
  });

  it("„Neues“: Ein fortgeschriebener Eintrag zählt nach dem Besuch wieder als neu", async () => {
    const { user, actor } = await makeUser();
    const { actor: member } = await makeUser();
    const project = await makeProject(user.id);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: member.userId, role: "VIEWER" } });
    const isNew = async () => (await loadSidebar(member)).find((p) => p.id === project.id)?.hasNew;
    const note = await createNote(actor, { projectId: project.id, title: "N", content: "x" });
    await saveNote(actor, note.id, { content: "a", autosave: true });
    // Alles Bisherige liegt vor dem Besuch.
    await prisma.auditLog.updateMany({ where: { projectId: project.id }, data: { createdAt: new Date(Date.now() - 60_000) } });
    await recordVisit(member, { projectId: project.id, topicId: null }, new Date(Date.now() - 30_000));
    expect(await isNew()).toBe(false);
    expect((await saveNote(actor, note.id, { content: "ab", autosave: true })).coalesced).toBe(true);
    expect(await prisma.auditLog.count({ where: { entityId: note.id, action: "note.update" } })).toBe(1);
    expect(await isNew()).toBe(true);
  });
});
