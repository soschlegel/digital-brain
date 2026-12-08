/**
 * Benutzerverwaltung: Rechte je Nutzer (lib/users/assignments.ts) — nur
 * Admins über Web, Schreiben über die Mitglieder-Dienste, Vererbung der
 * Projekt-Rolle auf neue Topics (auch für API-Keys mit Projekt-Scope).
 */
import { describe, expect, it } from "vitest";

import { getTopicRole, listVisibleProjects, requireProjectView } from "@/lib/access";
import type { Actor } from "@/lib/access/types";
import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { createTopic } from "@/lib/projects/service";
import { getUserAssignments, resetUserTopicOverrides, setUserProjectRole, setUserTopicRole } from "@/lib/users/assignments";
import { getUser } from "@/lib/users/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

function find<T extends { project: { id: string } }>({ projects: list }: { projects: T[] }, projectId: string): T {
  const hit = list.find((p) => p.project.id === projectId);
  expect(hit).toBeDefined();
  return hit!;
}

describe.skipIf(!hasTestDb)("Benutzerverwaltung: Rechte je Nutzer", () => {
  it("nur Admins über die Web-Sitzung — Nutzer, Projekt-Manager und API-Keys nie", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { user: target } = await makeUser();
    const { user: adminUser, actor: admin } = await makeUser("ADMIN");
    const project = await makeProject(owner.id, ["a"]);
    const topicId = project.topics[0].id;

    // Projekteigentümer ist Manager im Projekt, aber kein Admin.
    await expect(getUserAssignments(ownerActor, target.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(getUser(ownerActor, target.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setUserProjectRole(ownerActor, target.id, project.id, "EDITOR")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setUserTopicRole(ownerActor, target.id, topicId, "VIEWER")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(resetUserTopicOverrides(ownerActor, target.id, project.id)).rejects.toBeInstanceOf(AccessDeniedError);

    // Auch der Key eines Admins darf nichts davon.
    const created = await createApiKey(admin, { name: "admin-key", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
    const keyActor = (await actorFromApiKey(created.secret)) as Actor;
    expect(keyActor.kind).toBe("apiKey");
    expect(keyActor.userId).toBe(adminUser.id);
    await expect(getUserAssignments(keyActor, target.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setUserProjectRole(keyActor, target.id, project.id, "EDITOR")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setUserTopicRole(keyActor, target.id, topicId, "VIEWER")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(resetUserTopicOverrides(keyActor, target.id, project.id)).rejects.toBeInstanceOf(AccessDeniedError);

    expect(await prisma.projectMember.count({ where: { userId: target.id } })).toBe(0);
    expect(await prisma.topicMember.count({ where: { userId: target.id } })).toBe(0);

    // Unbekannte Nutzer, Projekte, Topics, ungültige Rollen
    await expect(getUser(admin, "gibt-es-nicht")).rejects.toBeInstanceOf(NotFoundError);
    await expect(getUser(admin, "x".repeat(500))).rejects.toBeInstanceOf(NotFoundError);
    await expect(getUserAssignments(admin, "gibt-es-nicht")).rejects.toBeInstanceOf(NotFoundError);
    await expect(setUserProjectRole(admin, target.id, "gibt-es-nicht", "EDITOR")).rejects.toBeInstanceOf(NotFoundError);
    await expect(setUserTopicRole(admin, target.id, "gibt-es-nicht", "INHERIT")).rejects.toBeInstanceOf(NotFoundError);
    await expect(setUserProjectRole(admin, target.id, project.id, "INHERIT")).rejects.toThrow();
    await expect(setUserProjectRole(admin, target.id, project.id, "OWNER")).rejects.toThrow();
  });

  it("Projekt-Rolle gilt auch für danach angelegte Topics — für Nutzer und API-Key mit Projekt-Scope", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { user: target, actor: targetActor } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const project = await makeProject(owner.id, ["alt"]);

    await setUserProjectRole(admin, target.id, project.id, "EDITOR");
    const created = await createApiKey(targetActor, { name: "projekt", expiresAt: null, scopes: [{ projectId: project.id, access: "READ" }] });

    // Danach angelegt — vom Eigentümer, ohne dass jemand Rechte vergibt.
    const neu = await createTopic(ownerActor, project.id, { name: "Neu" });
    expect(await prisma.topicMember.count({ where: { topicId: neu.id } })).toBe(0);

    expect(await getTopicRole(targetActor, neu.id)).toBe("EDITOR");
    const view = await requireProjectView(targetActor, project.id);
    expect(view.topics.map((t) => t.slug).sort()).toEqual(["alt", "neu"]);

    // Der Key bekommt das Minimum aus Nutzerrecht und Scope — auch im neuen Topic.
    const keyActor = (await actorFromApiKey(created.secret)) as Actor;
    expect(await getTopicRole(keyActor, neu.id)).toBe("VIEWER");
    const keyView = (await listVisibleProjects(keyActor)).find((v) => v.project.id === project.id);
    expect(keyView?.topics.map((t) => t.slug).sort()).toEqual(["alt", "neu"]);

    // Die Übersicht der Benutzerverwaltung zeigt dasselbe: geerbt.
    const p = find(await getUserAssignments(admin, target.id), project.id);
    expect(p).toMatchObject({ projectRole: "EDITOR", effective: "EDITOR", source: "project", visible: true, isOwner: false });
    expect(p.topics.find((t) => t.topic.id === neu.id)).toMatchObject({ topicRole: null, effective: "EDITOR", source: "project" });

    // AuditLog wie bei den Mitglieder-Seiten
    const log = await prisma.auditLog.findFirst({ where: { action: "member.set", entityType: "ProjectMember", entityId: target.id, projectId: project.id } });
    expect(log?.details).toMatchObject({ role: "EDITOR" });
  });

  it("Topic-Abweichungen setzen, Projekt-Rolle entfernen (Topic-Rollen bleiben), Abweichungen entfernen", async () => {
    const { user: owner } = await makeUser();
    const { user: target, actor: targetActor } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const project = await makeProject(owner.id, ["a", "b", "c"]);
    const [a, b, c] = project.topics;

    await setUserProjectRole(admin, target.id, project.id, "VIEWER");
    await setUserTopicRole(admin, target.id, a.id, "NONE");
    await setUserTopicRole(admin, target.id, b.id, "MANAGER");

    let p = find(await getUserAssignments(admin, target.id), project.id);
    expect(p.topics.map((t) => [t.topic.slug, t.topicRole, t.effective, t.source])).toEqual([
      ["a", "NONE", "NONE", "topic"],
      ["b", "MANAGER", "MANAGER", "topic"],
      ["c", null, "VIEWER", "project"],
    ]);
    expect((await requireProjectView(targetActor, project.id)).topics.map((t) => t.slug)).toEqual(["b", "c"]);

    // „Wie Projekt“ entfernt genau eine Abweichung; ohne Eintrag passiert nichts (kein Audit).
    await setUserTopicRole(admin, target.id, b.id, "INHERIT");
    expect(await getTopicRole(targetActor, b.id)).toBe("VIEWER");
    const before = await prisma.auditLog.count({ where: { entityId: target.id } });
    await setUserTopicRole(admin, target.id, b.id, "INHERIT");
    expect(await prisma.auditLog.count({ where: { entityId: target.id } })).toBe(before);
    await setUserTopicRole(admin, target.id, b.id, "EDITOR");

    // Projekt-Rolle entfernen: Topic-Rollen bleiben, Projekt nur noch über Topic b sichtbar.
    await setUserProjectRole(admin, target.id, project.id, "NONE");
    p = find(await getUserAssignments(admin, target.id), project.id);
    expect(p).toMatchObject({ projectRole: null, effective: "NONE", source: "none", visible: true });
    expect(p.topics.map((t) => [t.topic.slug, t.effective])).toEqual([
      ["a", "NONE"],
      ["b", "EDITOR"],
      ["c", "NONE"],
    ]);
    const view = await requireProjectView(targetActor, project.id);
    expect(view.role).toBe("NONE");
    expect(view.topics.map((t) => t.slug)).toEqual(["b"]);
    // Noch einmal „kein Zugriff“: nichts zu tun, kein weiterer Eintrag.
    const before2 = await prisma.auditLog.count({ where: { entityId: target.id } });
    await setUserProjectRole(admin, target.id, project.id, "NONE");
    expect(await prisma.auditLog.count({ where: { entityId: target.id } })).toBe(before2);

    // Projekt-Rolle zurück, dann alle Abweichungen auf einmal weg → überall wieder die Projekt-Rolle.
    await setUserProjectRole(admin, target.id, project.id, "EDITOR");
    expect(await resetUserTopicOverrides(admin, target.id, project.id)).toBe(2);
    expect(await prisma.topicMember.count({ where: { userId: target.id } })).toBe(0);
    for (const t of [a, b, c]) expect(await getTopicRole(targetActor, t.id)).toBe("EDITOR");
    expect(await prisma.auditLog.count({ where: { action: "member.remove", entityType: "TopicMember", entityId: target.id } })).toBe(3);
    expect(await resetUserTopicOverrides(admin, target.id, project.id)).toBe(0);

    // Topic-Rollen anderer Projekte bleiben unberührt.
    const other = await makeProject(owner.id, ["x"]);
    await setUserTopicRole(admin, target.id, other.topics[0].id, "VIEWER");
    await resetUserTopicOverrides(admin, target.id, project.id);
    expect(await prisma.topicMember.count({ where: { userId: target.id, topicId: other.topics[0].id } })).toBe(1);
  });

  it("Abweichungen entfernen ist alles oder nichts (eine Transaktion)", async () => {
    const { user: owner } = await makeUser();
    const { user: target } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const project = await makeProject(owner.id, ["a", "b", "c"]);
    const [a, b, c] = project.topics;
    for (const t of [a, b, c]) await setUserTopicRole(admin, target.id, t.id, "VIEWER");
    const audits = () => prisma.auditLog.count({ where: { action: "member.remove", entityType: "TopicMember", entityId: target.id } });

    // Das Löschen am letzten Topic scheitert (Trigger nur für diesen Test),
    // nachdem a und b schon gelöscht wären (Reihenfolge nach Name).
    const fn = `test_block_${c.id.replace(/[^a-z0-9]/gi, "")}`;
    await prisma.$executeRawUnsafe(
      `CREATE FUNCTION "${fn}"() RETURNS trigger AS $$ BEGIN IF OLD."topicId" = '${c.id}' THEN RAISE EXCEPTION 'blockiert'; END IF; RETURN OLD; END $$ LANGUAGE plpgsql`,
    );
    await prisma.$executeRawUnsafe(`CREATE TRIGGER "${fn}" BEFORE DELETE ON "TopicMember" FOR EACH ROW EXECUTE FUNCTION "${fn}"()`);
    try {
      await expect(resetUserTopicOverrides(admin, target.id, project.id)).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER "${fn}" ON "TopicMember"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION "${fn}"()`);
    }
    // Nichts entfernt, kein Audit-Eintrag — auch nicht für das erste Topic.
    expect(await prisma.topicMember.count({ where: { userId: target.id } })).toBe(3);
    expect(await audits()).toBe(0);

    expect(await resetUserTopicOverrides(admin, target.id, project.id)).toBe(3);
    expect(await prisma.topicMember.count({ where: { userId: target.id } })).toBe(0);
    expect(await audits()).toBe(3);
  });

  it("Eigentümer und Admins sind überall Verwalter; Eigentümer lässt sich nicht eintragen; Gesperrte nicht neu vergeben", async () => {
    const { user: owner } = await makeUser();
    const { user: otherAdmin } = await makeUser("ADMIN");
    const { user: blocked } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const project = await makeProject(owner.id, ["a"]);

    const asOwner = find(await getUserAssignments(admin, owner.id), project.id);
    expect(asOwner).toMatchObject({ isOwner: true, effective: "MANAGER", source: "owner", visible: true });
    expect(asOwner.topics[0]).toMatchObject({ effective: "MANAGER", source: "owner" });
    await expect(setUserProjectRole(admin, owner.id, project.id, "VIEWER")).rejects.toBeInstanceOf(ValidationError);
    await expect(setUserTopicRole(admin, owner.id, project.topics[0].id, "NONE")).rejects.toBeInstanceOf(ValidationError);

    const asAdmin = find(await getUserAssignments(admin, otherAdmin.id), project.id);
    expect(asAdmin).toMatchObject({ isOwner: false, projectRole: null, effective: "MANAGER", source: "admin" });
    expect(asAdmin.topics[0]).toMatchObject({ effective: "MANAGER", source: "admin" });

    await setUserProjectRole(admin, blocked.id, project.id, "VIEWER");
    await prisma.user.update({ where: { id: blocked.id }, data: { status: "BLOCKED" } });
    await expect(setUserProjectRole(admin, blocked.id, project.id, "EDITOR")).rejects.toBeInstanceOf(ValidationError);
    // Entfernen geht auch bei Gesperrten.
    await setUserProjectRole(admin, blocked.id, project.id, "NONE");
    expect(await prisma.projectMember.count({ where: { userId: blocked.id } })).toBe(0);
  });
});
