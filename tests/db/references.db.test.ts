import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { createBookmark, deleteBookmark } from "@/lib/bookmarks/service";
import { createFile } from "@/lib/content/files";
import { createNote, deleteNote, moveNote, saveNote, updateNote } from "@/lib/content/notes";
import { referenceHref } from "@/lib/content/reference-parse";
import { searchReferenceTargets } from "@/lib/content/reference-search";
import {
  backfillNoteReferences,
  ensureReferenceBackfill,
  listReferencingNotes,
  markReferencesUpToDate,
  PARSER_VERSION_KEY,
  referencesUpToDate,
  referenceTarget,
  removeOrphanReferences,
  resolveReferences,
} from "@/lib/content/references";
import { createDiagram } from "@/lib/diagrams/service";
import { prisma } from "@/lib/prisma";
import { saveTaskRemark } from "@/lib/tasks/remarks";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { makePdf } from "../support/fixtures";

import { hasTestDb, makeProject, makeUser } from "./helpers";

async function refsOf(noteId: string) {
  return (await prisma.noteReference.findMany({ where: { noteId }, orderBy: [{ targetType: "asc" }, { targetId: "asc" }] })).map((r) => `${r.targetType}:${r.targetId}`);
}

describe.skipIf(!hasTestDb)("Verweise aus Notizen", () => {
  let owner: Awaited<ReturnType<typeof makeUser>>;
  let project: Awaited<ReturnType<typeof makeProject>>;
  let secret: { id: string; slug: string }; // Topic „geheim“
  let file: { id: string };
  let secretFile: { id: string };
  let bookmark: { id: string };
  let diagram: { id: string };

  beforeAll(async () => {
    owner = await makeUser();
    project = await makeProject(owner.user.id, ["geheim"]);
    secret = project.topics[0];
    file = await createFile(owner.actor, { projectId: project.id, name: "plan.pdf", content: Buffer.from("%PDF-1.4\n%%EOF\n") });
    secretFile = await createFile(owner.actor, { projectId: project.id, topicId: secret.id, name: "geheim.png", content: Buffer.from("png") });
    bookmark = await createBookmark(owner.actor, { projectId: project.id, url: "https://example.org/a", title: "Beispiel" });
    diagram = await createDiagram(owner.actor, { projectId: project.id, title: "Ablauf", kind: "MERMAID", content: "graph TD; A-->B" });
  });

  it("Anlegen, Ändern (auch automatisch), Entfernen und Löschen der Notiz pflegen die Tabelle", async () => {
    const note = await createNote(owner.actor, {
      projectId: project.id,
      title: "Verweise",
      content: `[Plan](${referenceHref({ type: "FILE", id: file.id })}) und ![Bild](/api/files/${secretFile.id}/content)\n\n\`\`\`\n[nicht](/verweis/link/${bookmark.id})\n\`\`\``,
    });
    expect(await refsOf(note.id)).toEqual([`FILE:${file.id}`, `FILE:${secretFile.id}`].sort());

    // Automatisch gespeichert zählt wie fest; Selbstverweis zählt nicht.
    await saveNote(owner.actor, note.id, {
      content: `[Link](/verweis/link/${bookmark.id}) [Grafik](/projekte/${project.slug}/grafiken/${diagram.id}) [ich](/verweis/notiz/${note.id})`,
      autosave: true,
    });
    expect(await refsOf(note.id)).toEqual([`BOOKMARK:${bookmark.id}`, `DIAGRAM:${diagram.id}`]);

    // Nur der Titel geändert: Verweise bleiben.
    await updateNote(owner.actor, note.id, { title: "Neu" });
    expect(await refsOf(note.id)).toHaveLength(2);

    await updateNote(owner.actor, note.id, { content: "nichts mehr" });
    expect(await refsOf(note.id)).toEqual([]);

    await updateNote(owner.actor, note.id, { content: `[x](/verweis/datei/${file.id})` });
    await deleteNote(owner.actor, note.id);
    expect(await prisma.noteReference.count({ where: { noteId: note.id } })).toBe(0);
  });

  it("Rückverweise nur aus lesbaren Notizen (Topic-Rolle NONE, fremdes Projekt, API-Key)", async () => {
    const { actor: reader } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: reader.userId, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: secret.id, userId: reader.userId, role: "NONE" } });
    const other = await makeProject(owner.user.id);

    const open = await createNote(owner.actor, { projectId: project.id, title: "Offen", content: `[a](/verweis/datei/${file.id})` });
    const hidden = await createNote(owner.actor, { projectId: project.id, topicId: secret.id, title: "Versteckt", content: `[a](/verweis/datei/${file.id})` });
    const foreign = await createNote(owner.actor, { projectId: other.id, title: "Fremd", content: `[a](/verweis/datei/${file.id})` });

    const forOwner = (await listReferencingNotes(owner.actor, { type: "FILE", id: file.id })).map((n) => n.title);
    expect(forOwner).toEqual(expect.arrayContaining(["Offen", "Versteckt", "Fremd"]));
    const forReader = await listReferencingNotes(reader, { type: "FILE", id: file.id });
    expect(forReader.map((n) => n.id)).toEqual([open.id]);
    expect(forReader[0].href).toBe(`/projekte/${project.slug}/notizen/${open.id}`);

    // API-Key nur für das andere Projekt: sieht nur „Fremd“.
    const key = await createApiKey(owner.actor, { name: "k", expiresAt: new Date(Date.now() + 86_400_000), scopes: [{ projectId: other.id, access: "READ" }] });
    const keyActor = (await actorFromApiKey(key.secret))!;
    expect((await listReferencingNotes(keyActor, { type: "FILE", id: file.id })).map((n) => n.id)).toEqual([foreign.id]);

    // Verweise auflösen: unsichtbare Ziele ohne Titel.
    const resolved = await resolveReferences(reader, [
      { type: "FILE", id: file.id },
      { type: "FILE", id: secretFile.id },
      { type: "NOTE", id: hidden.id },
      { type: "BOOKMARK", id: "gibt-es-nicht" },
    ]);
    expect(resolved.map((r) => [r.accessible, r.title])).toEqual([
      [true, "plan.pdf"],
      [false, undefined],
      [false, undefined],
      [false, undefined],
    ]);
    // Stabile Adresse: nur lesbare Ziele, nach dem Verschieben am neuen Ort.
    expect(await referenceTarget(reader, { type: "FILE", id: secretFile.id })).toBeNull();
    expect(await referenceTarget(reader, { type: "BOOKMARK", id: bookmark.id })).toBe(`/projekte/${project.slug}/links/${bookmark.id}`);
    await moveNote(owner.actor, open.id, { topicId: secret.id });
    expect(await referenceTarget(owner.actor, { type: "NOTE", id: open.id })).toBe(`/projekte/${project.slug}/topics/${secret.slug}/notizen/${open.id}`);
    expect(await referenceTarget(reader, { type: "NOTE", id: open.id })).toBeNull();
  });

  it("Auswahl-Suche: nur lesbar, Ort zuerst, dann Projekt, dann andere", async () => {
    const { actor: reader } = await makeUser();
    const tag = Math.random().toString(36).slice(2, 8);
    const p = await makeProject(owner.user.id, ["t1", "zu"]);
    const q = await makeProject(owner.user.id);
    const r = await makeProject(owner.user.id);
    await prisma.projectMember.createMany({
      data: [
        { projectId: p.id, userId: reader.userId, role: "VIEWER" },
        { projectId: q.id, userId: reader.userId, role: "VIEWER" },
      ],
    });
    const zu = p.topics.find((t) => t.slug === "zu")!;
    const t1 = p.topics.find((t) => t.slug === "t1")!;
    await prisma.topicMember.create({ data: { topicId: zu.id, userId: reader.userId, role: "NONE" } });
    await createNote(owner.actor, { projectId: q.id, title: `${tag} anderes Projekt` });
    await createFile(owner.actor, { projectId: p.id, name: `${tag}-projekt.pdf`, content: Buffer.from("x") });
    await createBookmark(owner.actor, { projectId: p.id, topicId: t1.id, url: "https://example.org/x", title: `${tag} hier` });
    await createDiagram(owner.actor, { projectId: p.id, topicId: zu.id, title: `${tag} gesperrt`, kind: "MERMAID", content: "graph TD; A" });
    await createNote(owner.actor, { projectId: r.id, title: `${tag} fremd` });

    const hits = await searchReferenceTargets(reader, { query: tag, projectId: p.id, topicId: t1.id });
    expect(hits.map((h) => [h.type, h.rank, h.title])).toEqual([
      ["BOOKMARK", 0, `${tag} hier`],
      ["FILE", 1, `${tag}-projekt.pdf`],
      ["NOTE", 2, `${tag} anderes Projekt`],
    ]);
    expect(hits[0].href).toMatch(/^\/verweis\/link\//);
    expect(hits[1].fileKind).toBe("pdf");
    const onlyFiles = await searchReferenceTargets(reader, { query: tag, projectId: p.id, types: ["FILE"] });
    expect(onlyFiles.map((h) => h.type)).toEqual(["FILE"]);
  });

  it("Bestand nachziehen ist idempotent; Aufräumen entfernt Verweise auf Gelöschtes", async () => {
    const note = await createNote(owner.actor, { projectId: project.id, title: "Alt", content: "" });
    // Wie vor der Einführung: Inhalt ohne Tabellenzeilen.
    const b2 = await createBookmark(owner.actor, { projectId: project.id, url: "https://example.org/b2", title: "B2" });
    await prisma.note.update({ where: { id: note.id }, data: { content: `[b](/verweis/link/${b2.id}) [f](/api/files/${file.id}/content)` } });
    expect(await refsOf(note.id)).toEqual([]);

    await prisma.instanceSetting.deleteMany({ where: { key: PARSER_VERSION_KEY } });
    expect(await referencesUpToDate()).toBe(false);
    expect(typeof (await ensureReferenceBackfill())).toBe("boolean");
    // Nur dieses Projekt: Die Test-Datenbank wird nie geleert; über den ganzen Bestand
    // (tausende Notizen früherer Läufe) lief der Test in die Zeitgrenze.
    const first = await backfillNoteReferences({ batch: 7, projectId: project.id });
    expect(first.notes).toBeGreaterThan(0);
    const after1 = await refsOf(note.id);
    expect(after1).toEqual([`FILE:${file.id}`, `BOOKMARK:${b2.id}`]);
    await backfillNoteReferences({ batch: 3, projectId: project.id });
    expect(await refsOf(note.id)).toEqual(after1);
    await markReferencesUpToDate();
    expect(await referencesUpToDate()).toBe(true);
    expect(await ensureReferenceBackfill()).toBe(false);

    await deleteBookmark(owner.actor, b2.id);
    expect(await removeOrphanReferences(new Date(Date.now() + 1000))).toBeGreaterThanOrEqual(1);
    expect(await refsOf(note.id)).toEqual([`FILE:${file.id}`]);
  });
});

