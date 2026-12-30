/**
 * „Gibt es nicht“ und „kein Leserecht“ sind nicht zu unterscheiden (Issue #186):
 * gleicher Status und gleicher Text über alle Wege, die eine Id annehmen —
 * Route-Handler, Dienste (Seiten und Server Actions geben deren Fehler
 * weiter) und MCP. Neue Wege mit Id gehören in die Tabelle unten.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { Actor } from "@/lib/access/types";

const h = vi.hoisted(() => ({ actor: null as unknown }));
vi.mock("@/lib/auth/session", async (orig) => ({ ...(await orig<typeof import("@/lib/auth/session")>()), requireActor: async () => h.actor }));

import { GET as dropContent } from "@/app/api/drops/[dropId]/content/route";
import { GET as exportGet } from "@/app/api/export/route";
import { GET as fileContent } from "@/app/api/files/[fileId]/content/route";
import { DELETE as fileDelete, PUT as filePut } from "@/app/api/files/[fileId]/route";
import { GET as filePreview } from "@/app/api/files/[fileId]/vorschau/route";
import { GET as diagramGet } from "@/app/api/grafiken/[diagramId]/route";
import { GET as diagramVersions } from "@/app/api/grafiken/[diagramId]/versionen/route";
import { GET as diagramPreview } from "@/app/api/grafiken/[diagramId]/vorschau/route";
import { PUT as notePut } from "@/app/api/notizen/[noteId]/route";
import { GET as repoRaw } from "@/app/api/repos/[repoId]/raw/route";
import { requireTopicArchiver, requireTopicManager } from "@/lib/access";
import { createApiKey } from "@/lib/auth/api-keys";
import { refetchBookmark } from "@/lib/bookmarks/fetch";
import { createBookmark, deleteBookmark, getBookmark, moveBookmark } from "@/lib/bookmarks/service";
import { getBookmarkTranscript } from "@/lib/bookmarks/transcript";
import { clearCalendarEntry } from "@/lib/calendar/entries";
import { CALENDAR_ENABLED_KEY } from "@/lib/calendar/google/config";
import { insertGoogleEvent, insertGoogleEventForSource } from "@/lib/calendar/google/service";
import { clearSourceCalendarEntry } from "@/lib/calendar/source-entries";
import { setEntryArchived } from "@/lib/content/archive";
import { createFile, getFile, moveFile, openFileContent } from "@/lib/content/files";
import { createNote, deleteNote, getNote, getNoteVersion, listNoteVersions, moveNote, setNoteChecklist } from "@/lib/content/notes";
import { createDiagram, deleteDiagram, getDiagram, getDiagramVersion, moveDiagram } from "@/lib/diagrams/service";
import { createTextDrop } from "@/lib/drops/service";
import { getPushTarget } from "@/lib/git/push-mirror-service";
import { listRepoTokens } from "@/lib/git/repo-tokens";
import { commitRepoFiles, createRepo, getRepo, getRepoBySlug, getRepoCommit, getRepoFile, getRepoLog, getRepoTree, moveRepo } from "@/lib/git/service";
import { getSourceInsight } from "@/lib/insights/view";
import { getAiSuggestions } from "@/lib/llm/suggest";
import { getSourceSummary } from "@/lib/llm/summary";
import { readFileWithAi } from "@/lib/llm/vision";
import { retryOcr } from "@/lib/ocr/run";
import { mailRef } from "@/lib/mail/folders";
import { importMail } from "@/lib/mail/import";
import { MAIL_INBOX_ENABLED_KEY } from "@/lib/mail/settings";
import { prisma } from "@/lib/prisma";
import { deleteTopic, setProjectMember, setTopicMember, updateTopic } from "@/lib/projects/service";
import { getIndexStatus } from "@/lib/rag/indexing";
import { findSimilar } from "@/lib/rag/similar";
import { getMyResurface } from "@/lib/resurface/service";
import { publicShareTarget } from "@/lib/shares/service";
import { getSourceTags } from "@/lib/tags/service";
import { resolveDueSuggestions } from "@/lib/tasks/due-suggestions";
import { listOrphanPlaceLinks, setTaskPlaceLink } from "@/lib/tasks/place-links";
import { deleteOrphanRemark, getTaskDetail, listOrphanRemarks, saveTaskRemark } from "@/lib/tasks/remarks";
import { addTaskToList, setTaskDone } from "@/lib/tasks/service";
import { cancelTranscription, getTranscriptView } from "@/lib/transcription/service";
import { handleMcpPost } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const BASE = "http://localhost:3000";
const UNKNOWN = "gibtesnicht";
type Ids = Record<"note" | "file" | "link" | "diagram" | "repo" | "task" | "remark" | "topic" | "project", string>;
type Answer = { status: unknown; text: string };

/** Fehler eines Dienstes: Status und Text — genau das geben Actions und Routen nach außen. */
async function failure(p: Promise<unknown>): Promise<Answer> {
  try {
    await p;
  } catch (err) {
    return { status: (err as { status?: number }).status, text: (err as Error).message };
  }
  return { status: "kein Fehler", text: "" };
}

