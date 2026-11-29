/**
 * Terminvorschläge gegen die Testdatenbank: Bezugszeitpunkt aus den
 * Versionen, Aufgaben mit Fälligkeit, Merker (eingetragen / „Kein Termin“),
 * Rechte (VIEWER trägt in den eigenen Kalender ein, blendet aber nicht aus;
 * Topic-Rolle NONE sieht nichts).
 */
import { describe, expect, it } from "vitest";

import { clearCalendarEntry, recordCalendarEntry } from "@/lib/calendar/entries";
import { noteDateSuggestions } from "@/lib/calendar/suggest";
import { createNote, updateNote } from "@/lib/content/notes";
import { AccessDeniedError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { setTopicMember } from "@/lib/projects/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("Terminvorschläge mit Datenbank", () => {
  it("„Morgen Besuch Eltern“ gilt relativ zum Anlegen, nicht zu heute", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const note = await createNote(actor, { projectId: project.id, title: "Wochenende", content: "Morgen Besuch Eltern\n\nSonst nichts." });
    // Version auf Mittwoch, 25.11.2026, 10 Uhr zurückdatieren.
    const created = new Date("2026-11-25T09:00:00Z");
    await prisma.noteVersion.updateMany({ where: { noteId: note.id }, data: { createdAt: created } });
    const now = new Date("2026-11-25T15:00:00Z");
    const [s] = await noteDateSuggestions(actor, note.id, { now });
    expect(s).toMatchObject({ date: "2026-11-26", title: "Besuch Eltern", allDay: true, source: "text", mark: null });
    expect(s.reference.toISOString()).toBe(created.toISOString());
    expect(s.key).toMatch(/^text:[0-9a-f]{16}$/);
    // Drei Tage später ist „morgen“ vorbei → kein Vorschlag mehr.
    expect(await noteDateSuggestions(actor, note.id, { now: new Date("2026-11-28T10:00:00Z") })).toEqual([]);
  });

  it("Zeile, die später hinzukam, hat den späteren Bezug; Titel zählt mit; Aufgaben mit Schlüssel task:", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const note = await createNote(actor, { projectId: project.id, title: "Freitag 18 Uhr Kino", content: "Intro" });
    await prisma.noteVersion.updateMany({ where: { noteId: note.id }, data: { createdAt: new Date("2026-11-23T09:00:00Z") } }); // Montag
    await updateNote(actor, note.id, { content: "Intro\nübermorgen Zahnarzt\n- [ ] Geschenk kaufen bis Samstag\n- [x] erledigt morgen" });
    await prisma.noteVersion.updateMany({ where: { noteId: note.id, version: 2 }, data: { createdAt: new Date("2026-11-25T09:00:00Z") } }); // Mittwoch
    const list = await noteDateSuggestions(actor, note.id, { now: new Date("2026-11-23T10:00:00Z") });
    const byTitle = new Map(list.map((s) => [s.title, s]));
    expect(byTitle.get("Kino")).toMatchObject({ date: "2026-11-27", startTime: "18:00", source: "title" });
    // „übermorgen“ kam am Mittwoch dazu → Freitag.
    expect(byTitle.get("Zahnarzt")?.date).toBe("2026-11-27");
    const task = byTitle.get("Geschenk kaufen");
    expect(task?.source).toBe("task");
    expect(task?.deadline).toBe(true);
    expect(task?.key).toMatch(/^task:/);
    expect([...byTitle.keys()]).not.toContain("erledigt");
  });

  it("Merker: eingetragen bleibt sichtbar als „Im Kalender“, „Kein Termin“ blendet aus (nur EDITOR)", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["zu"]);
    const viewer = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    const note = await createNote(actor, { projectId: project.id, title: "T", content: "in 3 Tagen Elternabend\nin 4 Tagen Konzert" });
    const [a, b] = await noteDateSuggestions(viewer.actor, note.id);
    await recordCalendarEntry(viewer.actor, { noteId: note.id, key: a.key, way: "LINK", event: { title: a.title, date: a.date, allDay: true } });
    await expect(recordCalendarEntry(viewer.actor, { noteId: note.id, key: b.key, way: "DISMISSED" })).rejects.toBeInstanceOf(AccessDeniedError);
    await recordCalendarEntry(actor, { noteId: note.id, key: b.key, way: "DISMISSED" });
    const list = await noteDateSuggestions(actor, note.id);
    expect(list).toHaveLength(1);
    expect(list[0].mark).toMatchObject({ way: "LINK", date: a.date });
    expect((await noteDateSuggestions(actor, note.id, { includeDismissed: true })).length).toBe(2);
    await clearCalendarEntry(actor, note.id, b.key);
    expect((await noteDateSuggestions(actor, note.id)).length).toBe(2);
    expect(await prisma.auditLog.count({ where: { action: { in: ["calendar.entry", "calendar.dismiss"] }, entityId: note.id } })).toBe(2);
    await expect(recordCalendarEntry(actor, { noteId: note.id, key: "evil", way: "LINK" })).rejects.toThrow();

    const zu = project.topics[0];
    await setTopicMember(actor, zu.id, viewer.user.id, "NONE");
    const hidden = await createNote(actor, { projectId: project.id, topicId: zu.id, title: "geheim morgen", content: "" });
    await expect(noteDateSuggestions(viewer.actor, hidden.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(recordCalendarEntry(viewer.actor, { noteId: hidden.id, key: a.key, way: "LINK", event: { title: "x", date: a.date, allDay: true } })).rejects.toBeInstanceOf(NotFoundError);
  });
});
