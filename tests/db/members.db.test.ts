import { describe, expect, it } from "vitest";

import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { addProjectMemberByEmail, addTopicMemberByEmail, listMemberCandidates, MEMBER_EMAIL_NOT_FOUND } from "@/lib/projects/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("Mitglied hinzufügen über die E-Mail-Adresse", () => {
  it("exakte Adresse, einheitliche Meldung, erst Recht dann Suche, Liste nur für Admins", async () => {
    const { user: owner, actor: manager } = await makeUser();
    const { user: invited } = await makeUser();
    const { user: blocked } = await makeUser();
    const { actor: viewer } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    await prisma.user.update({ where: { id: invited.id }, data: { status: "INVITED" } });
    await prisma.user.update({ where: { id: blocked.id }, data: { status: "BLOCKED" } });
    const project = await makeProject(owner.id, ["t"]);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });

    // Groß-/Kleinschreibung und Leerraum egal, sonst exakt
    await addProjectMemberByEmail(manager, project.id, `  ${invited.email.toUpperCase()} `, "EDITOR");
    expect(await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: project.id, userId: invited.id } } })).toMatchObject({ role: "EDITOR" });
    await expect(addProjectMemberByEmail(manager, project.id, invited.email.slice(0, -2), "VIEWER")).rejects.toThrow(MEMBER_EMAIL_NOT_FOUND);

    // Unbekannt und gesperrt: dieselbe Meldung
    const unknown = addProjectMemberByEmail(manager, project.id, "niemand@test.invalid", "VIEWER");
    await expect(unknown).rejects.toBeInstanceOf(NotFoundError);
    await expect(addProjectMemberByEmail(manager, project.id, "niemand@test.invalid", "VIEWER")).rejects.toThrow(MEMBER_EMAIL_NOT_FOUND);
    await expect(addProjectMemberByEmail(manager, project.id, blocked.email, "VIEWER")).rejects.toThrow(MEMBER_EMAIL_NOT_FOUND);
    await expect(addProjectMemberByEmail(manager, project.id, "kein-adresse", "VIEWER")).rejects.toBeInstanceOf(ValidationError);
    await expect(addProjectMemberByEmail(manager, project.id, invited.email, "NONE")).rejects.toThrow();

    // Ohne Verwaltungsrecht: abgelehnt, bevor nach der Adresse gesucht wird
    await expect(addProjectMemberByEmail(viewer, project.id, invited.email, "VIEWER")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(addProjectMemberByEmail(viewer, project.id, "niemand@test.invalid", "VIEWER")).rejects.toBeInstanceOf(AccessDeniedError);

    // Topic-Variante (Rolle NONE erlaubt)
    await addTopicMemberByEmail(manager, project.topics[0].id, invited.email, "NONE");
    expect(await prisma.topicMember.findUnique({ where: { topicId_userId: { topicId: project.topics[0].id, userId: invited.id } } })).toMatchObject({ role: "NONE" });
    await expect(addTopicMemberByEmail(viewer, project.topics[0].id, invited.email, "VIEWER")).rejects.toBeInstanceOf(AccessDeniedError);

    // Auswahlliste aller Nutzer nur für Admins
    await expect(listMemberCandidates(manager)).rejects.toBeInstanceOf(AccessDeniedError);
    const list = await listMemberCandidates(admin);
    expect(list.some((u) => u.id === invited.id)).toBe(true);
    expect(list.some((u) => u.id === blocked.id)).toBe(false);
  });
});
