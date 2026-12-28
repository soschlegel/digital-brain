/**
 * Teilarchiv (lib/access Regel 7a/7b): einzelne Topics, Notizen und Links
 * archivieren. Je Nebenweg ein Nachweis:
 * - wer darf archivieren/wiederherstellen (Topic: Verwalter über Web; Eintrag:
 *   EDITOR, auch per Key), Vorrang des übergeordneten Archivs, AuditLog;
 * - archiviertes Topic: jeder Schreibweg abgelehnt (Eigentümer, Admin,
 *   Editor, API-Key), Lesen geht, Verschieben hinein/heraus, Schnellnotiz,
 *   Schnelleingang, Ortswahl, Topic-Verwaltung;
 * - archivierte Notiz/Link: Schreibwege abgelehnt, Lesen und eigene
 *   Wiedervorlage gehen;
 * - Listen, Zähler, Aufgaben, Erinnerungen, Übersicht, Schnellwechsler,
 *   Seitenleiste, Eingang, Suche, MCP, Export, Sammelaktion, Hintergrundjobs;
 * - Wiederherstellen stellt alles wieder her; kein Durchsickern von Titeln.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import path from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import { listVisibleProjects, listWritablePlaces, type Actor } from "@/lib/access";
import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { refetchBookmark } from "@/lib/bookmarks/fetch";
import { runBookmarkFetch } from "@/lib/bookmarks/fetch-run";
import { countArchivedBookmarks, createBookmark, deleteBookmark, getBookmark, pageBookmarks, moveBookmark, updateBookmark } from "@/lib/bookmarks/service";
import { recordCalendarEntry } from "@/lib/calendar/entries";
import { getCaptureInbox, setCaptureInbox } from "@/lib/capture/settings";
import { archiveMany, setEntryArchived } from "@/lib/content/archive";
import { createFile, renameFile } from "@/lib/content/files";
import { moveMany } from "@/lib/content/move-many";
import { buildNoteTree, countReadableNotes } from "@/lib/content/note-browser";
import { countArchivedNotes, createNote, deleteNote, getNote, pageNotes, listNotesAtPlaces, moveNote, saveNote, setNoteChecklist } from "@/lib/content/notes";
import { placeCounts } from "@/lib/content/place-counts";
import { createDiagram } from "@/lib/diagrams/service";
import { AccessDeniedError, ArchivedEntryError, ArchivedProjectError, ArchivedTopicError, NotFoundError } from "@/lib/errors";
import { noteDocument, linksJson } from "@/lib/export/documents";
import { buildExportPlan } from "@/lib/export/service";
import { ensureMirrorSchedules, runMirrorSync } from "@/lib/git/mirror";
import { createRepo } from "@/lib/git/service";
import { runGithubBackup } from "@/lib/github-backup/run";
import { listInbox } from "@/lib/inbox/service";
import { runInsightAnalyze } from "@/lib/insights/backfill";
import { runSummaryJob } from "@/lib/llm/summary";
import { runVisionJob } from "@/lib/llm/vision";
import { quickSwitchSearch } from "@/lib/navigation/quick-switch";
import { loadSidebar } from "@/lib/navigation/service";
import { requestOcr, runOcrJob } from "@/lib/ocr/run";
import { OCR_ENABLED_KEY, resetOcrAvailability } from "@/lib/ocr/settings";
import { createQuickNote, listRecentChanges, targetValue } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";
import { setProjectArchived, setTopicArchived } from "@/lib/projects/archive";
import { deleteTopic, setProjectMember, setTopicMember, updateTopic } from "@/lib/projects/service";
import { reindexSource } from "@/lib/rag/indexing";
import { searchHits as search } from "./search-hits";
import { resetRateLimits } from "@/lib/rate-limit";
import { loadReminderTasks } from "@/lib/reminders/tasks";
import { listResurfacing, setResurface } from "@/lib/resurface/service";
import { createPublicShare } from "@/lib/shares/service";
import { isPublicSharingEnabled, setPublicSharingEnabled } from "@/lib/shares/settings";
import { addSourceTags } from "@/lib/tags/service";
import { listTaskCollection } from "@/lib/tasks/collection";
import { DEFAULT_TASK_FILTER } from "@/lib/tasks/collection-filter";
import { addTaskToList, createTask, listTasks, setTaskDone } from "@/lib/tasks/service";
import { runTranscriptionJob } from "@/lib/transcription/run";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3721/api/mcp";

async function connect(secret: string): Promise<Client> {
  const client = new Client({ name: "vitest", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    // Ohne Sprachmodell: Die Treffer kommen hier aus der Volltextsuche.
    fetch: (input, init) => handleMcpPost(new Request(input, init), { searchDeps: { embedQuery: async () => new Array(384).fill(0) as number[] } }),
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  });
  await client.connect(transport);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { ...res, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") };
}

async function failure(p: Promise<unknown>): Promise<unknown> {
  return p.then(
    () => null,
    (e: unknown) => e,
  );
}

/**
 * Projekt mit drei Topics (alpha wird archiviert, beta und gamma bleiben
 * aktiv), Inhalten in alpha und beta, Eigentümer, Admin, Editor, Leser und
 * einem Schreib-Key des Eigentümers.
 */
