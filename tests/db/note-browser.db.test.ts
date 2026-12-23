import { describe, expect, it } from "vitest";

import { listVisibleProjects } from "@/lib/access";
import { listNotesAt, listReadableNotes, loadNoteTree } from "@/lib/content/note-browser";
import { createNote } from "@/lib/content/notes";
import { placeCounts } from "@/lib/content/place-counts";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

type Actor = Awaited<ReturnType<typeof makeUser>>["actor"];

async function treeOf(actor: Actor, projectId: string) {
  return (await loadNoteTree(actor)).find((p) => p.id === projectId);
}

describe.skipIf(!hasTestDb)("Notizen-Ansicht: Baum mit Zählern, Liste, Rechte", () => {
  it("zählt nur Lesbares: gesperrte Topics, nur einzelne Topics, private Projekte", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: viewer } = await makeUser();
    const { actor: topicOnly } = await makeUser();
    const { actor: stranger } = await makeUser();
    const project = await makeProject(owner.id, ["offen", "zu"]);
    const [offen, zu] = project.topics;
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: zu.id, userId: viewer.userId, role: "NONE" } });
    await prisma.topicMember.create({ data: { topicId: offen.id, userId: topicOnly.userId, role: "EDITOR" } });

    await createNote(actor, { projectId: project.id, title: "Am Projekt 1" });
    await createNote(actor, { projectId: project.id, title: "Am Projekt 2" });
    await createNote(actor, { projectId: project.id, topicId: offen.id, title: "Offen", content: "# Kopf\n\n**Fett** und [Link](https://example.org)\n\n- [ ] Aufgabe eins\n- [x] erledigt" });
    for (const t of ["Zu 1", "Zu 2", "Zu 3"]) await createNote(actor, { projectId: project.id, topicId: zu.id, title: t });

    const own = await treeOf(actor, project.id);
    expect(own?.direct).toEqual({ count: 2, canEdit: true, archivedCount: 0 });
    expect(own?.topics.map((t) => [t.slug, t.count])).toEqual([
      ["offen", 1],
      ["zu", 3],
    ]);
    expect(own?.total).toBe(6);
    expect(own?.canManage).toBe(true);

    // Lesend mit gesperrtem Topic: das Topic fehlt, und seine Notizen zählen nirgends mit.
    const v = await treeOf(viewer, project.id);
    expect(v?.direct).toEqual({ count: 2, canEdit: false, archivedCount: 0 });
    expect(v?.topics.map((t) => [t.slug, t.count])).toEqual([["offen", 1]]);
    expect(v?.total).toBe(3);
    expect(v?.canManage).toBe(false);

    // Nur ein Topic: kein „Direkt am Projekt“, Zahl nur des eigenen Topics, dort Schreibrecht.
    const t = await treeOf(topicOnly, project.id);
    expect(t?.direct).toBeNull();
    expect(t?.topics.map((x) => [x.slug, x.count, x.canEdit])).toEqual([["offen", 1, true]]);
    expect(t?.total).toBe(1);

    // Fremde sehen das Projekt nicht.
    expect(await treeOf(stranger, project.id)).toBeUndefined();

    // Privat: ein Admin ohne Mitgliedschaft sieht weder Projekt noch Zahl.
    const { actor: admin } = await makeUser("ADMIN");
    expect((await treeOf(admin, project.id))?.total).toBe(6);
    await prisma.project.update({ where: { id: project.id }, data: { isPrivate: true } });
    expect(await treeOf(admin, project.id)).toBeUndefined();
  });

  it("Liste eines Orts: Auszug ohne Markdown, offene Aufgaben, Sortierung, Seiten, Rechte", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: viewer } = await makeUser();
    const project = await makeProject(owner.id, ["zu"]);
    const [zu] = project.topics;
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: zu.id, userId: viewer.userId, role: "NONE" } });

    const b = await createNote(actor, { projectId: project.id, title: "Banane", content: "# Kopf\n\n**Fett** und [Link](https://example.org)\n\n- [ ] Aufgabe eins\n- [ ] Aufgabe zwei\n- [x] erledigt" });
    await new Promise((r) => setTimeout(r, 5));
    await createNote(actor, { projectId: project.id, title: "Apfel", content: "x".repeat(2000) });
    await new Promise((r) => setTimeout(r, 5));
    await createNote(actor, { projectId: project.id, title: "Citrus" });
    await createNote(actor, { projectId: project.id, topicId: zu.id, title: "Geheim" });

    const byDate = await listNotesAt(viewer, { projectId: project.id, topicId: null }, { sort: "geaendert", limit: 50 });
    expect(byDate.items.map((n) => n.title)).toEqual(["Citrus", "Apfel", "Banane"]);
    expect(byDate.more).toBe(false);
    const banane = byDate.items.find((n) => n.id === b.id)!;
    expect(banane.excerpt).toBe("Fett und Link Aufgabe eins Aufgabe zwei erledigt");
    expect(banane.openTasks).toBe(2);
    // Langer Text: gekürzt, nie der ganze Inhalt.
    expect(byDate.items[1].excerpt.length).toBeLessThan(200);
    expect(byDate.items[1].excerpt.endsWith("…")).toBe(true);

    const byTitle = await listNotesAt(viewer, { projectId: project.id, topicId: null }, { sort: "titel", limit: 2 });
    expect(byTitle.items.map((n) => n.title)).toEqual(["Apfel", "Banane"]);
    expect(byTitle.more).toBe(true);

    // Gesperrtes Topic: nicht gefunden (wie jede unsichtbare Adresse).
    await expect(listNotesAt(viewer, { projectId: project.id, topicId: zu.id }, { sort: "geaendert", limit: 50 })).rejects.toBeInstanceOf(NotFoundError);

    // Liste aller Orte: nur Lesbares.
    const all = await listReadableNotes(await listVisibleProjects(viewer), { sort: "titel", limit: 50 });
    const titles = all.items.filter((n) => n.projectId === project.id).map((n) => n.title);
    expect(titles).toEqual(["Apfel", "Banane", "Citrus"]);
  });

  it("Zähler der Abschnittsleiste: Notizen am Ort, offene Aufgaben nur aus Lesbarem", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: viewer } = await makeUser();
    const { actor: topicOnly } = await makeUser();
    const project = await makeProject(owner.id, ["offen", "zu"]);
    const [offen, zu] = project.topics;
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: zu.id, userId: viewer.userId, role: "NONE" } });
    await prisma.topicMember.create({ data: { topicId: offen.id, userId: topicOnly.userId, role: "VIEWER" } });
    await createNote(actor, { projectId: project.id, title: "Am Projekt", content: "- [ ] a" });
    await createNote(actor, { projectId: project.id, topicId: offen.id, title: "Offen", content: "- [ ] b\n- [ ] c" });
    await createNote(actor, { projectId: project.id, topicId: zu.id, title: "Zu", content: "- [ ] geheim" });

    const viewOf = async (a: Actor) => (await listVisibleProjects(a)).find((p) => p.project.id === project.id)!;
    expect(await placeCounts(await viewOf(actor), null)).toEqual({ notes: 1, openTasks: 4 });
    expect(await placeCounts(await viewOf(viewer), null)).toEqual({ notes: 1, openTasks: 3 });
    expect(await placeCounts(await viewOf(viewer), offen.id)).toEqual({ notes: 1, openTasks: 2 });
    // Nur einzelne Topics: am Projekt selbst keine Inhaltsreiter.
    expect(await placeCounts(await viewOf(topicOnly), null)).toBeNull();
    expect(await placeCounts(await viewOf(topicOnly), offen.id)).toEqual({ notes: 1, openTasks: 2 });
  });
});
