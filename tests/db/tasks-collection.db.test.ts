/**
 * Sammelseite „Aufgaben“ gegen die Testdatenbank: nur Lesbares (fremde
 * Projekte, Topic-Rolle NONE), Filter (Ort, Status, meine, Fälligkeit),
 * ausgeblendete und archivierte Projekte, Sperren (Leserecht, Archiv),
 * Seiten und Gruppierung nach Projekt.
 */
import { describe, expect, it } from "vitest";

import { createNote } from "@/lib/content/notes";
import { formatIsoDate, addDays, zonedDate } from "@/lib/dates/zone";
import { AccessDeniedError, ArchivedProjectError } from "@/lib/errors";
import { LIST_PAGE_SIZE } from "@/lib/pages";
import { prisma } from "@/lib/prisma";
import { setTopicMember } from "@/lib/projects/service";
import { DEFAULT_TASK_FILTER, type TaskCollectionFilter } from "@/lib/tasks/collection-filter";
import { listTaskCollection } from "@/lib/tasks/collection";
import { setTaskDone } from "@/lib/tasks/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const f = (change: Partial<TaskCollectionFilter> = {}): TaskCollectionFilter => ({ ...DEFAULT_TASK_FILTER, ...change });

/** Fälligkeit direkt im Index setzen (relativ zu heute in Europe/Berlin). */
async function setDue(noteId: string, text: string, offsetDays: number | null) {
  const dueDate = offsetDays === null ? null : new Date(`${formatIsoDate(addDays(zonedDate(new Date()), offsetDays))}T00:00:00.000Z`);
  await prisma.task.updateMany({ where: { noteId, text }, data: { dueDate } });
}

