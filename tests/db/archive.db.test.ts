/**
 * Archivieren (lib/access Regel 7) und Ausblenden je Person:
 * - archiviertes Projekt: JEDER Schreibweg abgelehnt — als Verwalter über
 *   die Web-Sitzung UND mit API-Key (WRITE), Lesen/Export/Mitglieder ansehen
 *   bleiben, Wiederherstellen stellt alles wieder her; Git-Push, MCP;
 * - Hintergrundarbeit ruht (Erinnerungen, Spiegel, Sicherung, KI, Abruf);
 * - Ausblenden nur für die Person, Rechte unverändert, Wirkung auf Listen.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { listVisibleProjects, listWritablePlaces, requireContentRole, type Actor } from "@/lib/access";
import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { createBookmark, deleteBookmark, moveBookmark, updateBookmark } from "@/lib/bookmarks/service";
import { refetchBookmark } from "@/lib/bookmarks/fetch";
import { runBookmarkFetch } from "@/lib/bookmarks/fetch-run";
import { recordCalendarEntry } from "@/lib/calendar/entries";
import { createFile, deleteFile, moveFile, renameFile } from "@/lib/content/files";
import { createNote, deleteNote, moveNote, restoreNoteVersion, saveNote } from "@/lib/content/notes";
import { loadNoteTree } from "@/lib/content/note-browser";
import { createDiagram, deleteDiagram, renameDiagram } from "@/lib/diagrams/service";
import { createTextDrop, importDrop } from "@/lib/drops/service";
import { AccessDeniedError, ArchivedProjectError, NotFoundError } from "@/lib/errors";
import { buildExportPlan } from "@/lib/export/service";
import { handleGitHttp } from "@/lib/git/http";
import { ensureMirrorSchedules, runMirrorSync } from "@/lib/git/mirror";
import { createRepo, deleteRepo, importRepoZip, syncMirrorNow, updateRepo } from "@/lib/git/service";
import { requestGithubBackup, saveGithubBackup } from "@/lib/github-backup/service";
import { runGithubBackup } from "@/lib/github-backup/run";
import { setPlaceLlm } from "@/lib/llm/placement";
import { requestSummaryAfterIndex, runSummaryJob } from "@/lib/llm/summary";
import { hiddenProjectIds, quietProjectIds, setProjectHidden } from "@/lib/navigation/hidden";
import { listHiddenProjects, loadSidebar, setProjectPin } from "@/lib/navigation/service";
import { createQuickNote, createQuickTask, listRecentChanges } from "@/lib/overview/service";
import { loadWritableChoices } from "@/lib/places/choices";
import { prisma } from "@/lib/prisma";
import { setProjectArchived } from "@/lib/projects/archive";
import {
  createTopic,
  deleteProject,
  deleteTopic,
  listProjectMembers,
  removeProjectMember,
  setProjectMember,
  setProjectPrivacy,
  updateProject,
  updateTopic,
} from "@/lib/projects/service";
import { resetRateLimits } from "@/lib/rate-limit";
import { loadReminderTasks } from "@/lib/reminders/tasks";
import { todayOverview } from "@/lib/reminders/today";
import { searchHits as search } from "./search-hits";
import { addTaskToList, setTaskDone } from "@/lib/tasks/service";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3721/api/mcp";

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

/** Ein Projekt mit Inhalten aller Arten, danach archiviert. */
async function archivedFixture() {
  const owner = await makeUser();
  const editor = await makeUser();
  const project = await makeProject(owner.user.id, ["alpha"]);
  const other = await makeProject(owner.user.id, ["beta"]);
  await setProjectMember(owner.actor, project.id, editor.user.id, "EDITOR");
  await setProjectMember(owner.actor, other.id, editor.user.id, "EDITOR");
  const topic = project.topics[0];
  const note = await createNote(owner.actor, { projectId: project.id, topicId: topic.id, title: "Notiz", content: "- [ ] Aufgabe 15.12.2030\nTermin am 20.12.2030\n" });
  const file = await createFile(owner.actor, { projectId: project.id, name: "a.txt", content: Buffer.from("a") });
  const link = await createBookmark(owner.actor, { projectId: project.id, url: "https://example.org/a", title: "Link", description: "" });
  const diagram = await createDiagram(owner.actor, { projectId: project.id, title: "Grafik", kind: "MERMAID", content: "flowchart TD\n  A --> B" });
  const repo = await createRepo(owner.actor, { kind: "HOSTED", projectId: project.id, name: "code" });
  const task = await prisma.task.findFirstOrThrow({ where: { noteId: note.id } });
  const key = await createApiKey(owner.actor, {
    name: "w",
    expiresAt: null,
    scopes: [
      { projectId: project.id, access: "WRITE" },
      { projectId: other.id, access: "WRITE" },
    ],
    topicCreate: true,
  });
  const keyActor = (await actorFromApiKey(key.secret))!;
  await setProjectArchived(owner.actor, project.id, true);
  return { owner, editor, project, other, topic, note, file, link, diagram, repo, task, key, keyActor };
}

