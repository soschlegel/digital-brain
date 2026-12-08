import { describe, expect, it } from "vitest";

import { createNote, updateNote } from "@/lib/content/notes";
import { NotFoundError } from "@/lib/errors";
import { loadSidebar, recordVisit, setProjectPin } from "@/lib/navigation/service";
import { prisma } from "@/lib/prisma";
import { isProjectColor } from "@/lib/projects/colors";
import { createProject, updateProject } from "@/lib/projects/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

type Actor = Awaited<ReturnType<typeof makeUser>>["actor"];

async function sidebarOf(actor: Actor, projectId: string) {
  return (await loadSidebar(actor)).find((p) => p.id === projectId);
}

describe.skipIf(!hasTestDb)("Seitenleiste: Neues seit dem letzten Besuch, Anheften, Farbe", () => {
  it("Punkt nur für Änderungen anderer, verschwindet nach dem Besuch, nie für Unsichtbares", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: member } = await makeUser();
    const { actor: topicOnly } = await makeUser();
    const { actor: stranger } = await makeUser();
    const project = await makeProject(owner.id, ["offen", "zu"]);
    const [offen, zu] = project.topics;
    await prisma.projectMember.create({ data: { projectId: project.id, userId: member.userId, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: zu.id, userId: member.userId, role: "NONE" } });
    await prisma.topicMember.create({ data: { topicId: offen.id, userId: topicOnly.userId, role: "VIEWER" } });

    // Alle waren schon einmal überall — danach ändert der Eigentümer.
    const past = new Date(Date.now() - 60_000);
    for (const a of [member, actor]) {
      await recordVisit(a, { projectId: project.id, topicId: null }, past);
      await recordVisit(a, { projectId: project.id, topicId: offen.id }, past);
    }
    await recordVisit(topicOnly, { projectId: project.id, topicId: offen.id }, past);

    await createNote(actor, { projectId: project.id, topicId: zu.id, title: "Im gesperrten Topic" });
    let m = await sidebarOf(member, project.id);
    // Gesperrtes Topic: weder Punkt noch Eintrag, auch nicht am Projekt.
    expect(m?.topics.map((t) => t.slug)).toEqual(["offen"]);
    expect(m?.hasNew).toBe(false);

    const note = await createNote(actor, { projectId: project.id, topicId: offen.id, title: "Im offenen Topic" });
    m = await sidebarOf(member, project.id);
    expect(m?.topics.find((t) => t.slug === "offen")?.hasNew).toBe(true);
    expect(m?.ownNew).toBe(false);
    expect(m?.hasNew).toBe(true);
    expect((await sidebarOf(topicOnly, project.id))?.topics.find((t) => t.slug === "offen")?.hasNew).toBe(true);
    // Eigene Änderungen zählen nicht; Fremde sehen das Projekt gar nicht.
    expect((await sidebarOf(actor, project.id))?.hasNew).toBe(false);
    expect(await sidebarOf(stranger, project.id)).toBeUndefined();

    // Besuch des Topics: Punkt weg — bis zur nächsten Änderung.
    await recordVisit(member, { projectId: project.id, topicId: offen.id });
    expect((await sidebarOf(member, project.id))?.hasNew).toBe(false);
    await new Promise((r) => setTimeout(r, 5));
    await updateNote(actor, note.id, { content: "noch einmal" });
    expect((await sidebarOf(member, project.id))?.topics.find((t) => t.slug === "offen")?.hasNew).toBe(true);

    // Inhalt direkt am Projekt: Punkt am Projekt selbst, nicht für reine Topic-Mitglieder.
    await createNote(actor, { projectId: project.id, title: "Am Projekt" });
    expect((await sidebarOf(member, project.id))?.ownNew).toBe(true);
    expect((await sidebarOf(topicOnly, project.id))?.ownNew).toBe(false);

    // Ohne gespeicherten Besuch gilt das Fenster: Neues erscheint auch dann.
    const { actor: newcomer } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: newcomer.userId, role: "VIEWER" } });
    expect((await sidebarOf(newcomer, project.id))?.ownNew).toBe(true);
  });

  it("Besuch nur an sichtbaren Orten; ein Datensatz je Person und Ort", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: stranger } = await makeUser();
    const { actor: member } = await makeUser();
    const project = await makeProject(owner.id, ["a", "b"]);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: member.userId, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: project.topics[1].id, userId: member.userId, role: "NONE" } });

    await expect(recordVisit(stranger, { projectId: project.id, topicId: null })).rejects.toBeInstanceOf(NotFoundError);
    await expect(recordVisit(member, { projectId: project.id, topicId: project.topics[1].id })).rejects.toBeInstanceOf(NotFoundError);

    await recordVisit(actor, { projectId: project.id, topicId: null });
    await recordVisit(actor, { projectId: project.id, topicId: null });
    await recordVisit(actor, { projectId: project.id, topicId: project.topics[0].id });
    await recordVisit(actor, { projectId: project.id, topicId: project.topics[0].id });
    expect(await prisma.placeVisit.count({ where: { userId: actor.userId, projectId: project.id } })).toBe(2);
    // Ein älterer Zeitpunkt überschreibt keinen neueren.
    const before = await prisma.placeVisit.findFirstOrThrow({ where: { userId: actor.userId, projectId: project.id, topicId: null } });
    await recordVisit(actor, { projectId: project.id, topicId: null }, new Date(0));
    const after = await prisma.placeVisit.findFirstOrThrow({ where: { userId: actor.userId, projectId: project.id, topicId: null } });
    expect(after.visitedAt.getTime()).toBe(before.visitedAt.getTime());
  });

  it("Anheften je Person; nur sichtbare Projekte; Farbe aus der Palette", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: stranger } = await makeUser();
    const project = await makeProject(owner.id, []);

    expect((await sidebarOf(actor, project.id))?.pinned).toBe(false);
    await setProjectPin(actor, project.id, true);
    await setProjectPin(actor, project.id, true);
    expect((await sidebarOf(actor, project.id))?.pinned).toBe(true);
    await expect(setProjectPin(stranger, project.id, true)).rejects.toBeInstanceOf(NotFoundError);
    await setProjectPin(actor, project.id, false);
    expect((await sidebarOf(actor, project.id))?.pinned).toBe(false);

    const derived = (await sidebarOf(actor, project.id))?.color;
    expect(derived).toBeTruthy();
    await updateProject(actor, project.id, { name: project.name, color: "tuerkis" });
    expect((await sidebarOf(actor, project.id))?.color).toBe("tuerkis");
    // Kein freies CSS: nur Namen der Palette.
    await expect(updateProject(actor, project.id, { name: project.name, color: "red; background:url(x)" })).rejects.toThrow();
    await expect(updateProject(actor, project.id, { name: project.name, color: "#ff0000" })).rejects.toThrow();
    // Ohne Farbfeld bleibt sie; leer = wieder die abgeleitete.
    await updateProject(actor, project.id, { name: `${project.name} 2` });
    expect((await sidebarOf(actor, project.id))?.color).toBe("tuerkis");
    await updateProject(actor, project.id, { name: project.name, color: "" });
    expect((await sidebarOf(actor, project.id))?.color).toBe(derived);

    // Neues Projekt: gespeicherte Farbe aus der Palette (die seltenste), oder die gewählte.
    const fresh = await createProject(actor, { name: `Farbe ${Date.now()}` });
    expect(isProjectColor(fresh.color)).toBe(true);
    const chosen = await createProject(actor, { name: `Gewählt ${Date.now()}`, color: "indigo" });
    expect(chosen.color).toBe("indigo");
  });
});
