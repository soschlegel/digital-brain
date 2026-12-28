/**
 * Aufgaben gegen die Testdatenbank: Index beim Speichern, stabile Kennung,
 * Abhaken samt Konflikt, Rechte (VIEWER, Topic-Rolle NONE, API-Key
 * READ/WRITE), Schnelleingabe in die Sammel-Notiz, Verschieben/Löschen,
 * Zuständigkeit und Nachziehen des Bestands mit Bezugszeitpunkt.
 */
import { describe, expect, it } from "vitest";

import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { createNote, deleteNote, getNote, moveNote, updateNote } from "@/lib/content/notes";
import { AccessDeniedError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { createQuickTask, targetValue } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";
import { setTopicMember } from "@/lib/projects/service";
import { runTaskBackfill } from "@/lib/tasks/backfill";
import { addTaskToList, createTask, listOverviewTasks, listTasks, noteTasksByLine, setTaskDone } from "@/lib/tasks/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("Aufgaben mit Datenbank", () => {
  it("Index beim Anlegen und Speichern; Id bleibt bei Einfügen, Umstellen und Umbenennen", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const note = await createNote(actor, { projectId: project.id, title: "Liste", content: "- [ ] Milch\n- [x] Brot\n\n```\n- [ ] Code\n```\n" });
    let tasks = await listTasks(actor, { projectId: project.id, status: "all" });
    expect(tasks.map((t) => [t.text, t.done])).toEqual([
      ["Milch", false],
      ["Brot", true],
    ]);
    const [milch, brot] = tasks;
    expect(milch.href).toMatch(new RegExp(`/notizen/${note.id}#aufgabe-z1$`));

    await updateNote(actor, note.id, { content: "- [ ] Neu\n- [x] Brot\n- [ ] Milch und Butter\n" });
    tasks = await listTasks(actor, { projectId: project.id, status: "all" });
    expect(tasks.find((t) => t.text === "Brot")!.id).toBe(brot.id);
    expect(tasks.find((t) => t.text === "Milch und Butter")!.id).toBe(milch.id);
    expect(tasks.find((t) => t.text === "Neu")!.id).not.toBe(milch.id);
    expect(await prisma.noteTaskState.findUnique({ where: { noteId: note.id } })).toMatchObject({ version: 2 });

    await deleteNote(actor, note.id);
    expect(await prisma.task.count({ where: { noteId: note.id } })).toBe(0);
  });

  it("Fälligkeit relativ zur Entstehung der Zeile; gleiche Textstelle behält den Bezug", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const note = await createNote(actor, { projectId: project.id, title: "F", content: "- [ ] Milch @morgen" });
    const t0 = (await prisma.task.findFirstOrThrow({ where: { noteId: note.id } }))!;
    expect(t0.dueText).toBe("@morgen");
    // Bezug künstlich drei Tage zurück: wie eine alte Zeile.
    const old = new Date(Date.now() - 3 * 86_400_000);
    await prisma.task.update({ where: { id: t0.id }, data: { dueRef: old } });
    await updateNote(actor, note.id, { content: "- [ ] Milch kaufen @morgen" });
    const t1 = await prisma.task.findUniqueOrThrow({ where: { id: t0.id } });
    expect(t1.dueRef!.getTime()).toBe(old.getTime());
    expect(t1.dueDate!.getTime()).toBeLessThan(t0.dueDate!.getTime());
    // Andere Textstelle → neuer Bezug (jetzt).
    await updateNote(actor, note.id, { content: "- [ ] Milch kaufen @übermorgen" });
    const t2 = await prisma.task.findUniqueOrThrow({ where: { id: t0.id } });
    expect(t2.dueText).toBe("@übermorgen");
    expect(t2.dueRef!.getTime()).toBeGreaterThan(old.getTime());
  });

  it("abhaken ändert genau die Zeile, Konflikt bei geänderter Zeile, Version zusammengefasst", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const note = await createNote(actor, { projectId: project.id, title: "A", content: "Intro\n- [ ] eins\n- [ ] zwei\n" });
    const [eins, zwei] = await listTasks(actor, { noteId: note.id, status: "all" });
    const r = await setTaskDone(actor, eins.id, true);
    expect(r.changed).toBe(true);
    expect((await getNote(actor, note.id)).content).toBe("Intro\n- [x] eins\n- [ ] zwei\n");
    expect(await setTaskDone(actor, eins.id, true)).toMatchObject({ changed: false });
    await setTaskDone(actor, zwei.id, true);
    // Zweites Häkchen derselben Person: eine automatische Version, zusammengefasst.
    const versions = await prisma.noteVersion.findMany({ where: { noteId: note.id }, orderBy: { version: "asc" } });
    expect(versions.map((v) => v.autosave)).toEqual([false, true]);
    expect(await prisma.auditLog.count({ where: { action: "task.done", entityId: eins.id } })).toBe(1);
    expect((await listTasks(actor, { noteId: note.id, status: "done" })).length).toBe(2);

    // Zeile verschwindet, Index aber noch alt (direkt in der DB geändert) → Konflikt statt falscher Zeile.
    await prisma.note.update({ where: { id: note.id }, data: { content: "Intro\n- [x] eins geändert\n- [x] zwei\n" } });
    await expect(setTaskDone(actor, eins.id, false)).rejects.toBeInstanceOf(ConflictError);
    // Zeile nur verrutscht (Text gleich, eindeutig) → wird gefunden.
    await prisma.note.update({ where: { id: note.id }, data: { content: "Neu oben\n\nIntro\n- [x] eins\n- [x] zwei\n" } });
    await setTaskDone(actor, eins.id, false);
    expect((await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).content).toBe("Neu oben\n\nIntro\n- [ ] eins\n- [x] zwei\n");
  });

  it("Rechte: VIEWER sieht, hakt nicht ab; Topic-Rolle NONE sieht nichts; API-Key READ/WRITE", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["offen", "zu"]);
    const [offen, zu] = project.topics;
    const viewer = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    await setTopicMember(actor, zu.id, viewer.user.id, "NONE");
    const a = await createNote(actor, { projectId: project.id, topicId: offen.id, title: "A", content: "- [ ] sichtbar" });
    const b = await createNote(actor, { projectId: project.id, topicId: zu.id, title: "B", content: "- [ ] geheim" });
    const visible = await listTasks(viewer.actor, { projectId: project.id });
    expect(visible.map((t) => t.text)).toEqual(["sichtbar"]);
    await expect(listTasks(viewer.actor, { projectId: project.id, topicId: zu.id })).rejects.toBeInstanceOf(NotFoundError);
    expect((await listOverviewTasks(viewer.actor)).map((t) => t.text)).not.toContain("geheim");
    const [taskA] = await listTasks(actor, { noteId: a.id });
    const [taskB] = await listTasks(actor, { noteId: b.id });
    await expect(setTaskDone(viewer.actor, taskA.id, true)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setTaskDone(viewer.actor, taskB.id, true)).rejects.toBeInstanceOf(NotFoundError);
    await expect(createTask(viewer.actor, { projectId: project.id, topicId: offen.id, text: "x" })).rejects.toBeInstanceOf(AccessDeniedError);

    const read = (await actorFromApiKey((await createApiKey(actor, { name: "r", expiresAt: null, scopes: [{ topicId: offen.id, access: "READ" }] })).secret))!;
    const write = (await actorFromApiKey((await createApiKey(actor, { name: "w", expiresAt: null, scopes: [{ topicId: offen.id, access: "WRITE" }] })).secret))!;
    expect((await listTasks(read, {})).map((t) => t.text)).toEqual(["sichtbar"]);
    await expect(setTaskDone(read, taskA.id, true)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setTaskDone(write, taskB.id, true)).rejects.toBeInstanceOf(NotFoundError);
    await setTaskDone(write, taskA.id, true);
    // Über API-Keys immer eine feste Version.
    const last = await prisma.noteVersion.findFirstOrThrow({ where: { noteId: a.id }, orderBy: { version: "desc" } });
    expect(last.autosave).toBe(false);
  });

  it("„+ Eintrag“: genau diese Liste, mehrere hintereinander eine Version, Konflikt ohne Datenverlust, Rechte", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const content = "# Einkauf\n- [ ] Milch\n- [x] Brot\n\n## Drogerie\n- [ ] Seife\n";
    const note = await createNote(actor, { projectId: project.id, title: "Einkaufsliste", content });
    const markt = { noteId: note.id, listLine: 2, anchor: "- [ ] Milch" };
    await addTaskToList(actor, { ...markt, text: "Eier" });
    const r = await addTaskToList(actor, { ...markt, text: "  - [ ] Butter  " });
    expect((await getNote(actor, note.id)).content).toBe(
      "# Einkauf\n- [ ] Milch\n- [x] Brot\n- [ ] Eier\n- [ ] Butter\n\n## Drogerie\n- [ ] Seife\n",
    );
    expect(r.line).toBe(4);
    // Index sofort aktuell; beide Einträge derselben Person: eine automatische Version.
    expect((await listTasks(actor, { noteId: note.id, status: "open" })).map((t) => t.text)).toEqual(["Milch", "Eier", "Butter", "Seife"]);
    const versions = await prisma.noteVersion.findMany({ where: { noteId: note.id }, orderBy: { version: "asc" } });
    expect(versions.map((v) => v.autosave)).toEqual([false, true]);

    // Eingaben: leer, Zeilenumbruch, zu lang.
    await expect(addTaskToList(actor, { ...markt, text: "  " })).rejects.toBeInstanceOf(ValidationError);
    await expect(addTaskToList(actor, { ...markt, text: "a\nb" })).rejects.toThrow();
    await expect(addTaskToList(actor, { ...markt, text: "x".repeat(501) })).rejects.toBeInstanceOf(ValidationError);

    // Anderswo geändert: Liste weg → Konflikt, Text bleibt unverändert.
    await updateNote(actor, note.id, { content: "Alles neu\n" });
    await expect(addTaskToList(actor, { ...markt, text: "Käse" })).rejects.toBeInstanceOf(ConflictError);
    expect((await getNote(actor, note.id)).content).toBe("Alles neu\n");
    // Liste verschoben, Wortlaut eindeutig → landet trotzdem richtig.
    await updateNote(actor, note.id, { content: "Neu oben\n\n- [x] Milch\n" });
    await addTaskToList(actor, { ...markt, text: "Käse" });
    expect((await getNote(actor, note.id)).content).toBe("Neu oben\n\n- [x] Milch\n- [ ] Käse\n");

    // Rechte: VIEWER nicht, Fremde sehen die Notiz nicht.
    const viewer = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    const stranger = await makeUser();
    const at = { noteId: note.id, listLine: 3, anchor: "- [ ] Milch", text: "x" };
    await expect(addTaskToList(viewer.actor, at)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(addTaskToList(stranger.actor, at)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("Schnelleingabe: Sammel-Notiz „Aufgaben“ wird angelegt und wiederverwendet; bestimmte Notiz", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["t"]);
    const t = project.topics[0];
    const first = await createTask(actor, { projectId: project.id, topicId: t.id, text: "- [ ] Erste @niemand" });
    expect(first.createdNote).toBe(true);
    expect(first.task.text).toBe("Erste @niemand");
    const second = await createTask(actor, { projectId: project.id, topicId: t.id, text: "Zweite" });
    expect(second.createdNote).toBe(false);
    expect(second.noteId).toBe(first.noteId);
    expect((await getNote(actor, first.noteId)).content).toBe("- [ ] Erste @niemand\n- [ ] Zweite\n");
    const other = await createNote(actor, { projectId: project.id, title: "Andere", content: "Text" });
    const third = await createTask(actor, { projectId: project.id, topicId: null, noteId: other.id, text: "Dritte" });
    expect((await getNote(actor, other.id)).content).toBe("Text\n\n- [ ] Dritte\n");
    expect(third.task.line).toBe(2);
    await expect(createTask(actor, { projectId: project.id, topicId: t.id, noteId: other.id, text: "falsch" })).rejects.toThrow(/anderen Ort/);
    await expect(createTask(actor, { projectId: project.id, text: "   " })).rejects.toThrow(/fehlt/);
  });

  it("Schnelleingabe „Aufgabe“: Sammel-Notiz am gewählten Ort, Datum erkannt, Rechte; Rückgängig stellt den Text wieder her", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["haus"]);
    const haus = project.topics[0];
    const r = await createQuickTask(actor, { target: targetValue(project.id, haus.id), text: "Schornsteinfeger anrufen @morgen" });
    expect(r.createdNote).toBe(true);
    expect(r.task).toMatchObject({ text: "Schornsteinfeger anrufen @morgen", dueText: "@morgen", topicId: haus.id });
    expect(r.task.dueDate).not.toBeNull();
    const again = await createQuickTask(actor, { target: targetValue(project.id, haus.id), text: "Zweite" });
    expect(again.noteId).toBe(r.noteId);
    const before = (await getNote(actor, r.noteId)).content;
    expect(before).toBe("- [ ] Schornsteinfeger anrufen @morgen\n- [ ] Zweite\n");

    // Abhaken und „Rückgängig“ (= wieder offen) ergeben genau den alten Text.
    await setTaskDone(actor, r.task.id, true);
    expect((await getNote(actor, r.noteId)).content).toBe("- [x] Schornsteinfeger anrufen @morgen\n- [ ] Zweite\n");
    await setTaskDone(actor, r.task.id, false);
    expect((await getNote(actor, r.noteId)).content).toBe(before);
    expect((await listTasks(actor, { noteId: r.noteId })).map((t) => t.id)).toContain(r.task.id);

    // Ungültiges Ziel, leerer Text, fremder Ort, nur Leserecht.
    await expect(createQuickTask(actor, { target: "../etc", text: "x" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createQuickTask(actor, { target: project.id, text: "  " })).rejects.toThrow(/fehlt/);
    const stranger = await makeUser();
    await expect(createQuickTask(stranger.actor, { target: project.id, text: "x" })).rejects.toBeInstanceOf(NotFoundError);
    const viewer = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    await expect(createQuickTask(viewer.actor, { target: project.id, text: "x" })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setTaskDone(viewer.actor, r.task.id, false)).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("Zuständigkeit über @Name, nur Mitglieder des Ortes; Verschieben zieht mit", async () => {
    const { user: owner, actor } = await makeUser();
    await prisma.user.update({ where: { id: owner.id }, data: { name: "Olaf Eigner" } });
    const project = await makeProject(owner.id, ["t"]);
    const bea = await makeUser();
    await prisma.user.update({ where: { id: bea.user.id }, data: { name: "Bea Beispiel" } });
    await prisma.projectMember.create({ data: { projectId: project.id, userId: bea.user.id, role: "EDITOR" } });
    const stranger = await makeUser();
    await prisma.user.update({ where: { id: stranger.user.id }, data: { name: "Fremd Person" } });
    const note = await createNote(actor, { projectId: project.id, title: "Z", content: "- [ ] Geschenk @bea\n- [ ] Rasen @olaf @fremd" });
    let tasks = await listTasks(actor, { noteId: note.id });
    // Meine (Olaf) zuerst, bei gleicher (fehlender) Fälligkeit.
    expect(tasks.map((t) => t.text)).toEqual(["Rasen @olaf @fremd", "Geschenk @bea"]);
    expect(tasks[1].assignees.map((a) => a.id)).toEqual([bea.user.id]);
    expect(tasks[0].assignees.map((a) => a.id)).toEqual([owner.id]);
    expect((await listTasks(bea.actor, { mine: true })).map((t) => t.text)).toEqual(["Geschenk @bea"]);
    expect((await listOverviewTasks(bea.actor))[0].text).toBe("Geschenk @bea");

    // Ins Topic verschieben, in dem Bea keine Rechte hat → Zuordnung entfällt, Ort zieht mit.
    await setTopicMember(actor, project.topics[0].id, bea.user.id, "NONE");
    await moveNote(actor, note.id, { topicId: project.topics[0].id });
    tasks = await listTasks(actor, { noteId: note.id });
    expect(tasks.every((t) => t.topicId === project.topics[0].id)).toBe(true);
    expect(tasks.find((t) => t.text === "Geschenk @bea")!.assignees).toEqual([]);
    expect(await listTasks(bea.actor, { mine: true })).toEqual([]);
  });

  it("Bestand nachziehen: idempotent, Bezug aus der ältesten Version mit der Zeile", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const old = new Date("2026-11-20T09:00:00Z"); // Freitag
    const note = await prisma.note.create({
      data: { projectId: project.id, title: "Alt", content: "- [ ] Arzt @morgen\nText", version: 2, createdAt: old, updatedAt: new Date("2026-11-22T09:00:00Z") },
    });
    await prisma.noteVersion.createMany({
      data: [
        { noteId: note.id, version: 1, title: "Alt", content: "- [ ] Arzt @morgen", createdAt: old },
        { noteId: note.id, version: 2, title: "Alt", content: "- [ ] Arzt @morgen\nText", createdAt: new Date("2026-11-22T09:00:00Z") },
      ],
    });
    const r1 = await runTaskBackfill();
    expect(r1.notes).toBeGreaterThanOrEqual(1);
    const t = await prisma.task.findFirstOrThrow({ where: { noteId: note.id } });
    expect(t.dueDate!.toISOString().slice(0, 10)).toBe("2026-11-21");
    expect(t.dueRef!.toISOString()).toBe(old.toISOString());
    const r2 = await runTaskBackfill();
    expect(await prisma.task.count({ where: { noteId: note.id } })).toBe(1);
    expect(r2.tasks).toBe(0);
    // Checkboxen der gelesenen Notiz: Zeile → Aufgabe.
    const map = await noteTasksByLine(actor, { id: note.id, content: note.content });
    expect(map.get(0)?.id).toBe(t.id);
  });
});
