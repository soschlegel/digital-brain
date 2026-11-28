import { describe, expect, it } from "vitest";

import { createNote, updateNote } from "@/lib/content/notes";
import { AccessDeniedError, NotFoundError } from "@/lib/errors";
import { createQuickNote, listNoteTargets, listRecentChanges, targetValue } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("Übersicht: zuletzt geändert und Schnellnotiz", () => {
  it("zeigt nur Lesbares (Projekt, Topic-Rolle NONE, nur Topic-Recht, fremd)", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: member } = await makeUser();
    const { actor: topicOnly } = await makeUser();
    const { actor: stranger } = await makeUser();
    const project = await makeProject(owner.id, ["offen", "zu"]);
    const [offen, zu] = project.topics;
    await prisma.projectMember.create({ data: { projectId: project.id, userId: member.userId, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: zu.id, userId: member.userId, role: "NONE" } });
    await prisma.topicMember.create({ data: { topicId: offen.id, userId: topicOnly.userId, role: "VIEWER" } });

    const atProject = await createNote(actor, { projectId: project.id, title: "Am Projekt" });
    const inOffen = await createNote(actor, { projectId: project.id, topicId: offen.id, title: "Im offenen Topic" });
    const inZu = await createNote(actor, { projectId: project.id, topicId: zu.id, title: "Im gesperrten Topic" });
    await updateNote(actor, inOffen.id, { content: "geändert" });
    const now = new Date(Date.now() + 1000);
    await prisma.repo.create({
      data: { projectId: project.id, topicId: zu.id, slug: `r-${Date.now()}`, name: "Geheimrepo", kind: "HOSTED", lastPushedAt: now },
    });

    const ids = async (a: typeof actor) => (await listRecentChanges(a, { limit: 50 })).filter((i) => i.projectId === project.id).map((i) => i.title);

    const ownerSees = await ids(actor);
    expect(ownerSees).toEqual(expect.arrayContaining(["Am Projekt", "Im offenen Topic", "Im gesperrten Topic", "Geheimrepo"]));
    // Neueste zuerst: der Push ist jünger als die Notizen.
    expect(ownerSees[0]).toBe("Geheimrepo");

    const memberSees = await ids(member);
    expect(memberSees).toEqual(expect.arrayContaining(["Am Projekt", "Im offenen Topic"]));
    expect(memberSees).not.toContain("Im gesperrten Topic");
    expect(memberSees).not.toContain("Geheimrepo");

    expect(await ids(topicOnly)).toEqual(["Im offenen Topic"]);
    expect(await ids(stranger)).toEqual([]);

    const item = (await listRecentChanges(actor, { limit: 50 })).find((i) => i.id === inOffen.id)!;
    expect(item).toMatchObject({ kind: "NOTE", action: "geändert", topicName: "offen" });
    expect(item.href).toBe(`/projekte/${project.slug}/topics/offen/notizen/${inOffen.id}`);
    expect(atProject.id).not.toBe(inZu.id);
  });

  it("Schnellnotiz: nur Ziele mit Schreibrecht, Titel aus erster Zeile, fremdes Ziel abgelehnt", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: viewer } = await makeUser();
    const project = await makeProject(owner.id, ["t"]);
    const [topic] = project.topics;
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: topic.id, userId: viewer.userId, role: "EDITOR" } });

    const ownerTargets = (await listNoteTargets(actor)).filter((t) => t.projectId === project.id);
    expect(ownerTargets.map((t) => t.value)).toEqual([targetValue(project.id, null), targetValue(project.id, topic.id)]);
    const viewerTargets = (await listNoteTargets(viewer)).filter((t) => t.projectId === project.id);
    expect(viewerTargets.map((t) => t.topicId)).toEqual([topic.id]);

    const note = await createQuickNote(viewer, { target: targetValue(project.id, topic.id), content: "# Einkaufsliste\nMilch" });
    expect(note).toMatchObject({ title: "Einkaufsliste", topicId: topic.id });
    const titled = await createQuickNote(actor, { target: project.id, title: "Eigener Titel", content: "x" });
    expect(titled.title).toBe("Eigener Titel");

    await expect(createQuickNote(viewer, { target: project.id, content: "nicht erlaubt" })).rejects.toBeInstanceOf(AccessDeniedError);
    const { actor: stranger } = await makeUser();
    await expect(createQuickNote(stranger, { target: project.id, content: "fremd" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(createQuickNote(actor, { target: project.id, content: "   " })).rejects.toThrow();
    await expect(createQuickNote(actor, { target: "../x", content: "a" })).rejects.toThrow("Ungültiges Ziel");
  });
});
