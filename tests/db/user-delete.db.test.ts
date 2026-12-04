/**
 * Nutzer löschen (lib/users/service.ts deleteUser): nur ohne Spuren, nie
 * sich selbst, nur Admin über Web; Mitgliedschaften, Keys, Sitzungen und
 * Push-Abos gehen mit, das AuditLog behält den Vorgang.
 */
import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access/types";
import { audit } from "@/lib/audit";
import { AccessDeniedError, ConflictError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { deleteUser, getUserDeletionCheck, inviteUser, listUsers } from "@/lib/users/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

async function invited(admin: Actor) {
  return inviteUser(admin, { email: `del-${randomUUID()}@test.invalid` });
}

describe.skipIf(!hasTestDb)("Nutzer löschen", () => {
  it("eingeladener Nutzer ohne Spuren: gelöscht samt Mitgliedschaft, Key, Sitzung, Push-Abo; Eintrag im AuditLog", async () => {
    const { user: owner } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const target = await invited(admin);
    const project = await makeProject(owner.id, ["a"]);
    // Direkt angelegt (ohne Dienst), damit keine Audit-Spur des Nutzers entsteht.
    await prisma.projectMember.create({ data: { projectId: project.id, userId: target.id, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: project.topics[0].id, userId: target.id, role: "EDITOR" } });
    const key = await prisma.apiKey.create({ data: { userId: target.id, name: "k", prefix: `dbk_${randomUUID().slice(0, 12)}`, hash: randomUUID() } });
    await prisma.apiKeyScope.create({ data: { apiKeyId: key.id, projectId: project.id, access: "READ" } });
    await prisma.session.create({ data: { userId: target.id, sessionToken: randomUUID(), expires: new Date(Date.now() + 60_000) } });
    await prisma.pushSubscription.create({ data: { userId: target.id, endpoint: `https://push.example.test/${randomUUID()}`, p256dh: "x", auth: "y" } });

    expect(await getUserDeletionCheck(admin, target.id)).toEqual({ ok: true });
    expect((await listUsers(admin)).find((u) => u.id === target.id)?.deletion).toEqual({ ok: true });

    await deleteUser(admin, target.id);
    expect(await prisma.user.findUnique({ where: { id: target.id } })).toBeNull();
    expect(await prisma.projectMember.count({ where: { userId: target.id } })).toBe(0);
    expect(await prisma.topicMember.count({ where: { userId: target.id } })).toBe(0);
    expect(await prisma.apiKey.count({ where: { id: key.id } })).toBe(0);
    expect(await prisma.apiKeyScope.count({ where: { apiKeyId: key.id } })).toBe(0);
    expect(await prisma.session.count({ where: { userId: target.id } })).toBe(0);
    expect(await prisma.pushSubscription.count({ where: { userId: target.id } })).toBe(0);
    const log = await prisma.auditLog.findFirst({ where: { action: "user.delete", entityId: target.id } });
    expect(log).toMatchObject({ userId: admin.userId, entityType: "User", details: { email: target.email, role: "USER", status: "INVITED" } });
    // Die Einladung selbst bleibt als Historie stehen (entityId ohne Fremdschlüssel).
    expect(await prisma.auditLog.count({ where: { action: "user.invite", entityId: target.id } })).toBe(1);
  });

  it("mit Inhalten oder Spuren nicht löschbar — der Dienst prüft selbst", async () => {
    const { actor: admin } = await makeUser("ADMIN");
    const { user: owner } = await makeUser();
    const project = await makeProject(owner.id);

    // Notiz angelegt
    const author = await invited(admin);
    await prisma.note.create({ data: { projectId: project.id, title: "n", createdById: author.id } });
    // Eigentümer eines Projekts
    const owning = await invited(admin);
    await makeProject(owning.id);
    // Aufgabe zugewiesen (kein Fremdschlüssel, eigens gezählt)
    const assignee = await invited(admin);
    const note = await prisma.note.create({ data: { projectId: project.id, title: "t", createdById: owner.id } });
    await prisma.task.create({ data: { noteId: note.id, position: 0, line: 0, text: "x", normText: "x", assigneeIds: [assignee.id] } });
    // Handelnder im AuditLog (z. B. Anmeldung, MFA, Key angelegt)
    const actorOnly = await invited(admin);
    await audit({ actor: { kind: "session", userId: actorOnly.id, userRole: "USER" }, action: "test.spur", entityType: "User", entityId: actorOnly.id });
    // Transfer-Eintrag
    const dropper = await invited(admin);
    await prisma.drop.create({ data: { userId: dropper.id, kind: "TEXT", text: "hallo", expiresAt: new Date(Date.now() + 60_000) } });

    for (const [u, trace] of [
      [author, "Notizen angelegt oder geändert: 1"],
      [owning, "Projekte als Eigentümer: 1"],
      [assignee, "Aufgaben zugewiesen: 1"],
      [actorOnly, "Einträge im Protokoll"],
      [dropper, "Einträge im Transfer: 1"],
    ] as const) {
      const check = await getUserDeletionCheck(admin, u.id);
      expect(check.ok, u.email).toBe(false);
      if (!check.ok) expect(check.traces.join(" "), u.email).toContain(trace);
      await expect(deleteUser(admin, u.id)).rejects.toBeInstanceOf(ConflictError);
      expect(await prisma.user.count({ where: { id: u.id } })).toBe(1);
    }
  });

  it("nie sich selbst; nur Admin über die Web-Sitzung", async () => {
    const { user: adminUser, actor: admin } = await makeUser("ADMIN");
    const { actor: plain } = await makeUser();
    const target = await invited(admin);
    const keyActor: Actor = { kind: "apiKey", userId: adminUser.id, userRole: "ADMIN", apiKeyId: "k", scopes: [] };

    expect(await getUserDeletionCheck(admin, adminUser.id)).toMatchObject({ ok: false, reason: "self" });
    await expect(deleteUser(admin, adminUser.id)).rejects.toBeInstanceOf(ValidationError);
    await expect(deleteUser(plain, target.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(deleteUser(keyActor, target.id)).rejects.toBeInstanceOf(AccessDeniedError);
    expect(await prisma.user.count({ where: { id: target.id } })).toBe(1);
    expect(await prisma.user.count({ where: { id: adminUser.id } })).toBe(1);
  });
});
