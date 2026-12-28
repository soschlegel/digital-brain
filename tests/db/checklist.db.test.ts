/**
 * Notiz als Checkliste (Wunsch „Checkliste oder Aufgabe unterscheiden“) und
 * Nachziehen falscher Fälligkeiten (Wunsch „Vergangenes nicht ins nächste
 * Jahr“) gegen die Testdatenbank: Schalter ohne neue Version mit Audit,
 * Rechte (VIEWER, Archiv), Filter in Aufgabenlisten, Sammelseite, Zählern,
 * „Heute“, Erinnerungen und MCP; Kästchen bleiben in der Notiz abhakbar;
 * Export; Bestand mit Fälligkeit im falschen Jahr.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import { listVisibleProjects } from "@/lib/access";
import { createApiKey } from "@/lib/auth/api-keys";
import { createNote, getNote, pageNotes, setNoteChecklist } from "@/lib/content/notes";
import { placeCounts } from "@/lib/content/place-counts";
import { AccessDeniedError, ArchivedProjectError } from "@/lib/errors";
import { noteDocument, tasksMarkdown } from "@/lib/export/documents";
import { buildExportPlan } from "@/lib/export/service";
import { prisma } from "@/lib/prisma";
import { setProjectArchived } from "@/lib/projects/archive";
import { setProjectMember } from "@/lib/projects/service";
import { loadReminderTasks } from "@/lib/reminders/tasks";
import { overdueCount, todayOverview } from "@/lib/reminders/today";
import { recheckDueDates } from "@/lib/tasks/backfill";
import { listTaskCollection } from "@/lib/tasks/collection";
import { DEFAULT_TASK_FILTER } from "@/lib/tasks/collection-filter";
import { addTaskToList, countHiddenChecklistTasks, createTask, listOverviewTasks, listTasks, listTaskTargetNotes, noteTasksByLine, setTaskDone } from "@/lib/tasks/service";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3461/api/mcp";

async function connect(secret: string): Promise<Client> {
  const client = new Client({ name: "vitest", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: (input, init) => handleMcpPost(new Request(input, init)),
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  });
  await client.connect(transport);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { ...res, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") };
}

/**
 * Projekt mit einer Packliste (20 Kästchen ohne Datum + eins mit Frist) und
 * einer Notiz mit echten Aufgaben. Fristen im Dezember 2030: am Prüftag
 * 10.12.2030 überfällig, beim Anlegen (heute) noch Zukunft.
 */
async function setup() {
  const owner = await makeUser();
  const name = `Olaf${randomUUID().slice(0, 6)}`;
  await prisma.user.update({ where: { id: owner.user.id }, data: { name } });
  const project = await makeProject(owner.user.id);
  const packliste = Array.from({ length: 20 }, (_, i) => `- [ ] Teil ${i + 1}`).join("\n") + `\n- [ ] Sonnencreme bis @1.12.2030 @${name}\n`;
  const pack = await createNote(owner.actor, { projectId: project.id, title: "Packliste", content: packliste });
  const real = await createNote(owner.actor, {
    projectId: project.id,
    title: "Haus",
    content: `- [ ] Schornsteinfeger anrufen bis @2.12.2030 @${name}\n- [ ] Dach prüfen\n`,
  });
  return { owner, project, pack, real };
}