type Handler<P> = (req: Request, ctx: { params: Promise<P> }) => Promise<Response>;
async function respond<P>(actor: Actor, handler: Handler<P>, params: P, init: RequestInit = {}, query = ""): Promise<Answer> {
  h.actor = actor;
  const res = await handler(new Request(`${BASE}/x${query}`, { ...init, headers: { origin: BASE, host: "localhost:3000", ...init.headers } }), { params: Promise.resolve(params) });
  return { status: res.status, text: JSON.stringify([await res.text(), [...res.headers]]) };
}

const json = (body: unknown): RequestInit => ({ method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Weg → Aufruf; `id` ist die verborgene oder eine unbekannte Id der genannten Art. */
const WAYS: Array<[keyof Ids, string, (actor: Actor, id: string, ids: Ids) => Promise<Answer>]> = [
  ["file", "GET /api/files/<id>/content", (a, fileId) => respond(a, fileContent, { fileId })],
  ["file", "GET /api/files/<id>/content?version=9", (a, fileId) => respond(a, fileContent, { fileId }, {}, "?version=9")],
  ["file", "GET /api/files/<id>/vorschau", (a, fileId) => respond(a, filePreview, { fileId })],
  ["file", "PUT /api/files/<id>", (a, fileId) => respond(a, filePut, { fileId }, { method: "PUT", body: "x" })],
  ["file", "DELETE /api/files/<id>", (a, fileId) => respond(a, fileDelete, { fileId }, { method: "DELETE" })],
  ["diagram", "GET /api/grafiken/<id>", (a, diagramId) => respond(a, diagramGet, { diagramId })],
  ["diagram", "GET /api/grafiken/<id>/versionen", (a, diagramId) => respond(a, diagramVersions, { diagramId })],
  ["diagram", "GET /api/grafiken/<id>/vorschau", (a, diagramId) => respond(a, diagramPreview, { diagramId })],
  ["note", "PUT /api/notizen/<id>", (a, noteId) => respond(a, notePut, { noteId }, json({ content: "y", baseVersion: 1 }))],
  ["repo", "GET /api/repos/<id>/raw", (a, repoId) => respond(a, repoRaw, { repoId }, {}, "?path=a.txt")],
  ["project", "GET /api/export?projectId", (a, id) => respond(a, exportGet as Handler<unknown>, {}, {}, `?projectId=${id}`)],
  ["topic", "GET /api/export?topicId", (a, id, ids) => respond(a, exportGet as Handler<unknown>, {}, {}, `?projectId=${ids.project}&topicId=${id}`)],

  ["file", "getFile", (a, id) => failure(getFile(a, id))],
  ["file", "openFileContent", (a, id) => failure(openFileContent(a, id))],
  ["file", "getTranscriptView", (a, id) => failure(getTranscriptView(a, id))],
  ["file", "cancelTranscription", (a, id) => failure(cancelTranscription(a, id))],
  ["file", "retryOcr", (a, id) => failure(retryOcr(a, id))],
  ["file", "readFileWithAi", (a, id) => failure(readFileWithAi(a, id))],
  ["file", "clearSourceCalendarEntry", (a, id) => failure(clearSourceCalendarEntry(a, "FILE", id, `text:${"a".repeat(16)}`))],
  ["note", "getNote", (a, id) => failure(getNote(a, id))],
  ["note", "listNoteVersions", (a, id) => failure(listNoteVersions(a, id))],
  ["note", "getNoteVersion", (a, id) => failure(getNoteVersion(a, id, 1))],
  ["note", "setNoteChecklist", (a, id) => failure(setNoteChecklist(a, id, true))],
  ["note", "deleteNote", (a, id) => failure(deleteNote(a, id))],
  ["note", "setEntryArchived (Notiz)", (a, id) => failure(setEntryArchived(a, "note", id, true))],
  ["note", "clearCalendarEntry", (a, id) => failure(clearCalendarEntry(a, id, `text:${"a".repeat(16)}`))],
  ["note", "addTaskToList", (a, id) => failure(addTaskToList(a, { noteId: id, listLine: 1, anchor: "x", text: "neu" }))],
  ["note", "listOrphanRemarks", (a, id) => failure(listOrphanRemarks(a, id))],
  ["note", "listOrphanPlaceLinks", (a, id) => failure(listOrphanPlaceLinks(a, id))],
  ["note", "getSourceTags", (a, id) => failure(getSourceTags(a, "NOTE", id))],
  ["note", "getMyResurface", (a, id) => failure(getMyResurface(a, "NOTE", id))],
  ["note", "getIndexStatus", (a, id) => failure(getIndexStatus(a, "NOTE", id))],
  ["note", "getSourceSummary", (a, id) => failure(getSourceSummary(a, "NOTE", id))],
  ["file", "getSourceInsight", (a, id) => failure(getSourceInsight(a, "FILE", id))],
  ["note", "getAiSuggestions", (a, id) => failure(getAiSuggestions(a, "NOTE", id))],
  ["note", "findSimilar", (a, id) => failure(findSimilar(a, { type: "NOTE", id }))],
  ["note", "publicShareTarget", (a, id) => failure(publicShareTarget(a, "NOTE", id))],
  ["link", "getBookmark", (a, id) => failure(getBookmark(a, id))],
  ["link", "deleteBookmark", (a, id) => failure(deleteBookmark(a, id))],
  ["link", "refetchBookmark", (a, id) => failure(refetchBookmark(a, id))],
  ["link", "getBookmarkTranscript", (a, id) => failure(getBookmarkTranscript(a, id))],
  ["link", "setEntryArchived (Link)", (a, id) => failure(setEntryArchived(a, "link", id, true))],
  ["diagram", "getDiagram", (a, id) => failure(getDiagram(a, id))],
  ["diagram", "getDiagramVersion", (a, id) => failure(getDiagramVersion(a, id, 1))],
  ["diagram", "deleteDiagram", (a, id) => failure(deleteDiagram(a, id))],
  ["repo", "getRepo", (a, id) => failure(getRepo(a, id))],
  ["repo", "getRepoTree", (a, id) => failure(getRepoTree(a, id))],
  ["repo", "getRepoFile", (a, id) => failure(getRepoFile(a, id, { path: "a.txt" }))],
  ["repo", "getRepoLog", (a, id) => failure(getRepoLog(a, id))],
  ["repo", "getRepoCommit", (a, id) => failure(getRepoCommit(a, id, "HEAD"))],
  ["repo", "commitRepoFiles", (a, id) => failure(commitRepoFiles(a, id, { message: "m", files: [{ path: "a.txt", content: "x" }] }))],
  ["repo", "getPushTarget", (a, id) => failure(getPushTarget(a, id))],
  ["repo", "listRepoTokens", (a, id) => failure(listRepoTokens(a, id))],
  ["task", "getTaskDetail", (a, id) => failure(getTaskDetail(a, id))],
  ["task", "setTaskDone", (a, id) => failure(setTaskDone(a, id, true))],
  ["task", "saveTaskRemark", (a, id) => failure(saveTaskRemark(a, id, { content: "x", baseVersion: 0 }))],
  ["task", "setTaskPlaceLink", (a, id, ids) => failure(setTaskPlaceLink(a, id, { projectId: ids.project, topicId: null }, true))],
  ["task", "resolveDueSuggestions", (a, id) => failure(resolveDueSuggestions(a, "dismiss", [{ taskId: id, date: "2030-01-01" }]))],
  ["remark", "deleteOrphanRemark", (a, id) => failure(deleteOrphanRemark(a, id))],
  ["topic", "requireTopicManager", (a, id) => failure(requireTopicManager(a, id))],
  ["topic", "requireTopicArchiver", (a, id) => failure(requireTopicArchiver(a, id))],
  ["topic", "updateTopic", (a, id) => failure(updateTopic(a, id, { name: "neu" }))],
  ["topic", "deleteTopic", (a, id) => failure(deleteTopic(a, id))],
];

describe.skipIf(!hasTestDb)("Unbekannt und unsichtbar antworten gleich", () => {
  let ids: Ids;
  let owner: Actor;
  let repoSlug: string;
  /** Sieht nichts. */
  let stranger: Awaited<ReturnType<typeof makeUser>>;
  /** Bearbeitet das Projekt, aber nicht das verborgene Topic — hier läge ein 403 oder 400 nahe. */
  let editor: Awaited<ReturnType<typeof makeUser>>;

  beforeAll(async () => {
    const o = await makeUser();
    owner = o.actor;
    [stranger, editor] = [await makeUser(), await makeUser()];
    const project = await makeProject(o.user.id, ["geheim"]);
    const place = { projectId: project.id, topicId: project.topics[0].id };
    await setProjectMember(owner, project.id, editor.user.id, "EDITOR");
    await setTopicMember(owner, place.topicId, editor.user.id, "NONE");
    const note = await createNote(owner, { ...place, title: "Geheim", content: "- [ ] Aufgabe" });
    const task = await prisma.task.findFirstOrThrow({ where: { noteId: note.id } });
    const remark = await prisma.taskRemark.create({ data: { noteId: note.id, taskText: "weg", content: "x", createdById: o.user.id, updatedById: o.user.id } });
    const repo = await createRepo(owner, { kind: "HOSTED", ...place, name: "Geheim" });
    repoSlug = repo.slug;
    ids = {
      note: note.id,
      task: task.id,
      remark: remark.id,
      repo: repo.id,
      file: (await createFile(owner, { ...place, name: "a.html", content: Buffer.from("<p>x</p>") })).id,
      link: (await createBookmark(owner, { ...place, url: "https://example.org/", title: "x" })).id,
      diagram: (await createDiagram(owner, { ...place, title: "x", kind: "MERMAID", content: "graph TD; A-->B" })).id,
      topic: place.topicId,
      project: project.id,
    };
  });

  it.each(WAYS)("%s: %s", async (kind, _name, run) => {
    // Der Bearbeiter sieht das Projekt selbst; dort gibt es nichts Verborgenes zu vergleichen.
    for (const who of kind === "project" ? [stranger] : [stranger, editor]) {
      const hidden = await run(who.actor, ids[kind], ids);
      expect(hidden.status).toBe(404);
      expect(hidden).toEqual(await run(who.actor, UNKNOWN, ids));
    }
  });

  it("Repo über den Kurznamen, Transfer-Eintrag einer anderen Person", async () => {
    for (const { actor } of [stranger, editor]) expect(await failure(getRepoBySlug(actor, ids.project, repoSlug))).toEqual(await failure(getRepoBySlug(actor, ids.project, UNKNOWN)));
    const drop = await createTextDrop(owner, { text: "privat" });
    const foreign = await respond(stranger.actor, dropContent, { dropId: drop.id });
    expect(foreign.status).toBe(404);
    expect(foreign).toEqual(await respond(stranger.actor, dropContent, { dropId: UNKNOWN }));
  });

  it("Verschieben im selben Projekt: verborgenes, fremdes und unbekanntes Ziel-Topic", async () => {
    const place = { projectId: ids.project, topicId: null };
    const foreign = (await makeProject((await makeUser()).user.id, ["fremd"])).topics[0].id;
    const a = editor.actor;
    const note = await createNote(a, { ...place, title: "x", content: "" });
    const file = await createFile(a, { ...place, name: "x.txt", content: Buffer.from("x") });
    const link = await createBookmark(a, { ...place, url: "https://example.org/x", title: "x" });
    const diagram = await createDiagram(a, { ...place, title: "x", kind: "MERMAID", content: "graph TD; A-->B" });
    const repo = await createRepo(a, { kind: "HOSTED", ...place, name: "x" });
    const moves: Array<(topicId: string) => Promise<unknown>> = [
      (topicId) => moveNote(a, note.id, { topicId }),
      (topicId) => moveFile(a, file.id, { topicId }),
      (topicId) => moveBookmark(a, link.id, { topicId }),
      (topicId) => moveDiagram(a, diagram.id, { topicId }),
      (topicId) => moveRepo(a, repo.id, { topicId }),
    ];
    for (const move of moves) {
      const hidden = await failure(move(ids.topic));
      expect(hidden.status).toBe(404);
      expect(await failure(move(UNKNOWN))).toEqual(hidden);
      expect(await failure(move(foreign))).toEqual(hidden);
    }
  });

  describe("Wege hinter einem instanzweiten Schalter", () => {
    const enable = (key: string) => prisma.instanceSetting.upsert({ where: { key }, create: { key, value: true }, update: { value: true } });
    afterEach(async () => {
      vi.unstubAllEnvs();
      await prisma.instanceSetting.deleteMany({ where: { key: { in: [MAIL_INBOX_ENABLED_KEY, CALENDAR_ENABLED_KEY] } } });
    });

    /** Verborgen wie unbekannt; `reached` ist die Meldung, die erst hinter der Rechteprüfung kommt (Gegenprobe mit dem Eigentümer). */
    async function expectSame(run: (actor: Actor, id: string) => Promise<unknown>, id: string, reached: string) {
      for (const { actor } of [stranger, editor]) {
        const hidden = await failure(run(actor, id));
        expect(hidden.status).toBe(404);
        expect(hidden).toEqual(await failure(run(actor, UNKNOWN)));
      }
      expect((await failure(run(owner, id))).text).toContain(reached);
    }

    it("Mail an bestehende Notiz anhängen", async () => {
      await enable(MAIL_INBOX_ENABLED_KEY);
      const ref = mailRef("postfach", "Brain", "1", 1);
      await expectSame((a, noteId) => importMail(a, { ref, mode: "append", noteId }), ids.note, "Dieses Postfach gibt es nicht.");
    });

    it("Google-Termin aus Notiz, Datei und Link eintragen", async () => {
      await enable(CALENDAR_ENABLED_KEY);
      // Schaltet Weg 2 frei; angerufen wird dort nichts, vorher fehlt der Zielkalender.
      vi.stubEnv("GOOGLE_CALENDAR_TEST_BASE_URL", "http://127.0.0.1:9");
      const entry = { key: `text:${"a".repeat(16)}`, event: { title: "Termin", date: "2030-01-01", allDay: true } };
      const reached = "kein Zielkalender gewählt";
      await expectSame((a, noteId) => insertGoogleEvent(a, { noteId, ...entry }), ids.note, reached);
      await expectSame((a, sourceId) => insertGoogleEventForSource(a, { sourceType: "FILE", sourceId, ...entry }), ids.file, reached);
      await expectSame((a, sourceId) => insertGoogleEventForSource(a, { sourceType: "BOOKMARK", sourceId, ...entry }), ids.link, reached);
    });
  });

  it("wer lesen darf, erfährt weiter, was fehlt; wer das Topic sieht, bekommt 403", async () => {
    expect(await failure(openFileContent(owner, ids.file, { version: 9 }))).toEqual({ status: 404, text: "Version nicht gefunden." });
    expect(await failure(getNoteVersion(owner, ids.note, 9))).toEqual({ status: 404, text: "Version nicht gefunden." });
    expect(await failure(getDiagramVersion(owner, ids.diagram, 9))).toEqual({ status: 404, text: "Version nicht gefunden." });
    const viewer = await makeUser();
    await setProjectMember(owner, ids.project, viewer.user.id, "VIEWER");
    expect((await failure(deleteTopic(viewer.actor, ids.topic))).status).toBe(403);
  });

  it("wer das Projekt verwaltet, löscht auch ein für ihn verborgenes Topic", async () => {
    const o = await makeUser();
    const manager = await makeUser();
    const project = await makeProject(o.user.id, ["zu"]);
    await setProjectMember(o.actor, project.id, manager.user.id, "MANAGER");
    await setTopicMember(o.actor, project.topics[0].id, manager.user.id, "NONE");
    await deleteTopic(manager.actor, project.topics[0].id);
    expect(await prisma.topic.count({ where: { projectId: project.id } })).toBe(0);
  });

  it("MCP-Lesewerkzeuge", async () => {
    const { secret } = await createApiKey(editor.actor, { name: "x", expiresAt: new Date(Date.now() + 86_400_000), scopes: [{ projectId: ids.project, access: "WRITE" }] });
    const client = new Client({ name: "vitest", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${BASE}/api/mcp`), {
        fetch: (input, init) => handleMcpPost(new Request(input, init)),
        requestInit: { headers: { Authorization: `Bearer ${secret}` } },
      }),
    );
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
      return { isError: res.isError, content: res.content, data: res.structuredContent };
    };
    const tools: Array<[string, keyof Ids, (id: string) => Record<string, unknown>]> = [
      ["get_note", "note", (note_id) => ({ note_id })],
      ["list_note_versions", "note", (note_id) => ({ note_id })],
      ["get_file", "file", (file_id) => ({ file_id })],
      ["get_link", "link", (link_id) => ({ link_id })],
      ["get_diagram", "diagram", (diagram_id) => ({ diagram_id })],
      ["list_diagram_versions", "diagram", (diagram_id) => ({ diagram_id })],
      ["get_repo_tree", "repo", (repo_id) => ({ repo_id })],
      ["get_repo_file", "repo", (repo_id) => ({ repo_id, path: "a.txt" })],
      ["get_repo_log", "repo", (repo_id) => ({ repo_id })],
      ["get_repo_commit", "repo", (repo_id) => ({ repo_id, commit: "HEAD" })],
      ["get_abap_packages", "repo", (repo_id) => ({ repo_id })],
      ["list_tasks", "task", (task_id) => ({ task_id })],
      ["similar_items", "note", (id) => ({ type: "note", id })],
    ];
    for (const [name, kind, args] of tools) {
      const hidden = await call(name, args(ids[kind]));
      expect(hidden.isError, name).toBe(true);
      expect(JSON.stringify(hidden.content), name).toContain("[NOT_FOUND]");
      expect(hidden, name).toEqual(await call(name, args(UNKNOWN)));
    }
  });
});