describe.skipIf(!hasTestDb)("Sammelseite Aufgaben mit Datenbank", () => {
  it("zeigt nur Lesbares: eigene Orte ja, fremde Projekte und gesperrte Topics nein", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { user: me, actor } = await makeUser();
    const shared = await makeProject(owner.id, ["offen", "zu"]);
    const [offen, zu] = shared.topics;
    await prisma.projectMember.create({ data: { projectId: shared.id, userId: me.id, role: "EDITOR" } });
    await setTopicMember(ownerActor, zu.id, me.id, "NONE");
    const mine = await makeProject(me.id);
    const foreign = await makeProject(owner.id);
    await createNote(ownerActor, { projectId: shared.id, topicId: offen.id, title: "A", content: "- [ ] im offenen Topic" });
    await createNote(ownerActor, { projectId: shared.id, topicId: zu.id, title: "B", content: "- [ ] im gesperrten Topic" });
    await createNote(ownerActor, { projectId: foreign.id, title: "C", content: "- [ ] fremd" });
    await createNote(actor, { projectId: mine.id, title: "D", content: "- [ ] eigenes Projekt" });

    const res = await listTaskCollection(actor, f());
    expect(res.items.map((t) => t.text).sort()).toEqual(["eigenes Projekt", "im offenen Topic"]);
    expect(res.total).toBe(2);
    expect(res.items.every((t) => t.canEdit && t.lock === null)).toBe(true);
    // Auswahl: nur sichtbare Projekte und Topics.
    expect(res.projects.map((p) => p.id).sort()).toEqual([shared.id, mine.id].sort());
    expect(res.projects.find((p) => p.id === shared.id)!.topics.map((t) => t.slug)).toEqual(["offen"]);

    // Fremdes Projekt per Adresse gewählt: nichts, Hinweis statt Fehler.
    const guess = await listTaskCollection(actor, f({ project: foreign.slug }));
    expect(guess).toMatchObject({ total: 0, items: [], unknownPlace: true });
    // Gesperrtes Topic per Adresse: ebenso.
    expect(await listTaskCollection(actor, f({ project: shared.slug, topic: "zu" }))).toMatchObject({ total: 0, unknownPlace: true });
  });

  it("Filter: Projekt, Topic, Status, meine, Fälligkeit", async () => {
    const { user, actor } = await makeUser();
    await prisma.user.update({ where: { id: user.id }, data: { name: "Kim" } });
    const p = await makeProject(user.id, ["keller"]);
    const other = await makeProject(user.id);
    const n1 = await createNote(actor, {
      projectId: p.id,
      title: "Liste",
      content: "- [ ] alt\n- [ ] heute\n- [ ] bald @Kim\n- [ ] später\n- [ ] ohne\n- [x] fertig\n",
    });
    await createNote(actor, { projectId: p.id, topicId: p.topics[0].id, title: "Keller", content: "- [ ] aufräumen" });
    await createNote(actor, { projectId: other.id, title: "Anderes", content: "- [ ] woanders" });
    await setDue(n1.id, "alt", -3);
    await setDue(n1.id, "heute", 0);
    await setDue(n1.id, "bald @Kim", 3);
    await setDue(n1.id, "später", 30);

    const texts = async (change: Partial<TaskCollectionFilter>) => (await listTaskCollection(actor, f(change))).items.map((t) => t.text);

    // Standard: offen, überfällige zuerst, ohne Datum zuletzt.
    expect(await texts({ project: p.slug })).toEqual(["alt", "heute", "bald @Kim", "später", "ohne", "aufräumen"]);
    expect(await texts({ project: p.slug, topic: "keller" })).toEqual(["aufräumen"]);
    expect(await texts({ project: p.slug, status: "done" })).toEqual(["fertig"]);
    expect((await texts({ project: p.slug, status: "all" })).at(-1)).toBe("fertig");
    expect(await texts({ mine: true })).toEqual(["bald @Kim"]);
    expect(await texts({ due: "overdue" })).toEqual(["alt"]);
    expect(await texts({ due: "today" })).toEqual(["heute"]);
    expect(await texts({ due: "week" })).toEqual(["heute", "bald @Kim"]);
    expect((await texts({ due: "none" })).sort()).toEqual(["aufräumen", "ohne", "woanders"]);
    const all = await listTaskCollection(actor, f());
    expect(all).toMatchObject({ total: 7, overdue: 1 });
  });

  it("ausgeblendete und archivierte Projekte: standardmäßig weg, auf Wunsch oder gewählt da; Archiv nicht abhakbar", async () => {
    const { user, actor } = await makeUser();
    const active = await makeProject(user.id);
    const hidden = await makeProject(user.id);
    const archived = await makeProject(user.id);
    await createNote(actor, { projectId: active.id, title: "A", content: "- [ ] aktiv" });
    await createNote(actor, { projectId: hidden.id, title: "H", content: "- [ ] ausgeblendet" });
    await createNote(actor, { projectId: archived.id, title: "R", content: "- [ ] archiviert" });
    await prisma.projectHide.create({ data: { userId: user.id, projectId: hidden.id } });
    await prisma.project.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });

    const def = await listTaskCollection(actor, f());
    expect(def.items.map((t) => t.text)).toEqual(["aktiv"]);
    expect(def.quietSkipped).toBe(2);
    const quiet = await listTaskCollection(actor, f({ quiet: true }));
    expect(quiet.items.map((t) => t.text).sort()).toEqual(["aktiv", "archiviert", "ausgeblendet"]);
    expect(quiet.projects.find((p) => p.id === hidden.id)).toMatchObject({ hidden: true, archived: false });

    // Gewähltes Projekt erscheint immer.
    expect((await listTaskCollection(actor, f({ project: hidden.slug }))).items.map((t) => t.text)).toEqual(["ausgeblendet"]);
    const arch = await listTaskCollection(actor, f({ project: archived.slug }));
    expect(arch.items).toHaveLength(1);
    expect(arch.items[0]).toMatchObject({ text: "archiviert", canEdit: false, lock: "archived" });
    await expect(setTaskDone(actor, arch.items[0].id, true)).rejects.toBeInstanceOf(ArchivedProjectError);
  });

  it("nur Leserecht: sichtbar, gesperrt, Abhaken abgelehnt", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { user: viewer, actor } = await makeUser();
    const p = await makeProject(owner.id);
    await prisma.projectMember.create({ data: { projectId: p.id, userId: viewer.id, role: "VIEWER" } });
    await createNote(ownerActor, { projectId: p.id, title: "N", content: "- [ ] nur lesen" });
    const [t] = (await listTaskCollection(actor, f())).items;
    expect(t).toMatchObject({ text: "nur lesen", canEdit: false, lock: "readonly" });
    await expect(setTaskDone(actor, t.id, true)).rejects.toBeInstanceOf(AccessDeniedError);
    expect((await listTaskCollection(ownerActor, f())).items[0]).toMatchObject({ canEdit: true, lock: null });
  });

  it("seitenweise; zu hohe Seite zeigt die letzte; nach Projekt sortiert", async () => {
    const { user, actor } = await makeUser();
    const b = await prisma.project.create({ data: { slug: `b-${user.id.slice(-6)}`, name: "Bbb", ownerId: user.id } });
    const a = await prisma.project.create({ data: { slug: `a-${user.id.slice(-6)}`, name: "Aaa", ownerId: user.id } });
    const lines = Array.from({ length: LIST_PAGE_SIZE + 5 }, (_, i) => `- [ ] Aufgabe ${i + 1}`).join("\n");
    await createNote(actor, { projectId: b.id, title: "Viele", content: lines });
    await createNote(actor, { projectId: a.id, title: "Eine", content: "- [ ] zuerst nach Projekt" });

    const p1 = await listTaskCollection(actor, f());
    expect(p1).toMatchObject({ total: LIST_PAGE_SIZE + 6, page: 1, pages: 2 });
    expect(p1.items).toHaveLength(LIST_PAGE_SIZE);
    const p2 = await listTaskCollection(actor, f({ page: 2 }));
    expect(p2.items).toHaveLength(6);
    expect(new Set([...p1.items, ...p2.items].map((t) => t.id)).size).toBe(LIST_PAGE_SIZE + 6);
    expect((await listTaskCollection(actor, f({ page: 9 }))).page).toBe(2);

    const byProject = await listTaskCollection(actor, f({ group: "project" }));
    expect(byProject.items[0]).toMatchObject({ projectName: "Aaa", text: "zuerst nach Projekt" });
    expect(byProject.items.slice(1).every((t) => t.projectName === "Bbb")).toBe(true);
  });
});
