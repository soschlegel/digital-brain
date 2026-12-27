/**
 * Hinweis „n … in Topics“ auf den Reitern der Projekt-Ebene
 * (lib/content/topic-counts.ts): nur lesbare, nicht archivierte Topics und
 * Einträge, nie etwas vom Projekt selbst oder aus fremden Projekten.
 */
import { describe, expect, it } from "vitest";

import { createBookmark } from "@/lib/bookmarks/service";
import { requireProjectView } from "@/lib/access";
import { createNote } from "@/lib/content/notes";
import { countInTopics, type TopicContentKind } from "@/lib/content/topic-counts";
import { createDiagram } from "@/lib/diagrams/service";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const short = (c: Awaited<ReturnType<typeof countInTopics>>) => [c.total, ...c.topics.map((t) => `${t.slug}:${t.count}`)];

describe.skipIf(!hasTestDb)("Inhalte in Topics (Reiter der Projekt-Ebene)", () => {
  async function setup() {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["leer", "offen", "zu"]);
    const [, offen, zu] = project.topics;
    await createNote(actor, { projectId: project.id, title: "Am Projekt" });
    await createNote(actor, { projectId: project.id, topicId: offen.id, title: "Offen" });
    for (const t of ["Zu 1", "Zu 2"]) await createNote(actor, { projectId: project.id, topicId: zu.id, title: t });
    // Fremdes Projekt derselben Person: zählt nie mit.
    const other = await makeProject(owner.id, ["anders"]);
    await createNote(actor, { projectId: other.id, topicId: other.topics[0].id, title: "Anderswo" });
    return { actor, project, offen, zu };
  }

  it("zählt je Topic, meiste zuerst; Projekt-Inhalte und leere Topics fehlen", async () => {
    const { actor, project } = await setup();
    expect(short(await countInTopics(await requireProjectView(actor, project.id), "note"))).toEqual([3, "zu:2", "offen:1"]);
  });

  it("gesperrtes Topic: weder Name noch Summe", async () => {
    const { project, zu } = await setup();
    const { actor: viewer } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: zu.id, userId: viewer.userId, role: "NONE" } });
    expect(short(await countInTopics(await requireProjectView(viewer, project.id), "note"))).toEqual([1, "offen:1"]);
  });

  it("nur ein Topic freigegeben: nur dieses", async () => {
    const { project, zu } = await setup();
    const { actor: topicOnly } = await makeUser();
    await prisma.topicMember.create({ data: { topicId: zu.id, userId: topicOnly.userId, role: "VIEWER" } });
    expect(short(await countInTopics(await requireProjectView(topicOnly, project.id), "note"))).toEqual([2, "zu:2"]);
  });

  it("archivierte Topics und einzeln archivierte Einträge zählen nicht", async () => {
    const { actor, project, offen, zu } = await setup();
    await prisma.topic.update({ where: { id: offen.id }, data: { archivedAt: new Date() } });
    const one = await prisma.note.findFirstOrThrow({ where: { topicId: zu.id } });
    await prisma.note.update({ where: { id: one.id }, data: { archivedAt: new Date() } });
    expect(short(await countInTopics(await requireProjectView(actor, project.id), "note"))).toEqual([1, "zu:1"]);
  });

  it("jede Art zählt nur ihre eigenen Einträge", async () => {
    const { actor, project, offen, zu } = await setup();
    await createBookmark(actor, { projectId: project.id, topicId: offen.id, url: "https://example.org/a" });
    await createDiagram(actor, { projectId: project.id, topicId: zu.id, title: "Ablauf", kind: "MERMAID" });
    await prisma.fileEntry.create({ data: { projectId: project.id, topicId: offen.id, folder: "", name: "a.txt", mimeType: "text/plain", size: 1, sha256: "0".repeat(64), createdById: actor.userId } });
    await prisma.repo.create({ data: { projectId: project.id, topicId: zu.id, slug: "r", name: "R", kind: "HOSTED" } });
    const view = await requireProjectView(actor, project.id);
    const got: Record<string, unknown> = {};
    for (const kind of ["link", "file", "diagram", "repo"] satisfies TopicContentKind[]) got[kind] = short(await countInTopics(view, kind));
    expect(got).toEqual({ link: [1, "offen:1"], file: [1, "offen:1"], diagram: [1, "zu:1"], repo: [1, "zu:1"] });
  });
});
