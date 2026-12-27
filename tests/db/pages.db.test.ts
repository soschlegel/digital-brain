/**
 * Geblätterte Listen der Reiter (lib/pages.ts) gegen die Datenbank: je Dienst
 * Seiten ohne Lücke und Dopplung, Gesamtzahl nur über Lesbares, zu hohe
 * Seite → letzte; Eingang-Filter vor dem Blättern; das 501. Kästchen einer
 * Notiz; MCP `list_tasks` über 1000 Aufgaben.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { beforeAll, describe, expect, it } from "vitest";

import { listVisibleProjects } from "@/lib/access";
import { createApiKey } from "@/lib/auth/api-keys";
import { pageBookmarks } from "@/lib/bookmarks/service";
import { pageFiles } from "@/lib/content/files";
import { listNotesAt, listReadableNotes } from "@/lib/content/note-browser";
import { NOTE_PAGE_SIZE } from "@/lib/content/note-browser-url";
import { createNote, getNote, pageNotes } from "@/lib/content/notes";
import { DIAGRAM_PAGE_SIZE, pageDiagrams } from "@/lib/diagrams/service";
import { NotFoundError } from "@/lib/errors";
import { LIST_PAGE_SIZE, type ListPage } from "@/lib/pages";
import { prisma } from "@/lib/prisma";
import { createTask, listTasks, listTaskTargetNotes, noteTasksByLine, pageTasks, setTaskDone } from "@/lib/tasks/service";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const N = LIST_PAGE_SIZE + 30;

/** Alle Seiten nacheinander; prüft Größe, Gesamtzahl und dass nichts doppelt kommt. */
async function readAll<T extends { id: string }>(read: (page: number) => Promise<ListPage<T>>, total: number, size: number): Promise<T[]> {
  const pages = Math.ceil(total / size);
  const out: T[] = [];
  for (let p = 1; p <= pages; p++) {
    const r = await read(p);
    expect(r).toMatchObject({ total, page: p, pages, size });
    expect(r.items).toHaveLength(p < pages ? size : total - size * (pages - 1));
    out.push(...r.items);
  }
  expect(new Set(out.map((x) => x.id)).size).toBe(total);
  // Zu hohe Seite: die letzte statt einer leeren.
  const last = await read(pages + 7);
  expect(last.page).toBe(pages);
  expect(last.items.map((x) => x.id)).toEqual(out.slice(size * (pages - 1)).map((x) => x.id));
  return out;
}