// ── MCP ────────────────────────────────────────────────────────────────────

const URL_MCP = "http://localhost:3460/api/mcp";

async function connect(secretKey: string): Promise<Client> {
  const client = new Client({ name: "vitest", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: (input, init) => handleMcpPost(new Request(input, init)),
    requestInit: { headers: { Authorization: `Bearer ${secretKey}` } },
  });
  await client.connect(transport);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
  const text = res.content.map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join("\n");
  return { text, data: res.structuredContent as Record<string, unknown> | undefined };
}

describe.skipIf(!hasTestDb)("MCP: Verweise und „verwendet in“", () => {
  beforeEach(() => resetMcpLimits());

  it("get_note nennt Verweise (Titel nur lesbar), get_file/get_link/get_diagram nennen lesbare Notizen", async () => {
    const owner = await makeUser();
    const project = await makeProject(owner.user.id, ["a", "b"]);
    const [ta, tb] = project.topics;
    const file = await createFile(owner.actor, { projectId: project.id, topicId: ta.id, name: "bericht.pdf", content: makePdf([["Bericht"]]) });
    const hiddenFile = await createFile(owner.actor, { projectId: project.id, topicId: tb.id, name: "vertraulich.pdf", content: Buffer.from("%PDF") });
    const link = await createBookmark(owner.actor, { projectId: project.id, topicId: ta.id, url: "https://example.org/m", title: "Mcp-Link" });
    const diagram = await createDiagram(owner.actor, { projectId: project.id, topicId: ta.id, title: "Mcp-Grafik", kind: "MERMAID", content: "graph TD; A" });
    const body = `[B](/verweis/datei/${file.id}) [V](/verweis/datei/${hiddenFile.id}) [L](/verweis/link/${link.id}) [G](/verweis/grafik/${diagram.id})`;
    const visible = await createNote(owner.actor, { projectId: project.id, topicId: ta.id, title: "Sichtbare Notiz", content: body });
    await createNote(owner.actor, { projectId: project.id, topicId: tb.id, title: "Unsichtbare Notiz", content: body });
    const key = await createApiKey(owner.actor, { name: "nur a", expiresAt: new Date(Date.now() + 86_400_000), scopes: [{ topicId: ta.id, access: "READ" }] });
    const client = await connect(key.secret);

    const note = await call(client, "get_note", { note_id: visible.id });
    expect(note.text).toContain(`file "bericht.pdf" (id ${file.id})`);
    expect(note.text).toContain(`file ${hiddenFile.id} (not accessible or deleted)`);
    expect(note.text).not.toContain("vertraulich.pdf");
    const refs = note.data?.references as Array<{ type: string; accessible: boolean; title?: string }>;
    expect(refs.map((r) => [r.type, r.accessible, r.title ?? null])).toEqual([
      ["FILE", true, "bericht.pdf"],
      ["FILE", false, null],
      ["BOOKMARK", true, "Mcp-Link"],
      ["DIAGRAM", true, "Mcp-Grafik"],
    ]);

    for (const [tool, args] of [
      ["get_file", { file_id: file.id }],
      ["get_link", { link_id: link.id }],
      ["get_diagram", { diagram_id: diagram.id }],
    ] as const) {
      const r = await call(client, tool, args);
      expect(r.text, tool).toContain(`"Sichtbare Notiz" (note ${visible.id})`);
      expect(r.text, tool).not.toContain("Unsichtbare Notiz");
      expect((r.data?.usedIn as Array<{ id: string }>).map((n) => n.id), tool).toEqual([visible.id]);
    }

    // Verweis aus der Anmerkung einer Aufgabe: Notiz als Fundort, dazu die Aufgabe.
    const todo = await createNote(owner.actor, { projectId: project.id, topicId: ta.id, title: "Mit Aufgabe", content: "- [ ] Lesen" });
    const { id: taskId } = await prisma.task.findFirstOrThrow({ where: { noteId: todo.id } });
    await saveTaskRemark(owner.actor, taskId, { content: `[L](/verweis/link/${link.id})`, baseVersion: 0 });
    const viaRemark = await call(client, "get_link", { link_id: link.id });
    expect(viaRemark.text).toContain(`used in 1 task remark(s): "Lesen" (task ${taskId}, note ${todo.id})`);
    expect((viaRemark.data?.usedIn as Array<{ id: string; task?: unknown }>)[1]).toMatchObject({ id: todo.id, task: { id: taskId, text: "Lesen" } });
    await client.close();
  });
});
