/**
 * Verknüpfungen von Aufgaben mit Projekten und Topics
 * (docs/komponenten/aufgaben.md#verknüpfte-projekte) gegen die
 * Testdatenbank: setzen/lösen ohne Notizversion, Rechte an Aufgabe und Ziel,
 * „nicht freigegeben“ ohne jede Auskunft, Rückverweis, Archiv, Abgleich der
 * Notiz, Verschieben, Löschen, MCP.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { beforeEach, describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access/types";
import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { createNote, deleteNote, getNote, moveNote, saveNote, updateNote } from "@/lib/content/notes";
import { AccessDeniedError, ArchivedEntryError, ArchivedProjectError, ArchivedTopicError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { loadLinkChoices } from "@/lib/places/choices";
import { prisma } from "@/lib/prisma";
import { setTopicMember } from "@/lib/projects/service";
import {
  assignOrphanPlaceLinks,
  deleteOrphanPlaceLinks,
  getTaskPlaceLinks,
  listOrphanPlaceLinks,
  listPlaceLinksOfTasks,
  listTasksLinkedTo,
  setTaskPlaceLink,
} from "@/lib/tasks/place-links";
import { assignOrphanRemark, getTaskDetail, listOrphanRemarks, saveTaskRemark } from "@/lib/tasks/remarks";
import { listTasks } from "@/lib/tasks/service";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

async function fixture(content = "- [ ] Zaun streichen\n- [ ] Heizung entlüften\n") {
  const { user, actor } = await makeUser();
  const project = await makeProject(user.id);
  const target = await makeProject(user.id, ["beete"]);
  const note = await createNote(actor, { projectId: project.id, title: "Ideen", content });
  const tasks = await tasksOf(actor, note.id);
  return { user, actor, project, target, topic: target.topics[0], note, tasks };
}

const tasksOf = async (actor: Actor, noteId: string) => (await listTasks(actor, { noteId, status: "all" })).sort((a, b) => a.line - b.line);
const links = (noteId: string) => prisma.taskPlaceLink.findMany({ where: { noteId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const whole = (projectId: string) => ({ projectId, topicId: null });

async function member(projectId: string, role: "VIEWER" | "EDITOR") {
  const m = await makeUser();
  await prisma.projectMember.create({ data: { projectId, userId: m.user.id, role } });
  return m;
}

async function keyOf(actor: Actor, scopes: Parameters<typeof createApiKey>[1]["scopes"]) {
  const { secret } = await createApiKey(actor, { name: "k", expiresAt: null, scopes });
  return { secret, actor: (await actorFromApiKey(secret))! };
}

describe.skipIf(!hasTestDb)("Verknüpfte Projekte an Aufgaben", () => {
  it("verknüpfen und lösen: Projekt und Topic, je Ziel einmal, ohne Notizversion, mit Audit", async () => {
    const { actor, target, topic, note, tasks } = await fixture();
    const id = tasks[0].id;
    expect(await getTaskPlaceLinks(actor, id)).toEqual({ places: [], notShared: 0 });
    expect(await setTaskPlaceLink(actor, id, whole(target.id), true)).toEqual({ changed: true, noteId: note.id });
    expect(await setTaskPlaceLink(actor, id, whole(target.id), true)).toMatchObject({ changed: false });
    const inTopic = { projectId: target.id, topicId: topic.id };
    // Gleichzeitig: genau eine Verknüpfung, kein Fehler.
    const both = await Promise.all([1, 2].map(() => setTaskPlaceLink(actor, id, inTopic, true)));
    expect(both.map((r) => r.changed).sort()).toEqual([false, true]);
    const got = await getTaskPlaceLinks(actor, id);
    expect(got).toMatchObject({
      notShared: 0,
      places: [
        { projectId: target.id, topicId: null, projectName: target.name, topicName: null, href: `/projekte/${target.slug}` },
        { projectId: target.id, topicId: topic.id, topicName: "beete", href: `/projekte/${target.slug}/topics/beete` },
      ],
    });
    // Die Datenbank selbst lässt keine zweite zu.
    await expect(prisma.taskPlaceLink.create({ data: { noteId: note.id, taskId: id, taskText: "x", projectId: target.id } })).rejects.toThrow();
    // Wahl des Ziels: verknüpfte fehlen.
    expect((await loadLinkChoices(actor, got.places)).map((p) => p.id)).not.toContain(target.id);

    expect(await setTaskPlaceLink(actor, id, whole(target.id), false)).toMatchObject({ changed: true });
    expect(await setTaskPlaceLink(actor, id, whole(target.id), false)).toMatchObject({ changed: false });
    expect((await getTaskPlaceLinks(actor, id)).places.map((p) => p.topicId)).toEqual([topic.id]);

    expect(await getNote(actor, note.id)).toMatchObject({ version: 1, content: note.content, updatedAt: note.updatedAt });
    const log = await prisma.auditLog.findMany({ where: { entityType: "TaskPlaceLink", projectId: note.projectId }, orderBy: { createdAt: "asc" } });
    expect(log.map((l) => l.action)).toEqual(["task.link", "task.link", "task.unlink"]);
    expect(log[0].details).toMatchObject({ noteId: note.id, taskId: id, targetProjectId: target.id, targetTopicId: null });
  });

  it("ungültiges Ziel und unbekannte Aufgabe", async () => {
    const { actor, project, topic, tasks } = await fixture();
    await expect(setTaskPlaceLink(actor, tasks[0].id, whole("gibt-es-nicht"), true)).rejects.toBeInstanceOf(NotFoundError);
    // Topic eines anderen Projekts.
    await expect(setTaskPlaceLink(actor, tasks[0].id, { projectId: project.id, topicId: topic.id }, true)).rejects.toBeInstanceOf(NotFoundError);
    await expect(setTaskPlaceLink(actor, "gibt-es-nicht", whole(project.id), true)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("Rechte an der Aufgabe: VIEWER liest nur, Fremde sehen nichts; am Ziel genügt Leserecht", async () => {
    const { actor, project, target, note, tasks } = await fixture();
    const id = tasks[0].id;
    await setTaskPlaceLink(actor, id, whole(target.id), true);
    const viewer = await member(project.id, "VIEWER");
    await prisma.projectMember.create({ data: { projectId: target.id, userId: viewer.user.id, role: "VIEWER" } });
    expect((await getTaskPlaceLinks(viewer.actor, id)).places).toHaveLength(1);
    for (const linked of [true, false]) await expect(setTaskPlaceLink(viewer.actor, id, whole(target.id), linked)).rejects.toBeInstanceOf(AccessDeniedError);
    const stranger = await makeUser();
    expect(await getTaskPlaceLinks(stranger.actor, id)).toEqual({ places: [], notShared: 0 });
    await expect(setTaskPlaceLink(stranger.actor, id, whole(target.id), true)).rejects.toBeInstanceOf(NotFoundError);
    await expect(listOrphanPlaceLinks(stranger.actor, note.id)).rejects.toBeInstanceOf(NotFoundError);

    const editor = await member(project.id, "EDITOR");
    await prisma.projectMember.create({ data: { projectId: target.id, userId: editor.user.id, role: "VIEWER" } });
    expect(await setTaskPlaceLink(editor.actor, id, whole(target.id), false)).toMatchObject({ changed: true });
    expect(await setTaskPlaceLink(editor.actor, id, whole(target.id), true)).toMatchObject({ changed: true });
  });

  it("nicht freigegeben: weder Name noch Id, Farbe, Symbol oder Adresse des Ziels — auch nicht für Admins", async () => {
    const { actor, project, topic, target, tasks } = await fixture();
    const id = tasks[0].id;
    // Ohne gespeicherte Farbe leitet die App sie aus der (zufälligen) Projekt-Id ab: Auch ein lesbarer Ort
    // wäre dann in einem von zehn Fällen „pink“. Feste Farbe, damit „pink“ nur beim verborgenen Ziel steht.
    await prisma.project.updateMany({ where: { id: { in: [project.id, target.id] } }, data: { color: "blau" } });
    const secret = await prisma.project.update({ where: { id: (await makeProject(project.ownerId, ["versteck"])).id }, data: { isPrivate: true, name: "Überraschungsfest", color: "pink", icon: "stern" }, include: { topics: true } });
    await setTaskPlaceLink(actor, id, whole(secret.id), true);
    await setTaskPlaceLink(actor, id, { projectId: secret.id, topicId: secret.topics[0].id }, true);
    await setTaskPlaceLink(actor, id, { projectId: target.id, topicId: topic.id }, true);

    const admin = await makeUser("ADMIN");
    const editor = await member(project.id, "EDITOR");
    for (const [who, readable] of [[admin.actor, 1], [editor.actor, 0]] as const) {
      const seen = await getTaskPlaceLinks(who, id);
      expect(Object.keys(seen).sort()).toEqual(["notShared", "places"]);
      expect(seen.places).toHaveLength(readable);
      expect(seen.notShared).toBe(3 - readable);
      const raw = JSON.stringify([seen, await getTaskDetail(who, id), [...(await listPlaceLinksOfTasks(who, [id]))]]);
      // Farbe und Symbol als ganzer Wert (mit Anführungszeichen): Vier Buchstaben kämen sonst auch in einer Id vor.
      for (const leak of [secret.id, secret.name, secret.slug, secret.topics[0].id, "versteck", '"pink"', '"stern"']) expect(raw).not.toContain(leak);
      expect((await loadLinkChoices(who, [])).map((p) => p.id)).not.toContain(secret.id);
      // Setzen und Lösen antwortet wie bei einem Ziel, das es nicht gibt.
      const unknown = await setTaskPlaceLink(who, id, whole("gibt-es-nicht"), false).catch((e: Error) => e);
      for (const linked of [true, false]) {
        const err = await setTaskPlaceLink(who, id, whole(secret.id), linked).catch((e: Error) => e);
        expect(err).toBeInstanceOf(NotFoundError);
        expect((err as Error).message).toBe((unknown as Error).message);
      }
      expect(await listTasksLinkedTo(who, whole(secret.id))).toEqual({ items: [], total: 0 });
    }
    expect(await links(tasks[0].noteId)).toHaveLength(3);
  });

  it("nur einzelne Topics lesbar: das Projekt selbst ist nicht freigegeben und nicht wählbar", async () => {
    const { actor, project, target, topic, tasks } = await fixture();
    await setTaskPlaceLink(actor, tasks[0].id, whole(target.id), true);
    await setTaskPlaceLink(actor, tasks[0].id, { projectId: target.id, topicId: topic.id }, true);
    const editor = await member(project.id, "EDITOR");
    await setTopicMember(actor, topic.id, editor.user.id, "VIEWER");
    expect(await getTaskPlaceLinks(editor.actor, tasks[0].id)).toMatchObject({ notShared: 1, places: [{ topicId: topic.id }] });
    expect((await loadLinkChoices(editor.actor, [])).find((p) => p.id === target.id)).toMatchObject({ direct: null, topics: [{ id: topic.id }] });
    await expect(setTaskPlaceLink(editor.actor, tasks[0].id, whole(target.id), false)).rejects.toBeInstanceOf(NotFoundError);
    // Umgekehrt: Topic-Rolle NONE im sonst lesbaren Projekt.
    const other = await member(target.id, "VIEWER");
    await prisma.projectMember.create({ data: { projectId: project.id, userId: other.user.id, role: "VIEWER" } });
    await setTopicMember(actor, topic.id, other.user.id, "NONE");
    expect(await getTaskPlaceLinks(other.actor, tasks[0].id)).toMatchObject({ notShared: 1, places: [{ topicId: null }] });
  });

  it("Rückverweis: genau dieser Ort, nur lesbare Aufgaben, sonst kein Wort; offene zuerst", async () => {
    const { user, actor, target, topic, note, tasks } = await fixture();
    const hiddenProject = await prisma.project.update({ where: { id: (await makeProject(user.id)).id }, data: { isPrivate: true } });
    const hiddenNote = await createNote(actor, { projectId: hiddenProject.id, title: "Privat", content: "- [ ] Heimliches" });
    const [hiddenTask] = await tasksOf(actor, hiddenNote.id);
    await updateNote(actor, note.id, { content: "- [x] Zaun streichen\n- [ ] Heizung entlüften\n" });
    for (const t of [...tasks, hiddenTask]) await setTaskPlaceLink(actor, t.id, whole(target.id), true);
    await setTaskPlaceLink(actor, tasks[0].id, { projectId: target.id, topicId: topic.id }, true);

    const own = await listTasksLinkedTo(actor, whole(target.id));
    expect(own.total).toBe(3);
    expect(own.items.at(-1)).toMatchObject({ text: "Zaun streichen", done: true, canEdit: true, lock: null });
    expect((await listTasksLinkedTo(actor, { projectId: target.id, topicId: topic.id })).items.map((t) => t.text)).toEqual(["Zaun streichen"]);
    expect((await listTasksLinkedTo(actor, whole(target.id), 1)).items).toHaveLength(1);

    const admin = await listTasksLinkedTo((await makeUser("ADMIN")).actor, whole(target.id));
    expect(admin.total).toBe(2);
    expect(JSON.stringify(admin)).not.toMatch(new RegExp(`Heimliches|${hiddenTask.id}|${hiddenProject.id}`));

    const viewer = await member(target.id, "VIEWER");
    expect(await listTasksLinkedTo(viewer.actor, whole(target.id))).toEqual({ items: [], total: 0 });
    await prisma.projectMember.create({ data: { projectId: note.projectId, userId: viewer.user.id, role: "VIEWER" } });
    expect((await listTasksLinkedTo(viewer.actor, whole(target.id))).items).toMatchObject([{ canEdit: false, lock: "readonly" }, { canEdit: false, lock: "readonly" }]);
    expect(await listTasksLinkedTo((await makeUser()).actor, whole(target.id))).toEqual({ items: [], total: 0 });
  });

  it("Archiv: am Ort der Aufgabe gesperrt, ein archiviertes Ziel bleibt verknüpfbar", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["t"]);
    const target = await makeProject(user.id);
    const topicId = project.topics[0].id;
    const note = await createNote(actor, { projectId: project.id, topicId, title: "A", content: "- [ ] eins\n- [ ] völlig anderes Thema" });
    const [eins, zwei] = await tasksOf(actor, note.id);
    await setTaskPlaceLink(actor, eins.id, whole(target.id), true);
    await setTaskPlaceLink(actor, zwei.id, whole(target.id), true);
    await updateNote(actor, note.id, { content: "- [ ] eins" });
    const at = new Date();
    const cases: Array<[(archivedAt: Date | null) => Promise<unknown>, new () => Error]> = [
      [(archivedAt) => prisma.note.update({ where: { id: note.id }, data: { archivedAt } }), ArchivedEntryError],
      [(archivedAt) => prisma.topic.update({ where: { id: topicId }, data: { archivedAt } }), ArchivedTopicError],
      [(archivedAt) => prisma.project.update({ where: { id: project.id }, data: { archivedAt } }), ArchivedProjectError],
    ];
    for (const [archive, error] of cases) {
      await archive(at);
      expect((await getTaskPlaceLinks(actor, eins.id)).places).toHaveLength(1);
      expect((await listTasksLinkedTo(actor, whole(target.id))).items).toMatchObject([{ canEdit: false, lock: "archived" }]);
      await expect(setTaskPlaceLink(actor, eins.id, whole(target.id), false)).rejects.toBeInstanceOf(error);
      await expect(assignOrphanPlaceLinks(actor, note.id, "völlig anderes Thema", eins.id)).rejects.toBeInstanceOf(error);
      await expect(deleteOrphanPlaceLinks(actor, note.id, "völlig anderes Thema")).rejects.toBeInstanceOf(error);
      await archive(null);
    }
    await prisma.project.update({ where: { id: target.id }, data: { archivedAt: at } });
    expect(await getTaskPlaceLinks(actor, eins.id)).toMatchObject({ places: [{ archived: true }] });
    await setTaskPlaceLink(actor, eins.id, whole(target.id), false);
    expect(await setTaskPlaceLink(actor, eins.id, whole(target.id), true)).toMatchObject({ changed: true });
  });

  it("Abgleich: bleibt beim Umstellen, verwaist beim Löschen, kommt mit der Zeile zurück", async () => {
    const { actor, target, topic, note, tasks } = await fixture();
    const id = tasks[0].id;
    await setTaskPlaceLink(actor, id, whole(target.id), true);
    await setTaskPlaceLink(actor, id, { projectId: target.id, topicId: topic.id }, true);
    await updateNote(actor, note.id, { content: "- [ ] Heizung entlüften\n- [x] Zaun hinten streichen\n" });
    expect((await links(note.id)).map((l) => [l.taskId, l.taskText])).toEqual([[id, "Zaun hinten streichen"], [id, "Zaun hinten streichen"]]);

    await saveNote(actor, note.id, { content: "- [ ] Heizung entlüften\n", autosave: true });
    expect(await listOrphanPlaceLinks(actor, note.id)).toMatchObject([{ taskText: "Zaun hinten streichen", notShared: 0, places: [{ topicId: null }, { topicId: topic.id }] }]);
    expect(await listTasksLinkedTo(actor, whole(target.id))).toEqual({ items: [], total: 0 });

    await saveNote(actor, note.id, { content: "- [ ] Heizung entlüften\n- [ ] zaun  hinten streichen\n", autosave: true });
    expect(await listOrphanPlaceLinks(actor, note.id)).toEqual([]);
    const back = (await tasksOf(actor, note.id))[1];
    expect(back.id).not.toBe(id);
    expect((await getTaskPlaceLinks(actor, back.id)).places).toHaveLength(2);
    expect(await prisma.auditLog.count({ where: { action: "task.link_assign", details: { path: ["automatic"], equals: true }, projectId: note.projectId } })).toBe(2);
  });

  it("mehrere verschwundene Zeilen mit gleichem Wortlaut: jede zurückkehrende bekommt ihren eigenen Satz", async () => {
    const { actor, target, topic, note, tasks } = await fixture("- [ ] Gießen\n- [ ] Gießen\n- [ ] Heizung entlüften\n");
    const beds = { projectId: target.id, topicId: topic.id };
    await setTaskPlaceLink(actor, tasks[0].id, whole(target.id), true);
    await setTaskPlaceLink(actor, tasks[1].id, beds, true);
    // Dasselbe Ziel an beiden: Früher fiel eine davon beim Wiederanhängen weg.
    await setTaskPlaceLink(actor, tasks[1].id, whole(target.id), true);
    const targetsOf = async (taskId: string) => (await getTaskPlaceLinks(actor, taskId)).places.map((p) => p.topicId);
    for (let round = 0; round < 2; round++) {
      await updateNote(actor, note.id, { content: "- [ ] Heizung entlüften\n" });
      expect(await listOrphanPlaceLinks(actor, note.id)).toMatchObject([{ taskText: "Gießen", places: [{ topicId: null }, { topicId: topic.id }] }]);
      await updateNote(actor, note.id, { content: "- [ ] Gießen\n- [ ] Gießen\n- [ ] Heizung entlüften\n" });
      const [first, second] = await tasksOf(actor, note.id);
      expect(await targetsOf(first.id)).toEqual([null]);
      expect(await targetsOf(second.id)).toEqual([null, topic.id]);
    }
    // Kommt nur eine zurück, wartet der andere Satz weiter in der Notiz.
    await updateNote(actor, note.id, { content: "- [ ] Heizung entlüften\n" });
    await updateNote(actor, note.id, { content: "- [ ] Heizung entlüften\n- [ ] Gießen\n" });
    expect(await targetsOf((await tasksOf(actor, note.id))[1].id)).toEqual([null]);
    expect(await listOrphanPlaceLinks(actor, note.id)).toMatchObject([{ taskText: "Gießen", places: [{ topicId: null }, { topicId: topic.id }] }]);
  });

  it("verwaiste zuordnen (ohne Doppelte, auch nicht freigegebene) und löschen (nur lesbare)", async () => {
    const { user, actor, project, target, note, tasks } = await fixture();
    const secret = await prisma.project.update({ where: { id: (await makeProject(user.id)).id }, data: { isPrivate: true } });
    const editor = await member(project.id, "EDITOR");
    await prisma.projectMember.create({ data: { projectId: target.id, userId: editor.user.id, role: "VIEWER" } });
    for (const p of [target, secret]) await setTaskPlaceLink(actor, tasks[0].id, whole(p.id), true);
    await setTaskPlaceLink(actor, tasks[1].id, whole(target.id), true);
    await updateNote(actor, note.id, { content: "- [ ] Heizung entlüften\n" });
    const foreign = await createNote(actor, { projectId: project.id, title: "Andere", content: "- [ ] fremd" });
    const [fremd] = await tasksOf(actor, foreign.id);

    const [group] = await listOrphanPlaceLinks(editor.actor, note.id);
    expect(group).toMatchObject({ taskText: "Zaun streichen", notShared: 1, places: [{ projectId: target.id }] });
    expect(JSON.stringify(group)).not.toContain(secret.id);
    await expect(assignOrphanPlaceLinks(actor, note.id, "Zaun streichen", fremd.id)).rejects.toBeInstanceOf(ValidationError);
    await expect(assignOrphanPlaceLinks(actor, note.id, "gibt es nicht", tasks[1].id)).rejects.toBeInstanceOf(ConflictError);

    // Löschen lässt stehen, was die Person nicht lesen darf.
    await deleteOrphanPlaceLinks(editor.actor, note.id, "Zaun streichen");
    expect((await links(note.id)).filter((l) => l.taskId === null).map((l) => l.projectId)).toEqual([secret.id]);
    await prisma.taskPlaceLink.create({ data: { noteId: note.id, taskText: "Zaun streichen", projectId: target.id } });
    await assignOrphanPlaceLinks(editor.actor, note.id, "Zaun streichen", tasks[1].id);
    expect(await listOrphanPlaceLinks(actor, note.id)).toEqual([]);
    expect((await getTaskPlaceLinks(actor, tasks[1].id)).places.map((p) => p.projectId).sort()).toEqual([target.id, secret.id].sort());
  });

  it("wer eine verwaiste Anmerkung zuordnet, nimmt die Verknüpfungen derselben Zeile mit", async () => {
    const { actor, target, note, tasks } = await fixture();
    await saveTaskRemark(actor, tasks[0].id, { content: "zum Zaun", baseVersion: 0 });
    await setTaskPlaceLink(actor, tasks[0].id, whole(target.id), true);
    await updateNote(actor, note.id, { content: "- [ ] Heizung entlüften\n" });
    const [orphan] = await listOrphanRemarks(actor, note.id);
    await assignOrphanRemark(actor, orphan.id, tasks[1].id);
    expect(await listOrphanPlaceLinks(actor, note.id)).toEqual([]);
    expect((await getTaskPlaceLinks(actor, tasks[1].id)).places).toHaveLength(1);
  });

  it("Verschieben nimmt mit; gelöschtes Ziel, gelöschte Notiz räumen auf", async () => {
    const { user, actor, target, topic, note, tasks } = await fixture();
    const other = await makeProject(user.id);
    await setTaskPlaceLink(actor, tasks[0].id, whole(target.id), true);
    await setTaskPlaceLink(actor, tasks[0].id, { projectId: target.id, topicId: topic.id }, true);
    await moveNote(actor, note.id, { projectId: other.id, topicId: null });
    expect((await getTaskPlaceLinks(actor, tasks[0].id)).places).toHaveLength(2);
    expect((await listTasksLinkedTo(actor, whole(target.id))).items).toMatchObject([{ projectId: other.id }]);
    await prisma.topic.delete({ where: { id: topic.id } });
    expect(await getTaskPlaceLinks(actor, tasks[0].id)).toMatchObject({ notShared: 0, places: [{ topicId: null }] });
    await prisma.project.delete({ where: { id: target.id } });
    expect(await getTaskPlaceLinks(actor, tasks[0].id)).toEqual({ places: [], notShared: 0 });
    await setTaskPlaceLink(actor, tasks[0].id, whole(other.id), true);
    await deleteNote(actor, note.id);
    expect(await links(note.id)).toEqual([]);
  });

  describe("API-Key und MCP", () => {
    beforeEach(() => resetMcpLimits());

    async function connect(secret: string) {
      const client = new Client({ name: "test", version: "1" });
      await client.connect(
        new StreamableHTTPClientTransport(new URL("http://test.invalid/api/mcp"), {
          fetch: async (url, init) => handleMcpPost(new Request(url, init as RequestInit)),
          requestInit: { headers: { Authorization: `Bearer ${secret}` } },
        }),
      );
      return async (name: string, args: Record<string, unknown>) => {
        const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
        return { ...res, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") };
      };
    }
    type Listed = { tasks: Array<{ id: string; linkedPlaces: Array<Record<string, unknown>>; linkedNotShared: number }> };

    it("Scopes: Schreiben an der Aufgabe und Lesen am Ziel, beides muss der Key haben", async () => {
      const { actor, project, target, topic, tasks } = await fixture();
      const id = tasks[0].id;
      const goal = { projectId: target.id, topicId: topic.id };
      const readOnly = await keyOf(actor, [{ projectId: project.id, access: "READ" }, { projectId: target.id, access: "WRITE" }]);
      await expect(setTaskPlaceLink(readOnly.actor, id, goal, true)).rejects.toBeInstanceOf(AccessDeniedError);
      const noTarget = await keyOf(actor, [{ projectId: project.id, access: "WRITE" }]);
      await expect(setTaskPlaceLink(noTarget.actor, id, goal, true)).rejects.toBeInstanceOf(NotFoundError);
      const topicOnly = await keyOf(actor, [{ topicId: topic.id, access: "WRITE" }]);
      await expect(setTaskPlaceLink(topicOnly.actor, id, goal, true)).rejects.toBeInstanceOf(NotFoundError);
      const right = await keyOf(actor, [{ projectId: project.id, access: "WRITE" }, { topicId: topic.id, access: "READ" }]);
      await expect(setTaskPlaceLink(right.actor, id, whole(target.id), true)).rejects.toBeInstanceOf(NotFoundError);
      expect(await setTaskPlaceLink(right.actor, id, goal, true)).toMatchObject({ changed: true });
      expect(await getTaskPlaceLinks(noTarget.actor, id)).toEqual({ places: [], notShared: 1 });
    });

    it("set_task_link setzt und löst, list_tasks nennt Ziele; außerhalb des Scopes nur „not shared“", async () => {
      const { actor, project, target, topic, tasks } = await fixture();
      const id = tasks[0].id;
      const full = await connect((await keyOf(actor, [{ projectId: project.id, access: "WRITE" }, { projectId: target.id, access: "READ" }])).secret);
      const set = await full("set_task_link", { task_id: id, project: target.slug, topic: "beete", linked: true });
      expect(set.isError).toBeFalsy();
      expect(set.structuredContent).toMatchObject({ changed: true, linked: true, projectId: target.id, topicId: topic.id });
      expect((await full("set_task_link", { task_id: id, project: target.id, topic: topic.id, linked: true })).text).toContain("No change");
      for (const args of [{ task_id: id }, { project: project.slug }]) {
        const res = await full("list_tasks", args);
        expect(res.text).toContain(`linked: ${target.name} › beete (project ${target.id}, topic ${topic.id})`);
        const row = (res.structuredContent as Listed).tasks.find((t) => t.id === id)!;
        expect(row).toMatchObject({ linkedNotShared: 0, linkedPlaces: [{ projectId: target.id, topicId: topic.id, name: `${target.name} › beete` }] });
      }

      const narrow = await connect((await keyOf(actor, [{ projectId: project.id, access: "WRITE" }])).secret);
      for (const args of [{ task_id: id }, { project: project.slug }]) {
        const res = await narrow("list_tasks", args);
        expect(res.text).toContain("linked: 1 not shared");
        expect((res.structuredContent as Listed).tasks.find((t) => t.id === id)).toMatchObject({ linkedPlaces: [], linkedNotShared: 1 });
        const raw = JSON.stringify(res);
        for (const leak of [target.id, target.slug, topic.id, "beete"]) expect(raw).not.toContain(leak);
      }
      expect((await narrow("set_task_link", { task_id: id, project: target.id, linked: false })).text).toContain("[NOT_FOUND]");

      expect((await full("set_task_link", { task_id: id, project: target.slug, topic: "beete", linked: false })).isError).toBeFalsy();
      expect((await getTaskPlaceLinks(actor, id)).places).toEqual([]);
      const read = await connect((await keyOf(actor, [{ projectId: project.id, access: "READ" }])).secret);
      expect((await read("set_task_link", { task_id: id, project: project.slug, linked: true })).isError).toBe(true);
    });
  });
});