async function fixture() {
  const owner = await makeUser();
  const admin = await makeUser("ADMIN");
  const editor = await makeUser();
  const viewer = await makeUser();
  const project = await makeProject(owner.user.id, ["alpha", "beta", "gamma"]);
  const [alpha, beta, gamma] = project.topics;
  await setProjectMember(owner.actor, project.id, editor.user.id, "EDITOR");
  await setProjectMember(owner.actor, project.id, viewer.user.id, "VIEWER");
  const inAlpha = { projectId: project.id, topicId: alpha.id };
  const inBeta = { projectId: project.id, topicId: beta.id };
  const noteA = await createNote(owner.actor, { ...inAlpha, title: "Alpha-Notiz", content: "- [ ] Alpha-Aufgabe @morgen\n" });
  const noteB = await createNote(owner.actor, { ...inBeta, title: "Beta-Notiz", content: "- [ ] Beta-Aufgabe @morgen\nzweite Zeile\n" });
  const linkA = await createBookmark(owner.actor, { ...inAlpha, url: "https://example.org/alpha", title: "Alpha-Link", description: "" });
  const linkB = await createBookmark(owner.actor, { ...inBeta, url: "https://example.org/beta", title: "Beta-Link", description: "" });
  const fileA = await createFile(owner.actor, { ...inAlpha, name: "a.txt", content: Buffer.from("a") });
  const taskA = await prisma.task.findFirstOrThrow({ where: { noteId: noteA.id } });
  const taskB = await prisma.task.findFirstOrThrow({ where: { noteId: noteB.id } });
  const key = await createApiKey(owner.actor, { name: "w", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
  const keyActor = (await actorFromApiKey(key.secret))!;
  return { owner, admin, editor, viewer, project, alpha, beta, gamma, inAlpha, inBeta, noteA, noteB, linkA, linkB, fileA, taskA, taskB, key, keyActor };
}

describe.skipIf(!hasTestDb)("Teilarchiv: Topics (Regel 7a)", () => {
  beforeEach(() => {
    resetMcpLimits();
    resetRateLimits();
  });

  it("Wer darf: Verwalter des Topics über Web; Editor und Key nicht; im archivierten Projekt niemand; Audit; gleicher Zustand = nichts", async () => {
    const f = await fixture();
    const topicManager = await makeUser();
    await setTopicMember(f.owner.actor, f.beta.id, topicManager.user.id, "MANAGER");
    await expect(setTopicArchived(f.editor.actor, f.alpha.id, true)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setTopicArchived(f.keyActor, f.alpha.id, true)).rejects.toBeInstanceOf(AccessDeniedError);
    // Topic-Verwalter nur für sein Topic; ein fremdes, unsichtbares Topic → 404.
    await expect(setTopicArchived(topicManager.actor, f.alpha.id, true)).rejects.toBeInstanceOf(NotFoundError);
    expect(await setTopicArchived(topicManager.actor, f.beta.id, true)).toEqual({ changed: true });
    expect(await setTopicArchived(f.admin.actor, f.beta.id, false)).toEqual({ changed: true });
    expect(await setTopicArchived(f.owner.actor, f.alpha.id, true)).toEqual({ changed: true });
    expect(await setTopicArchived(f.owner.actor, f.alpha.id, true)).toEqual({ changed: false });
    const row = await prisma.topic.findUniqueOrThrow({ where: { id: f.alpha.id } });
    expect(row.archivedById).toBe(f.owner.user.id);
    expect(await prisma.auditLog.count({ where: { action: "topic.archive", topicId: f.alpha.id } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "topic.restore", topicId: f.beta.id } })).toBe(1);
    // Projekt archiviert: Topic-Archiv ruht (weder archivieren noch wiederherstellen).
    await setProjectArchived(f.owner.actor, f.project.id, true);
    await expect(setTopicArchived(f.owner.actor, f.alpha.id, false)).rejects.toBeInstanceOf(ArchivedProjectError);
    await expect(setTopicArchived(f.owner.actor, f.beta.id, true)).rejects.toBeInstanceOf(ArchivedProjectError);
    // Nach dem Wiederherstellen des Projekts gilt der eigene Zustand des Topics wieder.
    await setProjectArchived(f.owner.actor, f.project.id, false);
    await expect(createNote(f.owner.actor, { ...f.inAlpha, title: "x" })).rejects.toBeInstanceOf(ArchivedTopicError);
    await createNote(f.owner.actor, { ...f.inBeta, title: "geht" });
  });

  it("Jeder Schreibweg im archivierten Topic abgelehnt — Eigentümer, Admin, Editor, Key; andere Orte gehen", async () => {
    const f = await fixture();
    const repo = await createRepo(f.owner.actor, { kind: "HOSTED", ...f.inAlpha, name: "code" });
    await setTopicArchived(f.owner.actor, f.alpha.id, true);
    const ways: Array<[string, (a: Actor) => Promise<unknown>]> = [
      ["Notiz anlegen", (a) => createNote(a, { ...f.inAlpha, title: "x" })],
      ["Notiz speichern", (a) => saveNote(a, f.noteA.id, { content: "neu" })],
      ["Notiz löschen", (a) => deleteNote(a, f.noteA.id)],
      ["Checkliste", (a) => setNoteChecklist(a, f.noteA.id, true)],
      ["Abhaken", (a) => setTaskDone(a, f.taskA.id, true)],
      ["+ Eintrag", (a) => addTaskToList(a, { noteId: f.noteA.id, listLine: 1, anchor: "- [ ] Alpha-Aufgabe @morgen", text: "neu" })],
      ["Aufgabe anlegen", (a) => createTask(a, { ...f.inAlpha, text: "neu" })],
      ["Link anlegen", (a) => createBookmark(a, { ...f.inAlpha, url: "https://example.org/x", title: "", description: "" })],
      ["Link ändern", (a) => updateBookmark(a, f.linkA.id, { title: "neu" })],
      ["Link neu abrufen", (a) => refetchBookmark(a, f.linkA.id)],
      ["Datei hochladen", (a) => createFile(a, { ...f.inAlpha, name: "b.txt", content: Buffer.from("b") })],
      ["Datei umbenennen", (a) => renameFile(a, f.fileA.id, "c.txt")],
      ["Grafik anlegen", (a) => createDiagram(a, { ...f.inAlpha, title: "g", kind: "MERMAID", content: "flowchart TD\n  A" })],
      ["Stichwort", (a) => addSourceTags(a, "NOTE", f.noteA.id, ["x"])],
      ["Kalender", (a) => recordCalendarEntry(a, { noteId: f.noteA.id, key: "text:0123456789abcdef", way: "LINK", event: { title: "T", date: "2030-12-20", allDay: true } })],
      ["Neu indexieren", (a) => reindexSource(a, "NOTE", f.noteA.id)],
      ["Datei neu indexieren", (a) => reindexSource(a, "FILE", f.fileA.id)],
      ["Verschieben heraus", (a) => moveNote(a, f.noteA.id, f.inBeta)],
      ["Verschieben hinein", (a) => moveNote(a, f.noteB.id, f.inAlpha)],
      ["Link hinein", (a) => moveBookmark(a, f.linkB.id, f.inAlpha)],
      ["Schnellnotiz hinein", (a) => createQuickNote(a, { target: targetValue(f.project.id, f.alpha.id), content: "x" })],
      ["Einzeln archivieren darin", (a) => setEntryArchived(a, "note", f.noteA.id, true)],
    ];
    for (const actor of [f.owner.actor, f.admin.actor, f.editor.actor, f.keyActor]) {
      for (const [label, fn] of ways) {
        const err = await failure(fn(actor));
        expect(err, `${label} (${actor.kind} ${actor.userId}) muss scheitern`).toBeInstanceOf(ArchivedTopicError);
        expect((err as Error).message).toBe("Dieses Topic ist archiviert und schreibgeschützt.");
      }
    }
    // Leser bekommt weiter „keine Berechtigung“ bzw. dieselbe Archiv-Meldung — nie mehr Auskunft.
    expect(await failure(createNote(f.viewer.actor, { ...f.inAlpha, title: "x" }))).toBeInstanceOf(ArchivedProjectError);
    // Lesen geht.
    expect((await getNote(f.editor.actor, f.noteA.id)).canEdit).toBe(false);
    expect((await getBookmark(f.keyActor, f.linkA.id)).canEdit).toBe(false);
    expect((await pageNotes(f.viewer.actor, f.inAlpha)).items.map((n) => n.title)).toEqual(["Alpha-Notiz"]);
    // Andere Topics und das Projekt selbst bleiben beschreibbar.
    await createNote(f.editor.actor, { ...f.inBeta, title: "beta geht" });
    await createNote(f.keyActor, { projectId: f.project.id, title: "projekt geht" });
    // Ortswahl/Schreibziele: archiviertes Topic fehlt, Rest bleibt.
    const places = (await listWritablePlaces(f.editor.actor)).find((p) => p.id === f.project.id)!.places.map((p) => p.topicId);
    expect(places).toEqual(expect.arrayContaining([null, f.beta.id, f.gamma.id]));
    expect(places).not.toContain(f.alpha.id);
    // Topic-Verwaltung: ändern und Mitglieder gesperrt, Löschen (Projektverwaltung) erlaubt.
    expect(await failure(updateTopic(f.owner.actor, f.alpha.id, { name: "neu", slug: "alpha", description: "" }))).toBeInstanceOf(ArchivedTopicError);
    expect(await failure(setTopicMember(f.owner.actor, f.alpha.id, f.viewer.user.id, "EDITOR"))).toBeInstanceOf(ArchivedTopicError);
    // Git-Push über die Rolle: Repo im Topic nur lesbar.
    const view = (await listVisibleProjects(f.owner.actor)).find((v) => v.project.id === f.project.id)!;
    expect(view.topicRoles.get(f.alpha.id)).toBe("VIEWER");
    expect(view.archivedTopicIds.has(f.alpha.id)).toBe(true);
    expect(repo.topicId).toBe(f.alpha.id);
    await deleteTopic(f.owner.actor, f.gamma.id);
    // Wiederherstellen stellt alles wieder her.
    await setTopicArchived(f.owner.actor, f.alpha.id, false);
    await saveNote(f.editor.actor, f.noteA.id, { content: "- [ ] Alpha-Aufgabe @morgen\nwieder da\n" });
    await setTaskDone(f.keyActor, f.taskA.id, true);
  });

  it("Listen, Aufgaben, Erinnerungen, Übersicht, Seitenleiste, Schnellwechsler, Eingang, Suche", async () => {
    const f = await fixture();
    await setCaptureInbox(f.editor.actor, targetValue(f.project.id, f.alpha.id));
    await setTopicArchived(f.owner.actor, f.alpha.id, true);
    // Aufgaben über das ganze Projekt: ohne alpha; mit gewähltem Topic: mit.
    const all = await listTasks(f.owner.actor, { projectId: f.project.id });
    expect(all.map((t) => t.noteId)).toEqual([f.noteB.id]);
    expect((await listTasks(f.owner.actor, {})).some((t) => t.noteId === f.noteA.id)).toBe(false);
    expect((await listTasks(f.owner.actor, { projectId: f.project.id, topicId: f.alpha.id })).map((t) => t.noteId)).toEqual([f.noteA.id]);
    const coll = await listTaskCollection(f.owner.actor, { ...DEFAULT_TASK_FILTER, project: f.project.slug });
    expect(coll.items.map((t) => t.noteId)).toEqual([f.noteB.id]);
    const chosen = await listTaskCollection(f.owner.actor, { ...DEFAULT_TASK_FILTER, project: f.project.slug, topic: f.alpha.slug });
    expect(chosen.items.map((t) => [t.noteId, t.lock])).toEqual([[f.noteA.id, "archived"]]);
    // Zähler der Projektseite: Aufgaben archivierter Topics zählen nicht.
    expect((await placeCounts(await viewOf(f.owner.actor, f.project.id), null))?.openTasks).toBe(1);
    // Erinnerungen.
    const reminders = await loadReminderTasks(f.owner.actor, new Date());
    expect(reminders.some((t) => t.noteId === f.noteA.id)).toBe(false);
    expect(reminders.some((t) => t.noteId === f.noteB.id)).toBe(true);
    // „Zuletzt geändert“: über alle Orte und auf der Projektseite ohne alpha; auf der Topicseite mit.
    const recent = await listRecentChanges(f.owner.actor, { limit: 50 });
    expect(recent.some((r) => r.title === "Alpha-Notiz" || r.title === "Alpha-Link")).toBe(false);
    expect((await listRecentChanges(f.owner.actor, { place: { projectId: f.project.id } })).some((r) => r.title === "Alpha-Notiz")).toBe(false);
    expect((await listRecentChanges(f.owner.actor, { place: f.inAlpha })).some((r) => r.title === "Alpha-Notiz")).toBe(true);
    // Seitenleiste: Topic gekennzeichnet (der Baum blendet es aus), kein Punkt „neu“.
    const side = (await loadSidebar(f.editor.actor)).find((p) => p.id === f.project.id)!;
    expect(side.topics.find((t) => t.id === f.alpha.id)).toMatchObject({ archived: true, hasNew: false });
    // Notizen-Baum: archiviertes Topic hinten und gekennzeichnet; Summe ohne.
    const views = await listVisibleProjects(f.owner.actor);
    const tree = buildNoteTree(views, await countReadableNotes(views)).find((p) => p.id === f.project.id)!;
    expect(tree.topics.at(-1)).toMatchObject({ id: f.alpha.id, archived: true, count: 1 });
    expect(tree.total).toBe(1);
    // Schnellwechsler: gekennzeichnet und hinten.
    const hits = await quickSwitchSearch(f.owner.actor, { q: "Notiz" });
    expect(hits.find((h) => h.id === f.noteA.id)?.mark).toBe("archiviert");
    expect(hits.findIndex((h) => h.id === f.noteA.id)).toBeGreaterThan(hits.findIndex((h) => h.id === f.noteB.id));
    // Schnelleingang im archivierten Topic: nicht verfügbar; als Eingang nicht wählbar.
    expect(await getCaptureInbox(f.editor.actor)).toMatchObject({ state: "unavailable", reason: "Das Topic des Eingangs ist archiviert." });
    await expect(setCaptureInbox(f.editor.actor, targetValue(f.project.id, f.alpha.id))).rejects.toThrow(/Topic ist archiviert/);
    expect((await listInbox(f.editor.actor, {})).inbox).toMatchObject({ state: "ok", archived: true });
    // Suche: dabei, gekennzeichnet; mit Filter ausgeschlossen.
    const deps = { embedQuery: async () => new Array(384).fill(0) as number[] };
    await prisma.chunk.create({ data: { sourceType: "NOTE", sourceId: f.noteA.id, projectId: f.project.id, topicId: f.alpha.id, position: 0, content: "teilarchivwort alpha" } });
    await prisma.chunk.create({ data: { sourceType: "NOTE", sourceId: f.noteB.id, projectId: f.project.id, topicId: f.beta.id, position: 0, content: "teilarchivwort beta" } });
    const found = await search(f.owner.actor, { query: "teilarchivwort" }, deps);
    expect(found.map((h) => [h.sourceId, h.archived]).sort()).toEqual([[f.noteA.id, true], [f.noteB.id, false]].sort());
    expect((await search(f.owner.actor, { query: "teilarchivwort", excludeArchived: true }, deps)).map((h) => h.sourceId)).toEqual([f.noteB.id]);
    // Hintergrundjobs ruhen (KI-Kurzfassung, Link-Abruf).
    expect(await runSummaryJob({ sourceType: "NOTE", sourceId: f.noteA.id })).toBe("archived");
    expect(await runBookmarkFetch(f.linkA.id, { attempts: 1, maxAttempts: 1 })).toBe("skipped");
    // Export: Inhalte bleiben drin, das Topic ist gekennzeichnet.
    const plan = await buildExportPlan(f.owner.actor, { projectId: f.project.id });
    expect(plan.places.find((p) => p.topicId === f.alpha.id)).toMatchObject({ archived: true });
    expect(plan.places.find((p) => p.topicId === f.alpha.id)?.notes.map((n) => n.title)).toEqual(["Alpha-Notiz"]);
  });

  it("Hintergrundjobs ruhen: Texterkennung, Bild-KI, Transkription, Erstauswertung, Spiegel, GitHub-Sicherung", async () => {
    const f = await fixture();
    const scan = await createFile(f.owner.actor, { ...f.inAlpha, name: "scan.png", content: Buffer.from("89504e470d0a1a0a", "hex") });
    const audio = await createFile(f.owner.actor, { ...f.inAlpha, name: "aufnahme.wav", content: Buffer.from("RIFF") });
    const version = await prisma.fileVersion.findFirstOrThrow({ where: { fileId: audio.id } });
    const transcript = await prisma.transcript.create({ data: { fileId: audio.id, fileVersionId: version.id, version: version.version, state: "QUEUED" } });
    const mirror = await prisma.repo.create({ data: { ...f.inAlpha, slug: "spiegel", name: "Spiegel", kind: "MIRROR", remoteUrl: "https://example.org/x.git", syncIntervalMinutes: 15 } });
    const target = await prisma.githubBackupTarget.create({
      data: { placeKey: `topic:${f.alpha.id}`, ...f.inAlpha, repoOwner: "a", repoName: "b", tokenEnc: "x", configuredById: f.owner.user.id, lastSkipped: [] },
    });
    const jobsOf = (type: string, field: string, value: string) => prisma.job.count({ where: { type, payload: { path: [field], equals: value }, status: "PENDING" } });
    const saved = process.env.TESSERACT_BIN;
    process.env.TESSERACT_BIN = path.resolve("scripts", "ocr-fake", "tesseract.mjs");
    resetOcrAvailability();
    // Ein abgebrochener Lauf kann den Schalter „aus“ in der Testdatenbank hinterlassen.
    await prisma.instanceSetting.deleteMany({ where: { key: OCR_ENABLED_KEY } });
    try {
      // Gegenprobe: Ohne Archiv würden Texterkennung und Spiegel eingereiht.
      expect(await requestOcr(scan.id)).toBe(true);
      await ensureMirrorSchedules([mirror.id]);
      expect(await jobsOf("git.mirror.sync", "repoId", mirror.id)).toBe(1);
      await prisma.job.deleteMany({ where: { type: { in: ["ocr.run", "git.mirror.sync"] } } });

      await setTopicArchived(f.owner.actor, f.alpha.id, true);
      const file = { fileId: scan.id, sha256: scan.sha256 };
      expect(await requestOcr(scan.id)).toBe(false);
      expect(await runOcrJob(file)).toBe("gone");
      expect(await prisma.fileOcr.count({ where: { fileId: scan.id } })).toBe(0);
      expect(await runVisionJob({ ...file, force: true })).toBe("archived");
      expect(await runInsightAnalyze({ sourceType: "FILE", sourceId: f.fileA.id })).toBe("archived");
      expect(await runTranscriptionJob({ transcriptId: transcript.id })).toBe("archived");
      expect(await prisma.transcript.findUniqueOrThrow({ where: { id: transcript.id } })).toMatchObject({ state: "FAILED", error: expect.stringContaining("Das Topic ist archiviert") });
      expect(await runMirrorSync(mirror.id)).toEqual({ result: "skipped" });
      await ensureMirrorSchedules([mirror.id]);
      expect(await jobsOf("git.mirror.sync", "repoId", mirror.id)).toBe(0);
      expect(await runGithubBackup(target.id)).toEqual({ result: "skipped" });
      expect((await prisma.githubBackupTarget.findUniqueOrThrow({ where: { id: target.id } })).lastError).toBeNull();
    } finally {
      if (saved === undefined) delete process.env.TESSERACT_BIN;
      else process.env.TESSERACT_BIN = saved;
      resetOcrAvailability();
    }
  });

  it("MCP: list_projects kennzeichnet das Topic, Schreibwerkzeuge scheitern mit [ARCHIVED], kein Topic-Archiv per Key", async () => {
    const f = await fixture();
    await setTopicArchived(f.owner.actor, f.alpha.id, true);
    const client = await connect(f.key.secret);
    const projects = await call(client, "list_projects", {});
    expect(projects.text).toMatch(/Topic "alpha".*ARCHIVED/);
    const created = await call(client, "create_note", { project: f.project.slug, topic: "alpha", title: "x", content: "y" });
    expect(created.isError).toBe(true);
    expect(created.text).toContain("this topic is archived");
    expect(created.text).toContain("[ARCHIVED]");
    const moved = await call(client, "move_item", { type: "note", id: f.noteB.id, target_project: f.project.slug, target_topic: "alpha", base_version: 1 });
    expect(moved.text).toContain("[ARCHIVED]");
    const topicArchive = await call(client, "set_archived", { type: "topic", id: f.beta.id, archived: true });
    expect(topicArchive.isError).toBe(true);
    expect((await prisma.topic.findUniqueOrThrow({ where: { id: f.beta.id } })).archivedAt).toBeNull();
    await client.close();
  });
});

describe.skipIf(!hasTestDb)("Teilarchiv: Notizen und Links (Regel 7b)", () => {
  beforeEach(() => {
    resetMcpLimits();
    resetRateLimits();
  });

  it("Wer darf: EDITOR (Web und Key), Leser nicht; Audit; updatedAt bleibt; gleicher Zustand = nichts", async () => {
    const f = await fixture();
    await expect(setEntryArchived(f.viewer.actor, "note", f.noteB.id, true)).rejects.toBeInstanceOf(AccessDeniedError);
    const stranger = await makeUser();
    await expect(setEntryArchived(stranger.actor, "note", f.noteB.id, true)).rejects.toBeInstanceOf(NotFoundError);
    const before = (await prisma.note.findUniqueOrThrow({ where: { id: f.noteB.id } })).updatedAt;
    expect(await setEntryArchived(f.editor.actor, "note", f.noteB.id, true)).toMatchObject({ changed: true });
    expect(await setEntryArchived(f.editor.actor, "note", f.noteB.id, true)).toMatchObject({ changed: false });
    const row = await prisma.note.findUniqueOrThrow({ where: { id: f.noteB.id } });
    expect(row.archivedById).toBe(f.editor.user.id);
    expect(row.updatedAt.getTime()).toBe(before.getTime());
    expect(await setEntryArchived(f.keyActor, "link", f.linkB.id, true)).toMatchObject({ changed: true });
    expect(await prisma.auditLog.count({ where: { action: "note.archive", entityId: f.noteB.id } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "bookmark.archive", entityId: f.linkB.id } })).toBe(1);
    // Read-Key darf nicht.
    const readKey = await createApiKey(f.owner.actor, { name: "r", expiresAt: null, scopes: [{ projectId: f.project.id, access: "READ" }] });
    await expect(setEntryArchived((await actorFromApiKey(readKey.secret))!, "note", f.noteB.id, false)).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("Schreibwege am archivierten Eintrag abgelehnt (auch Eigentümer, Admin, Key); Lesen und eigene Wiedervorlage gehen", async () => {
    const f = await fixture();
    const before = await isPublicSharingEnabled();
    await setPublicSharingEnabled(f.admin.actor, true);
    try {
      await setEntryArchived(f.owner.actor, "note", f.noteB.id, true);
      await setEntryArchived(f.owner.actor, "link", f.linkB.id, true);
      const ways: Array<[string, (a: Actor) => Promise<unknown>]> = [
        ["Notiz speichern", (a) => saveNote(a, f.noteB.id, { content: "neu" })],
        ["Notiz löschen", (a) => deleteNote(a, f.noteB.id)],
        ["Checkliste", (a) => setNoteChecklist(a, f.noteB.id, true)],
        ["Abhaken", (a) => setTaskDone(a, f.taskB.id, true)],
        ["+ Eintrag", (a) => addTaskToList(a, { noteId: f.noteB.id, listLine: 1, anchor: "- [ ] Beta-Aufgabe @morgen", text: "neu" })],
        ["Aufgabe in diese Notiz", (a) => createTask(a, { ...f.inBeta, noteId: f.noteB.id, text: "neu" })],
        ["Verschieben", (a) => moveNote(a, f.noteB.id, { projectId: f.project.id, topicId: null })],
        ["Stichworte", (a) => addSourceTags(a, "NOTE", f.noteB.id, ["x"])],
        ["Kalender", (a) => recordCalendarEntry(a, { noteId: f.noteB.id, key: "text:0123456789abcdef", way: "LINK", event: { title: "T", date: "2030-12-20", allDay: true } })],
        ["Link ändern", (a) => updateBookmark(a, f.linkB.id, { title: "neu" })],
        ["Link löschen", (a) => deleteBookmark(a, f.linkB.id)],
        ["Link verschieben", (a) => moveBookmark(a, f.linkB.id, { projectId: f.project.id, topicId: null })],
        ["Neu indexieren", (a) => reindexSource(a, "NOTE", f.noteB.id)],
        ["Link neu indexieren", (a) => reindexSource(a, "BOOKMARK", f.linkB.id)],
        ["Link neu abrufen", (a) => refetchBookmark(a, f.linkB.id)],
        ["Link-Stichworte", (a) => addSourceTags(a, "BOOKMARK", f.linkB.id, ["x"])],
      ];
      for (const actor of [f.owner.actor, f.admin.actor, f.editor.actor, f.keyActor]) {
        for (const [label, fn] of ways) {
          const err = await failure(fn(actor));
          expect(err, `${label} (${actor.kind} ${actor.userId}) muss scheitern`).toBeInstanceOf(ArchivedEntryError);
        }
      }
      // Öffentlicher Link: kein neuer (nur Web).
      expect(await failure(createPublicShare(f.owner.actor, { kind: "NOTE", targetId: f.noteB.id, validity: "7" }))).toBeInstanceOf(ArchivedEntryError);
      // Lesen und die eigene Wiedervorlage.
      const n = await getNote(f.editor.actor, f.noteB.id);
      expect(n.canEdit).toBe(false);
      expect(n.archivedAt).not.toBeNull();
      await setResurface(f.editor.actor, { type: "NOTE", id: f.noteB.id, when: { date: "2031-01-01" } });
      expect((await listResurfacing(f.editor.actor)).items.find((i) => i.id === f.noteB.id)?.archived).toBe(true);
      // „Aufgaben“-Sammelnotiz: eine archivierte zählt nicht, es entsteht eine neue.
      const coll = await createNote(f.owner.actor, { ...f.inBeta, title: "Aufgaben", content: "- [ ] alt\n" });
      await setEntryArchived(f.owner.actor, "note", coll.id, true);
      const t = await createTask(f.owner.actor, { ...f.inBeta, text: "neu" });
      expect(t.createdNote).toBe(true);
      expect(t.noteId).not.toBe(coll.id);
      // Wiederherstellen: alles geht wieder.
      await setEntryArchived(f.owner.actor, "note", f.noteB.id, false);
      await saveNote(f.editor.actor, f.noteB.id, { content: "- [ ] Beta-Aufgabe @morgen\nwieder\n" });
    } finally {
      await setPublicSharingEnabled(f.admin.actor, before);
    }
  });

  it("Listen, Zähler, Aufgaben, Erinnerungen, Übersicht, Schnellwechsler, Eingang, Suche, Export", async () => {
    const f = await fixture();
    await setCaptureInbox(f.editor.actor, targetValue(f.project.id, f.beta.id));
    expect((await listInbox(f.editor.actor, {})).items.map((i) => i.id)).toEqual(expect.arrayContaining([f.noteB.id, f.linkB.id]));
    await setEntryArchived(f.owner.actor, "note", f.noteB.id, true);
    await setEntryArchived(f.owner.actor, "link", f.linkB.id, true);
    expect((await pageNotes(f.owner.actor, f.inBeta)).items).toEqual([]);
    expect((await pageNotes(f.owner.actor, f.inBeta, { archived: "only" })).items.map((n) => n.id)).toEqual([f.noteB.id]);
    expect(await countArchivedNotes(f.viewer.actor, f.inBeta)).toBe(1);
    expect((await pageBookmarks(f.owner.actor, f.inBeta)).items).toEqual([]);
    expect(await countArchivedBookmarks(f.owner.actor, f.inBeta)).toBe(1);
    const places = { projectId: f.project.id, topicIds: [null, f.alpha.id, f.beta.id], skip: 0, take: 50 };
    expect((await listNotesAtPlaces(f.owner.actor, places)).items.some((n) => n.id === f.noteB.id)).toBe(false);
    expect((await listNotesAtPlaces(f.owner.actor, places, { archived: "include" })).items.some((n) => n.id === f.noteB.id)).toBe(true);
    // Aufgaben überall weg — die Notiz selbst zeigt ihre Kästchen weiter.
    expect((await listTasks(f.owner.actor, {})).some((t) => t.noteId === f.noteB.id)).toBe(false);
    expect((await listTasks(f.owner.actor, { projectId: f.project.id, topicId: f.beta.id })).some((t) => t.noteId === f.noteB.id)).toBe(false);
    expect((await listTasks(f.owner.actor, { noteId: f.noteB.id })).length).toBe(1);
    expect((await listTaskCollection(f.owner.actor, { ...DEFAULT_TASK_FILTER, quiet: true })).items.some((t) => t.noteId === f.noteB.id)).toBe(false);
    expect((await loadReminderTasks(f.owner.actor, new Date())).some((t) => t.noteId === f.noteB.id)).toBe(false);
    expect(await placeCounts(await viewOf(f.owner.actor, f.project.id), f.beta.id)).toEqual({ notes: 0, openTasks: 0 });
    // Übersicht und Schnellwechsler.
    expect((await listRecentChanges(f.owner.actor, { place: f.inBeta })).length).toBe(0);
    const hits = await quickSwitchSearch(f.owner.actor, { q: "Beta" });
    expect(hits.find((h) => h.id === f.noteB.id)?.mark).toBe("archiviert");
    // Eingang: archivierte Einträge zählen nicht mehr als „neu“.
    expect((await listInbox(f.editor.actor, {})).items.some((i) => i.id === f.noteB.id || i.id === f.linkB.id)).toBe(false);
    // Suche.
    const deps = { embedQuery: async () => new Array(384).fill(0) as number[] };
    await prisma.chunk.create({ data: { sourceType: "NOTE", sourceId: f.noteB.id, projectId: f.project.id, topicId: f.beta.id, position: 0, content: "eintragswort" } });
    await prisma.chunk.create({ data: { sourceType: "BOOKMARK", sourceId: f.linkB.id, projectId: f.project.id, topicId: f.beta.id, position: 0, content: "eintragswort link" } });
    await prisma.chunk.create({ data: { sourceType: "NOTE", sourceId: f.noteA.id, projectId: f.project.id, topicId: f.alpha.id, position: 0, content: "eintragswort aktiv" } });
    const found = await search(f.owner.actor, { query: "eintragswort" }, deps);
    expect(found.filter((h) => h.archived).map((h) => h.sourceId).sort()).toEqual([f.linkB.id, f.noteB.id].sort());
    expect((await search(f.owner.actor, { query: "eintragswort", excludeArchived: true }, deps)).map((h) => h.sourceId)).toEqual([f.noteA.id]);
    // Export: Merkmal im Kopf bzw. in links.json; Kästchen in eigenem Abschnitt.
    const plan = await buildExportPlan(f.owner.actor, { projectId: f.project.id, topicId: f.beta.id });
    const note = plan.places[0].notes.find((n) => n.id === f.noteB.id)!;
    expect(noteDocument(note, "x")).toContain("archived: true");
    expect(JSON.parse(linksJson(plan.places[0]))[0]).toMatchObject({ id: f.linkB.id, archived: true });
    const active = plan.places[0].notes.length ? noteDocument({ ...note, archived: false }, "x") : "";
    expect(active).not.toContain("archived");
    // Hintergrund: Link-Abruf und KI ruhen für den archivierten Eintrag.
    expect(await runBookmarkFetch(f.linkB.id, { attempts: 1, maxAttempts: 1 })).toBe("skipped");
    expect(await runSummaryJob({ sourceType: "NOTE", sourceId: f.noteB.id })).toBe("archived");
  });

  it("Sammelaktion: je Eintrag ein Ergebnis, dieselben Prüfungen wie einzeln, keine fremden Titel", async () => {
    const f = await fixture();
    const other = await makeProject((await makeUser()).user.id);
    const foreign = await createNote({ kind: "session", userId: other.ownerId, userRole: "USER" }, { projectId: other.id, title: "Geheim" });
    await setTopicArchived(f.owner.actor, f.alpha.id, true);
    const report = await archiveMany(f.editor.actor, {
      archived: true,
      items: [
        { type: "note", id: f.noteB.id },
        { type: "link", id: f.linkB.id },
        { type: "note", id: f.noteA.id },
        { type: "note", id: foreign.id },
        { type: "note", id: f.noteB.id },
      ],
    });
    expect(report.counts).toEqual({ done: 2, same: 0, rejected: 2 });
    expect(report.entries.find((e) => e.id === f.noteA.id)).toMatchObject({ status: "rejected", code: "ARCHIVED", title: "Alpha-Notiz" });
    expect(report.entries.find((e) => e.id === foreign.id)).toMatchObject({ status: "rejected", code: "NOT_FOUND", title: null });
    expect(await prisma.auditLog.count({ where: { action: "note.archive", entityId: f.noteB.id, details: { path: ["bulkId"], equals: report.bulkId } } })).toBe(1);
    // Leser: abgelehnt, Titel lesbar.
    const r2 = await archiveMany(f.viewer.actor, { archived: false, items: [{ type: "note", id: f.noteB.id }] });
    expect(r2.entries[0]).toMatchObject({ status: "rejected", code: "FORBIDDEN", title: "Beta-Notiz" });
    // Verschieben archivierter Einträge über die Sammelaktion: abgelehnt mit eigenem Grund.
    const moved = await moveMany(f.editor.actor, { items: [{ type: "note", id: f.noteB.id }], target: { projectId: f.project.id, topicId: null } });
    expect(moved.entries[0]).toMatchObject({ status: "rejected", code: "ARCHIVED" });
    expect(moved.entries[0].reason).toMatch(/archiviert/);
  });

  it("Vorrang: archiviertes Projekt sperrt einzelnes Archivieren; danach gilt der eigene Zustand wieder", async () => {
    const f = await fixture();
    await setEntryArchived(f.owner.actor, "note", f.noteB.id, true);
    await setProjectArchived(f.owner.actor, f.project.id, true);
    expect(await failure(setEntryArchived(f.owner.actor, "note", f.noteB.id, false))).toBeInstanceOf(ArchivedProjectError);
    expect(await failure(setEntryArchived(f.owner.actor, "link", f.linkB.id, true))).toBeInstanceOf(ArchivedProjectError);
    // Schreiben meldet das Projekt (übergeordnet), nicht den Eintrag.
    const err = await failure(saveNote(f.owner.actor, f.noteB.id, { content: "x" }));
    expect(err).toBeInstanceOf(ArchivedProjectError);
    expect(err).not.toBeInstanceOf(ArchivedEntryError);
    await setProjectArchived(f.owner.actor, f.project.id, false);
    expect(await failure(saveNote(f.owner.actor, f.noteB.id, { content: "x" }))).toBeInstanceOf(ArchivedEntryError);
    await setEntryArchived(f.owner.actor, "note", f.noteB.id, false);
    await saveNote(f.owner.actor, f.noteB.id, { content: "x" });
  });

  it("MCP: list_notes/list_links ohne Archiviertes (include_archived), get_note kennzeichnet, set_archived, update_note scheitert", async () => {
    const f = await fixture();
    await setEntryArchived(f.owner.actor, "note", f.noteB.id, true);
    const client = await connect(f.key.secret);
    const list = await call(client, "list_notes", { project: f.project.slug, topic: "beta" });
    expect(list.text).not.toContain("Beta-Notiz");
    const withArchive = await call(client, "list_notes", { project: f.project.slug, topic: "beta", include_archived: true });
    expect(withArchive.text).toMatch(/Beta-Notiz.*ARCHIVED/);
    expect((withArchive.structuredContent as { notes: Array<{ archived: boolean }> }).notes[0].archived).toBe(true);
    const got = await call(client, "get_note", { note_id: f.noteB.id });
    expect(got.text).toContain("archived: yes");
    expect((got.structuredContent as { access: string; archived: boolean })).toMatchObject({ access: "read", archived: true });
    const upd = await call(client, "update_note", { note_id: f.noteB.id, content: "x", base_version: 1 });
    expect(upd.isError).toBe(true);
    expect(upd.text).toContain("this note or link is archived");
    const restored = await call(client, "set_archived", { type: "note", id: f.noteB.id, archived: false });
    expect(restored.isError).toBeFalsy();
    expect((await prisma.note.findUniqueOrThrow({ where: { id: f.noteB.id } })).archivedAt).toBeNull();
    const archivedLink = await call(client, "set_archived", { type: "link", id: f.linkB.id, archived: true });
    expect(archivedLink.text).toContain("archived (read-only)");
    const links = await call(client, "list_links", { project: f.project.slug, topic: "beta" });
    expect(links.text).not.toContain(f.linkB.id);
    // Suche kennzeichnet und stellt hinten an.
    await prisma.chunk.create({ data: { sourceType: "BOOKMARK", sourceId: f.linkB.id, projectId: f.project.id, topicId: f.beta.id, position: 0, content: "mcpwort" } });
    const s = await call(client, "search", { query: "mcpwort" });
    expect(s.text).toContain("ARCHIVED (read-only)");
    await client.close();
  });
});

async function viewOf(actor: Actor, projectId: string) {
  return (await listVisibleProjects(actor)).find((v) => v.project.id === projectId)!;
}
