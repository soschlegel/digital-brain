import { describe, expect, it } from "vitest";

import { getProjectRole, getTopicRole, listVisibleProjects, readableWhere, requireContentRole, requireProjectView } from "@/lib/access";
import type { Actor } from "@/lib/access/types";
import { actorFromApiKey, createApiKey, revokeApiKey } from "@/lib/auth/api-keys";
import { AccessDeniedError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { createProject, deleteProject, setTopicMember } from "@/lib/projects/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("lib/access mit Datenbank", () => {
  it("nur Topic-Mitglied sieht Projekt und genau sein Topic", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { actor: other } = await makeUser();
    const project = await makeProject(owner.id, ["a", "b"]);
    const [a, b] = project.topics;

    await expect(requireProjectView(other, project.id)).rejects.toBeInstanceOf(NotFoundError);
    await setTopicMember(ownerActor, b.id, other.userId, "VIEWER");

    const view = await requireProjectView(other, project.id);
    expect(view.topics.map((t) => t.slug)).toEqual(["b"]);
    expect(view.role).toBe("NONE");
    expect(await getTopicRole(other, a.id)).toBe("NONE");
    expect(await getTopicRole(other, b.id)).toBe("VIEWER");
    expect((await listVisibleProjects(other)).map((v) => v.project.id)).toContain(project.id);

    // VIEWER darf lesen, nicht schreiben; Inhalte am Projekt sind unsichtbar.
    await expect(requireContentRole(other, { projectId: project.id, topicId: b.id }, "VIEWER")).resolves.toBe("VIEWER");
    await expect(requireContentRole(other, { projectId: project.id, topicId: b.id }, "EDITOR")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(requireContentRole(other, { projectId: project.id }, "VIEWER")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("Lesefilter liefert nur lesbare Inhalte", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { actor: other } = await makeUser();
    const project = await makeProject(owner.id, ["a", "b"]);
    const [a, b] = project.topics;
    await prisma.projectMember.create({ data: { projectId: project.id, userId: other.userId, role: "VIEWER" } });
    await setTopicMember(ownerActor, a.id, other.userId, "NONE");
    await prisma.note.createMany({
      data: [
        { projectId: project.id, title: "projekt" },
        { projectId: project.id, topicId: a.id, title: "a" },
        { projectId: project.id, topicId: b.id, title: "b" },
      ],
    });
    const where = await readableWhere(other, { projectId: project.id });
    const notes = await prisma.note.findMany({ where: { AND: [where, { projectId: project.id }] }, orderBy: { title: "asc" } });
    expect(notes.map((n) => n.title)).toEqual(["b", "projekt"]);
    const ownerNotes = await prisma.note.findMany({ where: { AND: [await readableWhere(ownerActor), { projectId: project.id }] } });
    expect(ownerNotes).toHaveLength(3);
  });

  it("API-Key: Scope, Min-Regel, Widerruf, lastUsedAt", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const project = await makeProject(owner.id, ["a"]);
    const created = await createApiKey(ownerActor, { name: "test", expiresAt: null, scopes: [{ topicId: project.topics[0].id, access: "READ" }] });

    const keyActor = (await actorFromApiKey(created.secret)) as Actor;
    expect(keyActor).toMatchObject({ kind: "apiKey", userId: owner.id });
    expect(await getTopicRole(keyActor, project.topics[0].id)).toBe("VIEWER");
    expect(await getProjectRole(keyActor, project.id)).toBe("NONE");
    const row = await prisma.apiKey.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.lastUsedAt).not.toBeNull();
    expect(row.hash).not.toBe(created.secret);

    expect(await actorFromApiKey(`${created.secret.slice(0, -2)}xx`)).toBeNull();
    await expect(createApiKey(keyActor, { name: "x", expiresAt: null, scopes: [{ projectId: project.id, access: "READ" }] })).rejects.toBeInstanceOf(
      AccessDeniedError,
    );

    await revokeApiKey(ownerActor, created.id);
    expect(await actorFromApiKey(created.secret)).toBeNull();
  });

  it("API-Key: abgelaufen und gesperrter Nutzer", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const created = await createApiKey(actor, { name: "t", expiresAt: new Date(Date.now() + 60_000), scopes: [{ projectId: project.id, access: "WRITE" }] });
    expect(await actorFromApiKey(created.secret, new Date(Date.now() + 120_000))).toBeNull();
    await prisma.user.update({ where: { id: user.id }, data: { status: "BLOCKED" } });
    expect(await actorFromApiKey(created.secret)).toBeNull();
  });

  it("API-Key nur für eigene Ziele", async () => {
    const { user: owner } = await makeUser();
    const { actor: stranger } = await makeUser();
    const project = await makeProject(owner.id);
    await expect(createApiKey(stranger, { name: "x", expiresAt: null, scopes: [{ projectId: project.id, access: "READ" }] })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("Projekt löschen kaskadiert und schreibt AuditLog", async () => {
    const { actor } = await makeUser();
    const p = await createProject(actor, { name: "Löschprobe" });
    await prisma.topic.create({ data: { projectId: p.id, slug: "t", name: "t" } });
    await deleteProject(actor, p.id);
    expect(await prisma.topic.count({ where: { projectId: p.id } })).toBe(0);
    const logs = await prisma.auditLog.findMany({ where: { projectId: p.id }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => l.action)).toEqual(["project.create", "project.delete"]);
  });
});
