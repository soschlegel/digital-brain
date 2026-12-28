/**
 * Fälligkeit nur aus `@Datum`, unmarkierte Daten als Vorschlag (Issue #154)
 * gegen die Testdatenbank: Index, Übernehmen und Ablehnen samt Rechten und
 * Konflikten, Filter der Sammelseite, Umstellen des Bestands, Erinnerungen.
 */
import { describe, expect, it } from "vitest";

import { setEntryArchived } from "@/lib/content/archive";
import { createNote, getNote, updateNote } from "@/lib/content/notes";
import { addDays, formatIsoDate, zonedDate } from "@/lib/dates/zone";
import { AccessDeniedError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { loadReminderTasks } from "@/lib/reminders/tasks";
import { hasSuggestedToday, todayOverview } from "@/lib/reminders/today";
import { recheckDueDates } from "@/lib/tasks/backfill";
import { listTaskCollection } from "@/lib/tasks/collection";
import { DEFAULT_TASK_FILTER } from "@/lib/tasks/collection-filter";
import { resolveDueSuggestions } from "@/lib/tasks/due-suggestions";
import { createTask, listTasks } from "@/lib/tasks/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const day = (offset: number) => formatIsoDate(addDays(zonedDate(new Date()), offset));
const rowsOf = (noteId: string) => prisma.task.findMany({ where: { noteId }, orderBy: { position: "asc" } });
const isoOf = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

async function setup(content: string) {
  const { user, actor } = await makeUser();
  const project = await makeProject(user.id);
  const note = await createNote(actor, { projectId: project.id, title: "Liste", content });
  return { user, actor, project, note };
}

describe.skipIf(!hasTestDb)("Fälligkeit aus @Datum mit Datenbank", () => {
  it("nur markierte Daten sind fällig; unmarkierte stehen als Vorschlag an der Aufgabe", async () => {
    const { actor, project, note } = await setup("- [ ] Milch @morgen\n- [ ] Brot morgen\n- [ ] Eier\n- [x] Mehl morgen");
    const items = await listTasks(actor, { noteId: note.id, status: "all" });
    const by = (t: string) => items.find((i) => i.text.startsWith(t))!;
    expect(by("Milch")).toMatchObject({ dueDate: day(1), dueText: "@morgen", suggestion: null, mentions: [] });
    expect(by("Brot")).toMatchObject({ dueDate: null, dueText: null, suggestion: { date: day(1), time: null, text: "morgen" } });
    expect(by("Eier")).toMatchObject({ dueDate: null, suggestion: null });
    expect(by("Mehl").suggestion).toBeNull(); // erledigt
    expect((await listTasks(actor, { projectId: project.id, dueBefore: day(30) })).map((t) => t.text)).toEqual(["Milch @morgen"]);
    expect((await loadReminderTasks(actor, new Date())).map((t) => t.text)).toEqual(["Milch @morgen"]);
  });

  it("Mitglied gewinnt gegen das Datum", async () => {
    const { actor, project, note } = await setup("- [ ] Putzen @Sonntag");
    expect((await rowsOf(note.id))[0]).toMatchObject({ dueText: "@Sonntag", mentions: [], assigneeIds: [] });
    const other = await makeUser();
    await prisma.user.update({ where: { id: other.user.id }, data: { name: "Sonntag" } });
    await prisma.projectMember.create({ data: { projectId: project.id, userId: other.user.id, role: "EDITOR" } });
    await updateNote(actor, note.id, { content: "- [ ] Putzen @Sonntag\n- [ ] Fegen Sonntag" });
    const [putzen, fegen] = await rowsOf(note.id);
    expect(putzen).toMatchObject({ dueDate: null, suggestDate: null, mentions: ["Sonntag"], assigneeIds: [other.user.id] });
    // Übernehmen darf hier nicht „@Sonntag“ schreiben.
    await resolveDueSuggestions(actor, "accept", [{ taskId: fegen.id, date: isoOf(fegen.suggestDate)! }]);
    const after = (await rowsOf(note.id))[1];
    expect(after.text).toMatch(/^Fegen @\d{2}\.\d{2}\.\d{4}$/);
    expect(after).toMatchObject({ dueDate: fegen.suggestDate, assigneeIds: [] });
  });

  it("Übernehmen setzt das @ in die Notiz und behält Id, Tag und Bezug — auch wenn der Tag schon vorbei ist", async () => {
    const { user, actor, note } = await setup("Text\n\n- [ ] Milch bis morgen\n- [ ] Brot");
    const [milch] = await rowsOf(note.id);
    // Vor drei Tagen geschrieben: „morgen“ war vorgestern.
    const old = new Date(Date.now() - 3 * 86_400_000);
    await prisma.task.update({ where: { id: milch.id }, data: { dueRef: old, suggestDate: new Date(`${day(-2)}T00:00:00.000Z`) } });
    expect(await hasSuggestedToday(actor)).toBe(true);
    expect((await todayOverview(actor)).suggested).toBe(1);

    await expect(resolveDueSuggestions(actor, "accept", [{ taskId: milch.id, date: day(1) }])).rejects.toBeInstanceOf(ConflictError);
    expect(await resolveDueSuggestions(actor, "accept", [{ taskId: milch.id, date: day(-2) }])).toEqual({ changed: 1, skipped: 0 });
    expect((await getNote(actor, note.id)).content).toBe("Text\n\n- [ ] Milch bis @morgen\n- [ ] Brot");
    const [after] = await rowsOf(note.id);
    expect(after).toMatchObject({ id: milch.id, dueText: "@morgen", dueRef: old, suggestDate: null });
    expect(isoOf(after.dueDate)).toBe(day(-2));
    expect((await todayOverview(actor)).overdue.map((t) => t.id)).toEqual([milch.id]);
    expect(await hasSuggestedToday(actor)).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "task.due_accept", entityId: milch.id, userId: user.id } })).toBe(1);
    // Zweites Mal: Es gibt nichts mehr zu übernehmen.
    await expect(resolveDueSuggestions(actor, "accept", [{ taskId: milch.id, date: day(-2) }])).rejects.toBeInstanceOf(ConflictError);
  });

  it("„Kein Fälligkeitsdatum“ gilt für diese Textstelle, ohne die Notiz zu ändern", async () => {
    const { actor, note } = await setup("- [ ] Release 3.1.2099 ausrollen");
    const [t] = await rowsOf(note.id);
    expect(await resolveDueSuggestions(actor, "dismiss", [{ taskId: t.id, date: "2099-01-03" }])).toEqual({ changed: 1, skipped: 0 });
    expect((await getNote(actor, note.id)).version).toBe(1);
    expect((await listTasks(actor, { noteId: note.id }))[0].suggestion).toBeNull();
    // Andere Wörter ändern: bleibt abgelehnt, auch nach dem Bestandslauf.
    await updateNote(actor, note.id, { content: "- [ ] Release 3.1.2099 bald ausrollen" });
    await recheckDueDates();
    expect((await rowsOf(note.id))[0]).toMatchObject({ id: t.id, suggestDismissed: true });
    // Anderes Datum: neuer Vorschlag.
    await updateNote(actor, note.id, { content: "- [ ] Release 4.1.2099 bald ausrollen" });
    expect((await listTasks(actor, { noteId: note.id }))[0].suggestion?.date).toBe("2099-01-04");
    // Selbst markieren geht immer.
    await updateNote(actor, note.id, { content: "- [ ] Release @4.1.2099 bald ausrollen" });
    expect((await rowsOf(note.id))[0]).toMatchObject({ suggestDate: null, suggestDismissed: false, dueText: "@4.1.2099" });
  });

  it("Rechte: nur mit Schreibrecht, nicht im Archiv, Fremdes wie unbekannt", async () => {
    const { actor, project, note } = await setup("- [ ] Dach 3.1.2099");
    const [t] = await rowsOf(note.id);
    const item = [{ taskId: t.id, date: "2099-01-03" }];
    const viewer = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    const stranger = await makeUser();
    for (const decision of ["accept", "dismiss"] as const) {
      await expect(resolveDueSuggestions(viewer.actor, decision, item)).rejects.toBeInstanceOf(AccessDeniedError);
      await expect(resolveDueSuggestions(stranger.actor, decision, item)).rejects.toBeInstanceOf(NotFoundError);
      await expect(resolveDueSuggestions(actor, decision, [{ taskId: "gibtsnicht", date: "2099-01-03" }])).rejects.toBeInstanceOf(NotFoundError);
      await expect(resolveDueSuggestions(actor, decision, [{ taskId: t.id, date: "3.1." }])).rejects.toThrow();
    }
    // Leser sieht den Vorschlag, die Sammelseite sperrt ihn.
    const seen = (await listTaskCollection(viewer.actor, { ...DEFAULT_TASK_FILTER, suggestions: true })).items;
    expect(seen).toMatchObject([{ canEdit: false, suggestion: { date: "2099-01-03" } }]);
    await setEntryArchived(actor, "note", note.id, true);
    await expect(resolveDueSuggestions(actor, "accept", item)).rejects.toThrow(/archiviert/i);
    await expect(resolveDueSuggestions(actor, "dismiss", item)).rejects.toThrow(/archiviert/i);
    expect((await getNote(actor, note.id)).content).toBe("- [ ] Dach 3.1.2099");
  });

  it("Alle einer Seite: je Notiz eine Version; eine gesperrte Notiz hält die übrigen nicht auf", async () => {
    const { actor, project, note } = await setup("- [ ] A 3.1.2099\n- [ ] B bis 2.1.2099 @x\n- [ ] C");
    const zu = await createNote(actor, { projectId: project.id, title: "Zu", content: "- [ ] D 1.1.2099" });
    const list = await listTaskCollection(actor, { ...DEFAULT_TASK_FILTER, project: project.slug, suggestions: true });
    expect(list.items.map((t) => t.text)).toEqual(["D 1.1.2099", "B bis 2.1.2099 @x", "A 3.1.2099"]);
    expect([list.total, list.suggestionCount]).toEqual([3, 3]);
    expect((await listTaskCollection(actor, { ...DEFAULT_TASK_FILTER, project: project.slug })).suggestionCount).toBe(3);
    await setEntryArchived(actor, "note", zu.id, true);
    const items = list.items.map((t) => ({ taskId: t.id, date: t.suggestion!.date }));
    expect(await resolveDueSuggestions(actor, "accept", items)).toEqual({ changed: 2, skipped: 1 });
    const saved = await getNote(actor, note.id);
    expect(saved).toMatchObject({ version: 2, content: "- [ ] A @3.1.2099\n- [ ] B bis @2.1.2099 @x\n- [ ] C" });
    expect((await listTaskCollection(actor, { ...DEFAULT_TASK_FILTER, project: project.slug })).suggestionCount).toBe(0);
  });

  it("Bestand: bisherige Fälligkeit ohne @ wird Vorschlag für denselben Tag; Erinnerungen enden sofort", async () => {
    const { actor, note } = await setup("- [ ] Alt bis Freitag\n- [ ] Neu @morgen\n- [ ] Fertig");
    const [alt, neu] = await rowsOf(note.id);
    const ref = new Date(Date.now() - 86_400_000);
    // So schrieb es die alte Fassung: unmarkiert fällig, „@morgen“ zugleich als unbekannter Name.
    const legacy = (dueText: string, offset: number) => ({ dueDate: new Date(`${day(offset)}T00:00:00.000Z`), dueText, dueRef: ref, suggestDate: null, suggestText: null });
    await prisma.task.update({ where: { id: alt.id }, data: legacy("bis Freitag", 0) });
    await prisma.task.update({ where: { id: neu.id }, data: { ...legacy("morgen", 0), mentions: ["morgen"] } });
    // Schon vor dem Bestandslauf keine Erinnerung mehr daran.
    expect((await loadReminderTasks(actor, new Date())).map((t) => t.id)).toEqual([]);

    expect(await recheckDueDates()).toBeGreaterThanOrEqual(2);
    const [a, n] = await rowsOf(note.id);
    expect(a).toMatchObject({ dueDate: null, dueText: null, dueRef: ref, suggestText: "bis Freitag", suggestDismissed: false });
    expect(a.suggestDate).not.toBeNull();
    expect(n).toMatchObject({ dueText: "@morgen", dueRef: ref, mentions: [], suggestDate: null });
    expect(isoOf(n.dueDate)).toBe(day(0));
    expect((await getNote(actor, note.id)).version).toBe(1);
    expect((await loadReminderTasks(actor, new Date())).map((t) => t.id)).toEqual([neu.id]);
    // Zweiter Lauf ändert nichts.
    await recheckDueDates();
    expect(await rowsOf(note.id)).toEqual([a, n, (await rowsOf(note.id))[2]]);
  });

  it("Anlegen mit vorgegebener Fälligkeit", async () => {
    const { actor, project } = await setup("");
    const create = (text: string, due?: { date: string; time?: string }) => createTask(actor, { projectId: project.id, text, due });
    expect((await create("Steuer", { date: "2099-05-31" })).task).toMatchObject({ text: "Steuer bis @31.05.2099", dueDate: "2099-05-31" });
    expect((await create("Arzt am 31.5.2099", { date: "2099-05-31" })).task).toMatchObject({ text: "Arzt am @31.5.2099", dueDate: "2099-05-31" });
    expect((await create("Nur Text am 31.5.2099")).task).toMatchObject({ dueDate: null, suggestion: { date: "2099-05-31" } });
    await expect(create("Arzt @1.5.2099", { date: "2099-05-31" })).rejects.toBeInstanceOf(ValidationError);
    await expect(create("Arzt", { date: "31.5.2099" })).rejects.toThrow();
    await expect(create("Arzt", { date: "2099-05-31", time: "25:00" })).rejects.toThrow();
  });
});