describe.skipIf(!hasTestDb)("Geblätterte Listen", () => {
  let owner: Awaited<ReturnType<typeof makeUser>>;
  let viewer: Awaited<ReturnType<typeof makeUser>>;
  let project: Awaited<ReturnType<typeof makeProject>>;
  let hidden: { projectId: string; topicId: string };
  let here: { projectId: string };

  beforeAll(async () => {
    owner = await makeUser();
    viewer = await makeUser();
    project = await makeProject(owner.user.id, ["zu"]);
    here = { projectId: project.id };
    hidden = { projectId: project.id, topicId: project.topics[0].id };
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: hidden.topicId, userId: viewer.user.id, role: "NONE" } });
    // Direkt in die Tabellen: Es geht ums Lesen, und alle Zeitstempel sind gleich (die Id muss entscheiden).
    const at = new Date("2026-05-01T10:00:00Z");
    const rows = [...Array.from({ length: N }, (_, i) => ({ i, topicId: null as string | null })), ...Array.from({ length: 3 }, (_, i) => ({ i: N + i, topicId: hidden.topicId as string | null }))];
    const base = (r: { topicId: string | null }) => ({ projectId: project.id, topicId: r.topicId, createdAt: at, updatedAt: at });
    await prisma.note.createMany({ data: rows.map((r) => ({ ...base(r), title: `Notiz ${r.i}`, archivedAt: r.i < 2 ? at : null })) });
    await prisma.bookmark.createMany({ data: rows.map((r) => ({ ...base(r), title: r.i % 10 ? `Link ${r.i}` : `Rezept ${r.i}`, url: `https://example.org/${r.i}` })) });
    await prisma.fileEntry.createMany({ data: rows.map((r) => ({ ...base(r), name: `datei-${String(r.i).padStart(4, "0")}.txt`, folder: r.i < 5 ? "a/b" : "", mimeType: "text/plain", size: 1, sha256: "0".repeat(64) })) });
    await prisma.diagram.createMany({
      data: rows.slice(-(DIAGRAM_PAGE_SIZE + 8)).map((r) => ({ ...base(r), title: `Grafik ${r.i}`, kind: r.i % 2 ? ("MERMAID" as const) : ("EXCALIDRAW" as const), content: `inhalt-${r.i}`, previewPng: r.i % 4 ? null : Buffer.from("x") })),
    });
  });

  it("Notizen: Seiten, Archiv getrennt, Verborgenes zählt nicht", async () => {
    await readAll((page) => pageNotes(viewer.actor, here, { page }), N - 2, LIST_PAGE_SIZE);
    expect(await pageNotes(viewer.actor, here, { archived: "only", page: 3 })).toMatchObject({ total: 2, page: 1, pages: 1 });
    await expect(pageNotes(viewer.actor, hidden)).rejects.toBeInstanceOf(NotFoundError);
    expect((await pageNotes(owner.actor, hidden)).total).toBe(3);
  });

  it("Links: Seiten, Textfilter mit eigener Gesamtzahl", async () => {
    await readAll((page) => pageBookmarks(viewer.actor, here, { page }), N, LIST_PAGE_SIZE);
    expect(await pageBookmarks(viewer.actor, here, { query: "rezept", page: 2 })).toMatchObject({ total: N / 10, page: 1, pages: 1 });
    await expect(pageBookmarks(viewer.actor, hidden)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("Dateien: je Ordner, alle Ordner auf jeder Seite, nach Namen", async () => {
    const files = await readAll((page) => pageFiles(viewer.actor, here, { page, folder: "" }), N - 5, LIST_PAGE_SIZE);
    expect(files.map((f) => f.name)).toEqual(files.map((f) => f.name).sort());
    expect((await pageFiles(viewer.actor, here, { page: 2, folder: "" })).folders).toEqual(["a", "a/b"]);
    expect((await pageFiles(viewer.actor, here, { folder: "a/b" })).total).toBe(5);
    await expect(pageFiles(viewer.actor, hidden)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("Grafiken: Quelltext nur von Mermaid und nur der Seite, Vorschau-Kennzeichen stimmt", async () => {
    const all = await readAll((page) => pageDiagrams(viewer.actor, here, { page }), DIAGRAM_PAGE_SIZE + 5, DIAGRAM_PAGE_SIZE);
    for (const d of all) {
      const i = Number(d.title.replace("Grafik ", ""));
      expect(d.mermaidSource).toBe(d.kind === "MERMAID" ? `inhalt-${i}` : undefined);
      expect(d.hasPreview).toBe(i % 4 === 0);
    }
    await expect(pageDiagrams(viewer.actor, hidden)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("Notizen-Ansicht: ein Ort und alle Orte", async () => {
    await readAll((page) => listNotesAt(viewer.actor, { ...here, topicId: null }, { sort: "titel", page }), N - 2, NOTE_PAGE_SIZE);
    const views = await listVisibleProjects(viewer.actor);
    await readAll((page) => listReadableNotes(views, { sort: "geaendert", page }), N - 2, NOTE_PAGE_SIZE);
  });

  it("Eingang „Neu“: gefiltert wird vor dem Blättern", async () => {
    const { user, actor } = await makeUser();
    const p = await makeProject(user.id);
    await prisma.userPreference.create({ data: { userId: user.id, captureProjectId: p.id } });
    const at = new Date("2026-05-01T10:00:00Z");
    // Die neuen liegen ganz hinten (älteste Änderung) — auf Seite 1 stünden nur gesichtete.
    const data = Array.from({ length: LIST_PAGE_SIZE + 5 }, (_, i) => ({ projectId: p.id, inboxReviewedAt: i < 4 ? null : at, updatedAt: new Date(at.getTime() + i * 1000) }));
    await prisma.note.createMany({ data: data.map((d, i) => ({ ...d, title: `N${i}` })) });
    await prisma.bookmark.createMany({ data: data.map((d, i) => ({ ...d, title: `L${i}`, url: `https://example.org/${i}` })) });
    await prisma.fileEntry.createMany({ data: data.map((d, i) => ({ ...d, name: `z${1000 - i}.txt`, mimeType: "text/plain", size: 1, sha256: "0".repeat(64) })) });
    await prisma.diagram.createMany({ data: data.map((d, i) => ({ ...d, title: `G${i}`, kind: "MERMAID" as const })) });
    const place = { projectId: p.id };
    for (const r of [await pageNotes(actor, place, { inbox: "new" }), await pageBookmarks(actor, place, { inbox: "new" }), await pageFiles(actor, place, { inbox: "new" }), await pageDiagrams(actor, place, { inbox: "new" })]) {
      expect(r).toMatchObject({ total: 4, page: 1, pages: 1 });
      expect(r.items).toHaveLength(4);
    }
    // Dieselbe Regel in der Notizen-Ansicht (`/notizen`).
    const browser = await listNotesAt(actor, { ...place, topicId: null }, { sort: "geaendert", inbox: "new" });
    expect(browser).toMatchObject({ total: 4, page: 1, pages: 1 });
    expect(browser.items.map((n) => n.title).sort()).toEqual(["N0", "N1", "N2", "N3"]);
    expect((await listNotesAt(owner.actor, { ...here, topicId: null }, { sort: "geaendert", inbox: "new" })).total).toBe(0);
    // Kein Eingang → nichts „neu“.
    expect((await pageNotes(owner.actor, here, { inbox: "new" })).total).toBe(0);
  });
});

describe.skipIf(!hasTestDb)("Aufgaben ohne stille Grenze", () => {
  const BOXES = 1010;
  let owner: Awaited<ReturnType<typeof makeUser>>;
  let viewer: Awaited<ReturnType<typeof makeUser>>;
  let project: Awaited<ReturnType<typeof makeProject>>;
  let noteId: string;

  beforeAll(async () => {
    owner = await makeUser();
    viewer = await makeUser();
    project = await makeProject(owner.user.id, ["zu"]);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: project.topics[0].id, userId: viewer.user.id, role: "NONE" } });
    noteId = (await createNote(owner.actor, { projectId: project.id, title: "Viele", content: Array.from({ length: BOXES }, (_, i) => `- [ ] Punkt ${i + 1}`).join("\n") })).id;
    await createNote(owner.actor, { projectId: project.id, topicId: project.topics[0].id, title: "Verborgen", content: "- [ ] geheim" });
  });

  it("Reiter „Aufgaben“: Seiten über alle, nur Lesbares zählt", async () => {
    const all = await readAll((page) => pageTasks(viewer.actor, { projectId: project.id }, page), BOXES, LIST_PAGE_SIZE);
    expect(all.some((t) => t.text === "geheim")).toBe(false);
    expect((await pageTasks(owner.actor, { projectId: project.id })).total).toBe(BOXES + 1);
    await expect(pageTasks(viewer.actor, { projectId: project.id, topicId: project.topics[0].id })).rejects.toBeInstanceOf(NotFoundError);
    // Ausdrückliche Grenze bleibt eine (Übersicht des Orts).
    expect(await listTasks(viewer.actor, { projectId: project.id, limit: 7 })).toHaveLength(7);
  });

  it("jedes Kästchen einer Notiz ist abhakbar, auch das 501. und das letzte", async () => {
    const note = await getNote(owner.actor, noteId);
    const byLine = await noteTasksByLine(owner.actor, note);
    expect(byLine.size).toBe(BOXES);
    expect(await listTasks(owner.actor, { noteId, status: "all" })).toHaveLength(BOXES);
    for (const line of [500, BOXES - 1]) {
      const box = byLine.get(line)!;
      expect(box).toMatchObject({ done: false });
      expect((await setTaskDone(owner.actor, box.id, true)).changed).toBe(true);
    }
    const lines = (await getNote(owner.actor, noteId)).content.split("\n");
    expect(lines.filter((l) => l.startsWith("- [x]"))).toEqual(["- [x] Punkt 501", `- [x] Punkt ${BOXES}`]);
  });

  it("Aufgabe anlegen in einer Notiz mit über 500 Kästchen findet die neue Zeile", async () => {
    const r = await createTask(owner.actor, { projectId: project.id, noteId, text: "ganz unten" });
    expect(r.task).toMatchObject({ text: "ganz unten", noteId });
  });

  it("Schnelleingabe: 50 Notizen zur Wahl, die Gesamtzahl steht dabei", async () => {
    const p = await makeProject(owner.user.id);
    await prisma.note.createMany({ data: Array.from({ length: 53 }, (_, i) => ({ projectId: p.id, title: `N${i}` })) });
    const r = await listTaskTargetNotes(owner.actor, { projectId: p.id, topicId: null });
    expect(r.notes).toHaveLength(50);
    expect(r.total).toBe(53);
  });

  it("MCP list_tasks: wahre Gesamtzahl und Weiterlesen hinter der 1000.", async () => {
    resetMcpLimits();
    const key = await createApiKey(viewer.actor, { name: "aufgaben", expiresAt: new Date(Date.now() + 86_400_000), scopes: [{ projectId: project.id, access: "READ" }] });
    const client = new Client({ name: "vitest", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("http://localhost:3460/api/mcp"), {
        fetch: (input, init) => handleMcpPost(new Request(input, init)),
        requestInit: { headers: { Authorization: `Bearer ${key.secret}` } },
      }),
    );
    const call = async (args: Record<string, unknown>) => {
      const res = (await client.callTool({ name: "list_tasks", arguments: { project: project.slug, status: "all", ...args } })) as CallToolResult;
      return { text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n"), data: res.structuredContent as { total: number; hasMore: boolean; tasks: Array<{ id: string }> } };
    };
    const total = await prisma.task.count({ where: { noteId } });
    const seen = new Set<string>();
    for (let offset = 0; offset < total; offset += 500) {
      const r = await call({ limit: 500, offset });
      expect(r.data).toMatchObject({ total, hasMore: offset + 500 < total });
      expect(r.text).toContain(`of ${total}.`);
      if (r.data.hasMore) expect(r.text).toContain(`offset=${offset + 500}`);
      for (const t of r.data.tasks) seen.add(t.id);
    }
    expect(seen.size).toBe(total);
    await client.close();
  });
});