describe.skipIf(!hasTestDb)("Archivieren (Regel 7)", () => {
  beforeEach(() => {
    resetMcpLimits();
    resetRateLimits();
  });

  it("Wer darf archivieren: Verwalter über Web; privat nur der Eigentümer; Audit; Kennzeichen am Projekt", async () => {
    const owner = await makeUser();
    const manager = await makeUser();
    const editor = await makeUser();
    const admin = await makeUser("ADMIN");
    const p = await makeProject(owner.user.id);
    await setProjectMember(owner.actor, p.id, manager.user.id, "MANAGER");
    await setProjectMember(owner.actor, p.id, editor.user.id, "EDITOR");
    await expect(setProjectArchived(editor.actor, p.id, true)).rejects.toBeInstanceOf(AccessDeniedError);
    const key = await createApiKey(owner.actor, { name: "k", expiresAt: null, scopes: [{ projectId: p.id, access: "WRITE" }] });
    await expect(setProjectArchived((await actorFromApiKey(key.secret))!, p.id, true)).rejects.toBeInstanceOf(AccessDeniedError);
    expect(await setProjectArchived(manager.actor, p.id, true)).toEqual({ changed: true });
    expect(await setProjectArchived(manager.actor, p.id, true)).toEqual({ changed: false });
    const row = await prisma.project.findUniqueOrThrow({ where: { id: p.id } });
    expect(row.archivedAt).not.toBeNull();
    expect(row.archivedById).toBe(manager.user.id);
    expect(await prisma.auditLog.count({ where: { action: "project.archive", projectId: p.id } })).toBe(1);
    // Admin in nicht privatem Projekt: darf wiederherstellen.
    expect(await setProjectArchived(admin.actor, p.id, false)).toEqual({ changed: true });
    expect(await prisma.auditLog.count({ where: { action: "project.restore", projectId: p.id } })).toBe(1);

    // Privat: nur der Eigentümer — kein Manager, kein Admin.
    const priv = await makeProject(owner.user.id);
    await prisma.project.update({ where: { id: priv.id }, data: { isPrivate: true } });
    await setProjectMember(owner.actor, priv.id, manager.user.id, "MANAGER");
    await expect(setProjectArchived(manager.actor, priv.id, true)).rejects.toThrow(/Eigentümer/);
    await expect(setProjectArchived(admin.actor, priv.id, true)).rejects.toBeInstanceOf(NotFoundError);
    expect((await setProjectArchived(owner.actor, priv.id, true)).changed).toBe(true);
  });

  it("Jeder Schreibweg abgelehnt — als Verwalter (Web) UND mit API-Key (WRITE)", async () => {
    const f = await archivedFixture();
    const place = { projectId: f.project.id, topicId: f.topic.id };
    // Je Schreibweg ein Aufruf; jeder Akteur muss ArchivedProjectError bekommen.
    const ways: Array<[string, (a: Actor) => Promise<unknown>]> = [
      ["Notiz anlegen", (a) => createNote(a, { ...place, title: "x", content: "x" })],
      ["Notiz ändern", (a) => saveNote(a, f.note.id, { title: "x", content: "y", baseVersion: 1 })],
      ["Notiz löschen", (a) => deleteNote(a, f.note.id)],
      ["Notiz-Version wiederherstellen", (a) => restoreNoteVersion(a, f.note.id, 1)],
      ["Aufgabe abhaken", (a) => setTaskDone(a, f.task.id, true)],
      ["„+ Eintrag“ in einer Liste", (a) => addTaskToList(a, { noteId: f.note.id, listLine: 1, anchor: "- [ ] Aufgabe 15.12.2030", text: "neu" })],
      ["Datei anlegen", (a) => createFile(a, { projectId: f.project.id, name: "b.txt", content: Buffer.from("b") })],
      ["Datei umbenennen", (a) => renameFile(a, f.file.id, "c.txt")],
      ["Datei löschen", (a) => deleteFile(a, f.file.id)],
      ["Link anlegen", (a) => createBookmark(a, { projectId: f.project.id, url: "https://example.org/b", title: "", description: "" })],
      ["Link ändern", (a) => updateBookmark(a, f.link.id, { title: "neu", baseVersion: 1 })],
      ["Link löschen", (a) => deleteBookmark(a, f.link.id)],
      ["Link neu abrufen", (a) => refetchBookmark(a, f.link.id)],
      ["Grafik anlegen", (a) => createDiagram(a, { projectId: f.project.id, title: "g", kind: "MERMAID", content: "flowchart TD\n  A" })],
      ["Grafik umbenennen", (a) => renameDiagram(a, f.diagram.id, "neu")],
      ["Grafik löschen", (a) => deleteDiagram(a, f.diagram.id)],
      ["Repo anlegen", (a) => createRepo(a, { kind: "HOSTED", projectId: f.project.id, name: "neu" })],
      ["Repo ändern", (a) => updateRepo(a, f.repo.id, { name: "neu" })],
      ["Repo löschen", (a) => deleteRepo(a, f.repo.id)],
      ["ZIP-Import (neues Repo)", (a) => importRepoZip(a, { projectId: f.project.id, name: "zip", fileName: "a.zip" }, Buffer.from("PK"))],
      ["Spiegel abholen", (a) => syncMirrorNow(a, f.repo.id)],
      ["Verschieben heraus", (a) => moveNote(a, f.note.id, { projectId: f.other.id, topicId: null })],
      ["Verschieben im Projekt", (a) => moveNote(a, f.note.id, { topicId: null })],
      ["Datei verschieben heraus", (a) => moveFile(a, f.file.id, { projectId: f.other.id, topicId: null, folder: "" })],
      ["Link verschieben heraus", (a) => moveBookmark(a, f.link.id, { projectId: f.other.id, topicId: null })],
      ["Schnellnotiz hinein", (a) => createQuickNote(a, { target: f.project.id, content: "x" })],
      ["Aufgabe über die Schnelleingabe", (a) => createQuickTask(a, { target: f.project.id, text: "x" })],
      ["Kalender eintragen", (a) => recordCalendarEntry(a, { noteId: f.note.id, key: "text:0123456789abcdef", way: "LINK", event: { title: "T", date: "2030-12-20", allDay: true } })],
      ["Sicherung auslösen", (a) => requestGithubBackup(a, { projectId: f.project.id })],
    ];
    for (const actor of [f.owner.actor, f.keyActor]) {
      for (const [label, fn] of ways) {
        const err = await fn(actor).then(
          () => null,
          (e: unknown) => e,
        );
        expect(err, `${label} (${actor.kind}) muss scheitern`).toBeInstanceOf(ArchivedProjectError);
        expect((err as Error).message).toBe("Dieses Projekt ist archiviert und schreibgeschützt.");
      }
    }
    // Verschieben HINEIN: aus einem aktiven Projekt in das archivierte.
    const elsewhere = await createNote(f.owner.actor, { projectId: f.other.id, title: "dort", content: "x" });
    for (const actor of [f.owner.actor, f.keyActor]) {
      await expect(moveNote(actor, elsewhere.id, { projectId: f.project.id, topicId: null })).rejects.toBeInstanceOf(ArchivedProjectError);
    }
    // Transfer-Übernahme hinein (nur Web-Sitzung).
    const drop = await createTextDrop(f.owner.actor, { text: "Hallo" });
    await expect(importDrop(f.owner.actor, drop.id, { projectId: f.project.id })).rejects.toBeInstanceOf(ArchivedProjectError);

    // Verwaltung: ändern gesperrt (Web-Sitzung des Eigentümers).
    const manage: Array<[string, () => Promise<unknown>]> = [
      ["Projekt bearbeiten", () => updateProject(f.owner.actor, f.project.id, { name: "neu" })],
      ["Privat schalten", () => setProjectPrivacy(f.owner.actor, f.project.id, true)],
      ["Topic anlegen", () => createTopic(f.owner.actor, f.project.id, { name: "neu" })],
      ["Topic ändern", () => updateTopic(f.owner.actor, f.topic.id, { name: "neu" })],
      ["Topic löschen", () => deleteTopic(f.owner.actor, f.topic.id)],
      ["Mitglied ändern", () => setProjectMember(f.owner.actor, f.project.id, f.editor.user.id, "VIEWER")],
      ["Mitglied entfernen", () => removeProjectMember(f.owner.actor, f.project.id, f.editor.user.id)],
      ["KI-Zuweisung", () => setPlaceLlm(f.owner.actor, { projectId: f.project.id }, { mode: "none", answers: false, summaries: false })],
      ["Sicherung einrichten", () => saveGithubBackup(f.owner.actor, { projectId: f.project.id }, { repo: "a/b", branch: "main", token: "ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" })],
      ["Topic per Key", () => createTopic(f.keyActor, f.project.id, { name: "neu" })],
    ];
    for (const [label, fn] of manage) {
      const err = await fn().then(
        () => null,
        (e: unknown) => e,
      );
      expect(err, `${label} muss scheitern`).toBeInstanceOf(ArchivedProjectError);
    }
    // Nichts hat sich geändert.
    expect((await prisma.note.findUniqueOrThrow({ where: { id: f.note.id } })).version).toBe(1);
    expect(await prisma.note.count({ where: { projectId: f.project.id } })).toBe(1);
    expect(await prisma.topic.count({ where: { projectId: f.project.id } })).toBe(1);
  });

  it("Erlaubt bleiben: lesen, suchen, exportieren, Mitglieder ansehen, anheften, ausblenden; Schreibziele ohne das Projekt", async () => {
    const f = await archivedFixture();
    for (const actor of [f.owner.actor, f.editor.actor, f.keyActor]) {
      expect(await requireContentRole(actor, { projectId: f.project.id, topicId: f.topic.id }, "VIEWER")).toBe("VIEWER");
      expect((await listWritablePlaces(actor)).some((p) => p.id === f.project.id)).toBe(false);
    }
    const plan = await buildExportPlan(f.owner.actor, { projectId: f.project.id, topicId: null }, { now: new Date() });
    expect(plan).toBeTruthy();
    expect((await listProjectMembers(f.owner.actor, f.project.id)).length).toBe(1);
    await setProjectPin(f.editor.actor, f.project.id, true);
    await setProjectHidden(f.editor.actor, f.project.id, true);
    const view = (await listVisibleProjects(f.owner.actor)).find((v) => v.project.id === f.project.id)!;
    expect(view.archived).toBe(true);
    expect(view.canManage).toBe(true);
    expect(view.canChange).toBe(false);
    expect(view.canArchive).toBe(true);
    const deps = { embedQuery: async () => new Array(384).fill(0) as number[] };
    // Suche: ausgeschlossen nur mit Filter.
    await prisma.chunk.create({ data: { sourceType: "NOTE", sourceId: f.note.id, projectId: f.project.id, topicId: f.topic.id, position: 0, content: "archivwort" } });
    expect((await search(f.owner.actor, { query: "archivwort" }, deps)).length).toBe(1);
    expect((await search(f.owner.actor, { query: "archivwort", excludeProjectIds: [f.project.id] }, deps)).length).toBe(0);
    // Ortswahl: nie als Ziel.
    expect((await loadWritableChoices(f.owner.actor, "colon")).some((p) => p.id === f.project.id)).toBe(false);
  });

  it("Wiederherstellen stellt alles wieder her; Löschen bleibt im Archiv möglich", async () => {
    const f = await archivedFixture();
    await setProjectArchived(f.owner.actor, f.project.id, false);
    for (const actor of [f.owner.actor, f.keyActor]) {
      await createNote(actor, { projectId: f.project.id, topicId: f.topic.id, title: "wieder", content: "x" });
    }
    await setTaskDone(f.owner.actor, f.task.id, true);
    await createTopic(f.owner.actor, f.project.id, { name: "Neu" });
    expect((await listWritablePlaces(f.owner.actor)).some((p) => p.id === f.project.id)).toBe(true);

    await setProjectArchived(f.owner.actor, f.project.id, true);
    await deleteProject(f.owner.actor, f.project.id);
    expect(await prisma.project.count({ where: { id: f.project.id } })).toBe(0);
  });

  it("MCP: list_projects kennzeichnet, Schreibwerkzeuge liefern [ARCHIVED], Lesen geht", async () => {
    const f = await archivedFixture();
    const client = await connect(f.key.secret);
    const list = await call(client, "list_projects", {});
    const data = list.structuredContent as { projects: Array<{ id: string; archived: boolean; access: string; topics: Array<{ access: string }> }> };
    const p = data.projects.find((x) => x.id === f.project.id)!;
    expect(p.archived).toBe(true);
    expect(p.access).toBe("read");
    expect(p.topics.every((t) => t.access === "read")).toBe(true);
    expect(data.projects.find((x) => x.id === f.other.id)!.archived).toBe(false);
    expect(list.text).toContain("ARCHIVED");

    expect((await call(client, "get_note", { note_id: f.note.id })).isError).toBeFalsy();
    const writes: Array<[string, Record<string, unknown>]> = [
      ["create_note", { project: f.project.slug, title: "x", content: "x" }],
      ["update_note", { note_id: f.note.id, base_version: 1, append: "x" }],
      ["create_task", { project: f.project.slug, text: "x" }],
      ["set_task_done", { task_id: f.task.id, done: true }],
      ["set_task_remark", { task_id: f.task.id, content: "x", base_version: 0 }],
      ["set_task_link", { task_id: f.task.id, project: f.other.slug, linked: true }],
      ["upload_file", { project: f.project.slug, name: "x.txt", text: "x" }],
      ["request_file_upload", { project: f.project.slug, name: "y.pdf" }],
      ["create_link", { project: f.project.slug, url: "https://example.org/c" }],
      ["create_diagram", { project: f.project.slug, title: "d", content: "flowchart TD\n  A" }],
      ["move_item", { type: "note", id: f.note.id, target_project: f.other.slug }],
      ["create_topic", { project: f.project.slug, name: "neu" }],
    ];
    for (const [name, args] of writes) {
      const res = await call(client, name, args);
      expect(res.isError, name).toBe(true);
      expect(res.text, name).toContain("[ARCHIVED]");
    }
    // Hinein verschieben: ebenfalls [ARCHIVED].
    const n = await createNote(f.owner.actor, { projectId: f.other.id, title: "dort", content: "x" });
    const into = await call(client, "move_item", { type: "note", id: n.id, target_project: f.project.slug });
    expect(into.text).toContain("[ARCHIVED]");
  });

  describe("Git-Push über HTTP", () => {
    let server: Server;
    let base = "";
    const work = mkdtempSync(path.join(tmpdir(), "db-archiv-git-"));
    const home = path.join(work, "home");
    mkdirSync(home, { recursive: true });
    writeFileSync(path.join(home, ".gitconfig"), "[user]\n\tname = Test\n\temail = test@example.invalid\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n");
    const env = {
      PATH: process.env.PATH,
      Path: process.env.Path,
      SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      HOME: home,
      USERPROFILE: home,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: path.join(home, ".gitconfig"),
      GIT_TERMINAL_PROMPT: "0",
      GCM_INTERACTIVE: "never",
    } as unknown as NodeJS.ProcessEnv;
    const gitSync = (args: string[], cwd: string) => {
      const r = spawnSync("git", args, { cwd, env, encoding: "utf8" });
      if (r.status !== 0) throw new Error(r.stderr);
    };
    const gitAsync = (args: string[], cwd: string): Promise<{ status: number | null; stderr: string }> =>
      new Promise((resolve, reject) => {
        const child = spawn("git", args, { cwd, env });
        let stderr = "";
        child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
        child.stdout.resume();
        child.on("error", reject);
        child.on("close", (status) => resolve({ status, stderr }));
      });

    beforeAll(async () => {
      server = createServer((req, res) => {
        Promise.resolve(handleGitHttp(req, res)).catch(() => {
          if (!res.headersSent) res.statusCode = 500;
          res.end();
        });
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(async () => {
      await new Promise<void>((r) => server.close(() => r()));
    });

    it("Klonen geht, Push wird mit klarer Meldung abgelehnt; nach Wiederherstellen geht er", async () => {
      const owner = await makeUser();
      const project = await makeProject(owner.user.id);
      const repo = await createRepo(owner.actor, { kind: "HOSTED", projectId: project.id, name: "push" });
      const key = await createApiKey(owner.actor, { name: "w", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
      const url = `${base.replace("http://", `http://x:${key.secret}@`)}/git/${project.slug}/${repo.slug}.git`;
      const dir = path.join(work, "clone");
      expect((await gitAsync(["clone", "-q", url, dir], work)).status).toBe(0);
      writeFileSync(path.join(dir, "a.txt"), "a\n");
      gitSync(["add", "-A"], dir);
      gitSync(["commit", "-q", "-m", "a"], dir);

      await setProjectArchived(owner.actor, project.id, true);
      const denied = await gitAsync(["push", "-q", "origin", "main"], dir);
      expect(denied.status).not.toBe(0);
      expect(denied.stderr).toMatch(/archiviert und schreibgeschützt/);
      // Klonen bleibt erlaubt.
      expect((await gitAsync(["clone", "-q", url, path.join(work, "clone2")], work)).status).toBe(0);

      await setProjectArchived(owner.actor, project.id, false);
      expect((await gitAsync(["push", "-q", "origin", "main"], dir)).status).toBe(0);
    });
  });

  it("Hintergrundarbeit ruht: Erinnerungen, Heute, Spiegel, Sicherung, KI, Link-Abruf, Termine", async () => {
    const f = await archivedFixture();
    const now = new Date("2030-12-15T08:00:00Z");
    // Erinnerungen und „Heute“: keine Aufgaben aus dem archivierten Projekt.
    expect((await loadReminderTasks(f.owner.actor, now)).some((t) => t.projectId === f.project.id)).toBe(false);
    const today = await todayOverview(f.owner.actor, now);
    expect([...today.today, ...today.overdue].some((t) => t.projectId === f.project.id)).toBe(false);
    expect((await quietProjectIds(f.owner.user.id)).has(f.project.id)).toBe(true);

    // Spiegel: eingereihter Lauf endet ohne Abruf; keine neue Planung.
    const mirror = await prisma.repo.create({
      data: { projectId: f.project.id, slug: "spiegel", name: "Spiegel", kind: "MIRROR", remoteUrl: "https://example.org/x.git", syncIntervalMinutes: 15 },
    });
    expect(await runMirrorSync(mirror.id)).toEqual({ result: "skipped" });
    await ensureMirrorSchedules([mirror.id]);
    expect(await prisma.job.count({ where: { type: "git.mirror.sync", payload: { path: ["repoId"], equals: mirror.id }, status: "PENDING" } })).toBe(0);

    // Sicherung: eingereihter Lauf endet ohne Push und ohne Fehler am Ziel.
    const target = await prisma.githubBackupTarget.create({
      data: { placeKey: `project:${f.project.id}`, projectId: f.project.id, repoOwner: "a", repoName: "b", tokenEnc: "x", configuredById: f.owner.user.id, lastSkipped: [] },
    });
    expect(await runGithubBackup(target.id)).toEqual({ result: "skipped" });
    expect((await prisma.githubBackupTarget.findUniqueOrThrow({ where: { id: target.id } })).lastError).toBeNull();

    // KI-Kurzfassung: Job endet als „archived“, nach Indexierung wird keiner eingestellt.
    expect(await runSummaryJob({ sourceType: "NOTE", sourceId: f.note.id })).toBe("archived");
    expect(await requestSummaryAfterIndex("NOTE", f.note.id)).toBe(false);

    // Link-Abruf: eingereihter Job ruft nichts ab.
    expect(await runBookmarkFetch(f.link.id, { attempts: 0, maxAttempts: 3 })).toBe("skipped");

    // Terminvorschläge: keine neuen im Archiv.
    const { noteDateSuggestions } = await import("@/lib/calendar/suggest");
    expect(await noteDateSuggestions(f.owner.actor, f.note.id, { now })).toEqual([]);
  });
});

describe.skipIf(!hasTestDb)("Ausblenden je Person", () => {
  it("nur für die Person; Rechte unverändert; Wirkung auf Leiste, Listen, Heute, Neues; Anheften löst", async () => {
    const anna = await makeUser();
    const ben = await makeUser();
    const project = await makeProject(anna.user.id, ["t"]);
    await setProjectMember(anna.actor, project.id, ben.user.id, "EDITOR");
    await createNote(anna.actor, { projectId: project.id, title: "Liste", content: "- [ ] Rasen 15.12.2030\n" });
    await setProjectPin(anna.actor, project.id, true);

    await setProjectHidden(anna.actor, project.id, true);
    expect((await hiddenProjectIds(anna.user.id)).has(project.id)).toBe(true);
    expect((await hiddenProjectIds(ben.user.id)).has(project.id)).toBe(false);
    // Anheften gelöst, Rechte unverändert.
    expect(await prisma.projectPin.count({ where: { userId: anna.user.id, projectId: project.id } })).toBe(0);
    expect(await requireContentRole(anna.actor, { projectId: project.id }, "EDITOR")).toBe("MANAGER");

    const sideAnna = (await loadSidebar(anna.actor)).find((p) => p.id === project.id)!;
    expect(sideAnna.hidden).toBe(true);
    expect(sideAnna.pinned).toBe(false);
    const sideBen = (await loadSidebar(ben.actor)).find((p) => p.id === project.id)!;
    expect(sideBen.hidden).toBe(false);

    // Neues: Ben ändert etwas — Anna bekommt keinen Punkt, solange ausgeblendet.
    await createNote(ben.actor, { projectId: project.id, title: "Neu von Ben", content: "x" });
    expect((await loadSidebar(anna.actor)).find((p) => p.id === project.id)!.hasNew).toBe(false);

    // Listen: Zuletzt geändert (über alle Orte) ohne, am Ort selbst mit.
    expect((await listRecentChanges(anna.actor, { limit: 50 })).some((r) => r.projectId === project.id)).toBe(false);
    expect((await listRecentChanges(anna.actor, { limit: 50, place: { projectId: project.id } })).length).toBeGreaterThan(0);
    expect((await listRecentChanges(ben.actor, { limit: 50 })).some((r) => r.projectId === project.id)).toBe(true);

    // Heute und Erinnerungen: nicht für Anna, weiter für Ben (Mitarbeit).
    const now = new Date("2030-12-15T08:00:00Z");
    expect((await todayOverview(anna.actor, now)).today.some((t) => t.projectId === project.id)).toBe(false);
    expect((await loadReminderTasks(anna.actor, now)).some((t) => t.projectId === project.id)).toBe(false);

    // Notizen-Baum: dabei, aber gekennzeichnet; Einstellungen listen es.
    expect((await loadNoteTree(anna.actor)).find((p) => p.id === project.id)?.hidden).toBe(true);
    expect((await listHiddenProjects(anna.actor)).map((p) => p.id)).toContain(project.id);

    // Ortswahl: gekennzeichnet (hinter „Alle zeigen“).
    expect((await loadWritableChoices(anna.actor, "colon")).find((p) => p.id === project.id)?.hidden).toBe(true);

    // Einblenden bzw. Anheften blendet wieder ein.
    await setProjectPin(anna.actor, project.id, true);
    expect((await hiddenProjectIds(anna.user.id)).has(project.id)).toBe(false);
    await setProjectHidden(anna.actor, project.id, true);
    await setProjectHidden(anna.actor, project.id, false);
    expect((await loadSidebar(anna.actor)).find((p) => p.id === project.id)!.hidden).toBe(false);

    // Unsichtbares lässt sich nicht ausblenden.
    const stranger = await makeUser();
    await expect(setProjectHidden(stranger.actor, project.id, true)).rejects.toBeInstanceOf(NotFoundError);
  });
});