describe.skipIf(!hasTestDb)("Checkliste mit Datenbank", () => {
  beforeEach(() => resetMcpLimits());

  it("Schalter: keine neue Version, updatedAt bleibt, Audit; gleicher Wert ändert nichts", async () => {
    const { owner, pack } = await setup();
    const before = await prisma.note.findUniqueOrThrow({ where: { id: pack.id } });
    const r = await setNoteChecklist(owner.actor, pack.id, true);
    expect(r.changed).toBe(true);
    const after = await prisma.note.findUniqueOrThrow({ where: { id: pack.id } });
    expect(after.checklist).toBe(true);
    expect(after.version).toBe(before.version);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(await prisma.noteVersion.count({ where: { noteId: pack.id } })).toBe(1);
    expect(await prisma.auditLog.findMany({ where: { action: "note.checklist", entityId: pack.id }, select: { details: true } })).toEqual([
      { details: expect.objectContaining({ checklist: true }) },
    ]);
    expect((await setNoteChecklist(owner.actor, pack.id, true)).changed).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "note.checklist", entityId: pack.id } })).toBe(1);
    // Der Aufgaben-Index bleibt (nur gefiltert, nichts gelöscht).
    expect(await prisma.task.count({ where: { noteId: pack.id } })).toBe(21);
    expect((await pageNotes(owner.actor, { projectId: pack.projectId })).items.find((n) => n.id === pack.id)?.checklist).toBe(true);
  });

  it("Rechte: VIEWER darf nicht, im archivierten Projekt niemand", async () => {
    const { owner, project, pack } = await setup();
    const viewer = await makeUser();
    await setProjectMember(owner.actor, project.id, viewer.user.id, "VIEWER");
    await expect(setNoteChecklist(viewer.actor, pack.id, true)).rejects.toBeInstanceOf(AccessDeniedError);
    await setProjectArchived(owner.actor, project.id, true);
    await expect(setNoteChecklist(owner.actor, pack.id, true)).rejects.toBeInstanceOf(ArchivedProjectError);
    expect((await prisma.note.findUniqueOrThrow({ where: { id: pack.id } })).checklist).toBe(false);
  });

  it("Schnelleingabe: Checklisten stehen nicht zur Wahl, auch nicht als Sammel-Notiz — die neue Aufgabe ist sichtbar", async () => {
    const { owner, project, pack, real } = await setup();
    const place = { projectId: project.id, topicId: null };
    await setNoteChecklist(owner.actor, pack.id, true);
    expect(await listTaskTargetNotes(owner.actor, place)).toEqual({ notes: [{ id: real.id, title: "Haus" }], total: 1 });

    // Eine als Checkliste geführte Notiz „Aufgaben“ ist kein Ziel: Es entsteht eine neue, die danach weiter gilt.
    const old = await createNote(owner.actor, { ...place, title: "Aufgaben", content: "- [ ] alt\n" });
    await setNoteChecklist(owner.actor, old.id, true);
    const first = await createTask(owner.actor, { ...place, text: "Neu eins" });
    expect(first.createdNote).toBe(true);
    const second = await createTask(owner.actor, { ...place, text: "Neu zwei" });
    expect(second).toMatchObject({ createdNote: false, noteId: first.noteId });
    expect((await listTasks(owner.actor, { projectId: project.id })).map((t) => t.text)).toEqual(expect.arrayContaining(["Neu eins", "Neu zwei"]));
    expect((await getNote(owner.actor, old.id)).content).toBe("- [ ] alt\n");

    // Ausdrücklich genannt (MCP) bleibt eine Checkliste ein erlaubtes Ziel.
    expect((await createTask(owner.actor, { ...place, noteId: pack.id, text: "Zahnbürste" })).task.checklist).toBe(true);
  });

  it("Aufgabenlisten, Sammelseite, Zähler, Heute und Erinnerungen lassen Checklisten weg", async () => {
    const { owner, project, pack } = await setup();
    const now = new Date("2030-12-10T11:00:00Z");
    const count = async () => (await listTasks(owner.actor, { projectId: project.id })).length;
    expect(await count()).toBe(23);
    await setNoteChecklist(owner.actor, pack.id, true);

    const open = await listTasks(owner.actor, { projectId: project.id });
    expect(open.map((t) => t.noteTitle)).toEqual(["Haus", "Haus"]);
    expect(open.every((t) => !t.checklist)).toBe(true);
    expect(await countHiddenChecklistTasks(owner.actor, { projectId: project.id })).toBe(21);
    const all = await listTasks(owner.actor, { projectId: project.id, includeChecklists: true });
    expect(all).toHaveLength(23);
    expect(all.filter((t) => t.checklist)).toHaveLength(21);
    // Die Notiz selbst zeigt ihre Kästchen weiter (anklickbar).
    expect((await listTasks(owner.actor, { noteId: pack.id })).length).toBe(21);
    const fresh = await getNote(owner.actor, pack.id);
    expect((await noteTasksByLine(owner.actor, fresh)).size).toBe(21);

    // Übersicht und „Heute“: nur die echte, überfällige Aufgabe.
    expect((await listOverviewTasks(owner.actor)).map((t) => t.noteTitle)).toEqual(["Haus", "Haus"]);
    const today = await todayOverview(owner.actor, now);
    expect(today.overdue.map((t) => t.noteTitle)).toEqual(["Haus"]);
    expect((await overdueCount(owner.actor, now)).count).toBe(1);
    // Erinnerungen (Push): die überfällige Sonnencreme aus der Packliste nicht.
    const reminders = await loadReminderTasks(owner.actor, now);
    expect(reminders.map((t) => t.noteTitle)).toEqual(["Haus"]);

    // Zähler im Reiter „Aufgaben“.
    const view = (await listVisibleProjects(owner.actor)).find((v) => v.project.id === project.id)!;
    expect((await placeCounts(view, null))?.openTasks).toBe(2);

    // Sammelseite: ausgeblendet mit Zahl; eingeblendet mit Kennzeichen.
    const filter = { ...DEFAULT_TASK_FILTER, project: project.slug };
    const hidden = await listTaskCollection(owner.actor, filter, now);
    expect(hidden.total).toBe(2);
    expect(hidden.checklistHidden).toBe(21);
    expect(hidden.checklistCandidates).toEqual([]);
    const shown = await listTaskCollection(owner.actor, { ...filter, checklists: true }, now);
    expect(shown.total).toBe(23);
    expect(shown.checklistHidden).toBe(0);
  });

  it("Hinweis „Als Checkliste führen?“ nur für Notizen mit vielen Kästchen ohne Datum, nie automatisch", async () => {
    const { owner, project, pack } = await setup();
    const filter = { ...DEFAULT_TASK_FILTER, project: project.slug };
    const c = await listTaskCollection(owner.actor, filter);
    expect(c.checklistCandidates).toEqual([{ noteId: pack.id, title: "Packliste", href: expect.stringContaining(`/notizen/${pack.id}`), open: 20 }]);
    expect((await prisma.note.findUniqueOrThrow({ where: { id: pack.id } })).checklist).toBe(false);
    // Nur in der Grundansicht offener Aufgaben.
    expect((await listTaskCollection(owner.actor, { ...filter, status: "all" })).checklistCandidates).toEqual([]);
    // Fremde sehen den Hinweis nicht (Lesefilter).
    const stranger = await makeUser();
    expect((await listTaskCollection(stranger.actor, DEFAULT_TASK_FILTER)).checklistCandidates).toEqual([]);
  });

  it("Kästchen der Checkliste bleiben abhakbar; „+ Eintrag“ wie bisher", async () => {
    const { owner, pack } = await setup();
    await setNoteChecklist(owner.actor, pack.id, true);
    const first = (await listTasks(owner.actor, { noteId: pack.id })).find((t) => t.text === "Teil 1")!;
    expect((await setTaskDone(owner.actor, first.id, true)).changed).toBe(true);
    expect((await getNote(owner.actor, pack.id)).content.startsWith("- [x] Teil 1\n")).toBe(true);
    await addTaskToList(owner.actor, { noteId: pack.id, listLine: 1, anchor: "- [ ] Teil 1", text: "Ladekabel" });
    expect((await getNote(owner.actor, pack.id)).content).toContain("- [ ] Ladekabel");
    // Bleibt Checkliste, der neue Eintrag erscheint nicht unter Aufgaben.
    expect((await listTasks(owner.actor, { status: "all" })).some((t) => t.text === "Ladekabel")).toBe(false);
  });

  it("MCP: list_tasks ohne Checklisten (mit Filter sichtbar), Merkmal in get_note/list_notes, setzen per update_note/create_note", async () => {
    const { owner, project, pack } = await setup();
    await setNoteChecklist(owner.actor, pack.id, true);
    const write = await connect((await createApiKey(owner.actor, { name: "w", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] })).secret);

    const listed = await call(write, "list_tasks", { project: project.slug });
    expect(listed.text).toContain("Dach prüfen");
    expect(listed.text).not.toContain("Teil 1");
    const withLists = await call(write, "list_tasks", { project: project.slug, include_checklists: true, limit: 100 });
    expect(withLists.text).toContain("[checklist]");

    const note = await call(write, "get_note", { note_id: pack.id });
    expect(note.text).toContain("checklist: yes");
    const notes = await call(write, "list_notes", { project: project.slug });
    expect(notes.text).toMatch(/"Packliste" \(id [^)]*, checklist\)/);

    // Nur die Eigenschaft: keine neue Version, aber auf dem gelesenen Stand bestehen.
    const conflict = await call(write, "update_note", { note_id: pack.id, base_version: 99, checklist: false });
    expect(conflict.isError).toBe(true);
    const off = await call(write, "update_note", { note_id: pack.id, base_version: 1, checklist: false });
    expect(off.text).toContain("no longer a checklist");
    expect((await prisma.note.findUniqueOrThrow({ where: { id: pack.id } })).version).toBe(1);

    const created = await call(write, "create_note", { project: project.slug, title: "Einkauf", content: "- [ ] Brot", checklist: true });
    expect(created.isError).toBeFalsy();
    const row = await prisma.note.findFirstOrThrow({ where: { projectId: project.id, title: "Einkauf" } });
    expect(row.checklist).toBe(true);
    expect((await listTasks(owner.actor, { projectId: project.id })).some((t) => t.text === "Brot")).toBe(false);

    // Lese-Key: kein update_note.
    const read = await connect((await createApiKey(owner.actor, { name: "r", expiresAt: null, scopes: [{ projectId: project.id, access: "READ" }] })).secret);
    expect((await read.listTools()).tools.map((t) => t.name)).not.toContain("update_note");
  });

  it("Export: Merkmal im Kopf der Notiz, Kästchen in tasks.md unter „Aus Checklisten“", async () => {
    const { owner, project, pack, real } = await setup();
    await setNoteChecklist(owner.actor, pack.id, true);
    const plan = await buildExportPlan(owner.actor, { projectId: project.id }, { baseUrl: "https://brain.example.de" });
    const place = plan.places[0];
    const packNote = place.notes.find((n) => n.id === pack.id)!;
    const realNote = place.notes.find((n) => n.id === real.id)!;
    expect(noteDocument(packNote, "x")).toContain("\nchecklist: true\n");
    expect(noteDocument(realNote, "x")).not.toContain("checklist");
    const md = tasksMarkdown(place, place.tasksMd!);
    expect(md).toContain("## Offen (2)");
    expect(md).toContain("## Aus Checklisten (21)");
  });

  it("Bestand: Fälligkeit im falschen Jahr wird nachgezogen, vom Nutzer Eingetragenes bleibt", async () => {
    const { owner, project } = await setup();
    const note = await createNote(owner.actor, { projectId: project.id, title: "Projekt-Übersicht", content: "- [ ] Lieferant geklärt (16.12.)\n- [ ] Angebot bis 15.1.\n" });
    const [klaer, angebot] = await prisma.task.findMany({ where: { noteId: note.id }, orderBy: { position: "asc" } });
    // So stand es nach der alten Regel im Index (geschrieben am 18.12.2026).
    const ref = new Date("2026-12-18T10:00:00Z");
    await prisma.task.update({ where: { id: klaer.id }, data: { dueDate: new Date("2027-12-16T00:00:00Z"), dueText: "16.12.", dueRef: ref } });
    await prisma.task.update({ where: { id: angebot.id }, data: { dueDate: new Date("2027-01-15T00:00:00Z"), dueText: "bis 15.1.", dueRef: ref } });
    await prisma.calendarEntry.create({ data: { noteId: note.id, key: `task:${klaer.id}`, way: "LINK", userId: owner.user.id, title: "Lieferant", date: "2027-12-16" } });

    expect(await recheckDueDates()).toBeGreaterThanOrEqual(1);
    const k = await prisma.task.findUniqueOrThrow({ where: { id: klaer.id } });
    expect(k).toMatchObject({ dueDate: null, dueText: null, dueRef: null });
    const a = await prisma.task.findUniqueOrThrow({ where: { id: angebot.id } });
    // Ohne „@“ ist auch die richtige Frist nur noch ein Vorschlag, mit demselben Tag und Bezug.
    expect(a).toMatchObject({ dueDate: null, dueText: null, suggestText: "bis 15.1.", suggestDismissed: false });
    expect(a.suggestDate!.toISOString().slice(0, 10)).toBe("2027-01-15");
    expect(a.dueRef!.getTime()).toBe(ref.getTime());
    // Der Merker (vom Nutzer bestätigter Termin) bleibt; Notiz und Versionen unverändert.
    expect(await prisma.calendarEntry.count({ where: { noteId: note.id } })).toBe(1);
    expect((await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).version).toBe(1);
    // Zweiter Lauf: nichts mehr zu tun für diese Notiz.
    await recheckDueDates();
    expect(await prisma.task.findUniqueOrThrow({ where: { id: angebot.id } })).toMatchObject({ suggestText: "bis 15.1." });
  });
});
