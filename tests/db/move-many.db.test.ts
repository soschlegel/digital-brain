/**
 * Mehrere Einträge auf einmal verschieben (lib/content/move-many.ts) und
 * MCP `move_items`: gemischte Auswahl, Teilfehler (Recht, Archiv, fehlende
 * Id, schon dort), Vorschau = Ergebnis des echten Laufs, Ziel ohne Recht,
 * privates Projekt, Anhänge mitnehmen/gemeinsam genutzte Anhänge, Verweise
 * und Stichworte danach intakt, AuditLog mit Sammel-Kennzeichen,
 * MCP mit Vorschau als Standard und Topic-Key, MCP `move_item` mit Anhängen.
 */
import { randomUUID } from "node:crypto";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import pg from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { createBookmark } from "@/lib/bookmarks/service";
import { createFile, moveFile } from "@/lib/content/files";
import { leftAttachments, moveMany, moveNoteWithAttachments, ownAttachmentIds, previewMoveMany, type MoveManyEntry, type MoveManyReport } from "@/lib/content/move-many";
import { NOTE_ATTACHMENT_FOLDER } from "@/lib/content/names";
import { createNote } from "@/lib/content/notes";
import { referenceHref } from "@/lib/content/reference-parse";
import { listReferencingNotes, referenceTarget } from "@/lib/content/references";
import { createDiagram } from "@/lib/diagrams/service";
import { AccessDeniedError, ArchivedProjectError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { setProjectArchived } from "@/lib/projects/archive";
import { setProjectMember } from "@/lib/projects/service";
import { resetRateLimits } from "@/lib/rate-limit";
import { saveTaskRemark } from "@/lib/tasks/remarks";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3722/api/mcp";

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

/** Vergleichbare Kurzform: Status (Vorschau „move“ = Lauf „moved“), Code, Anhänge. */
function shape(r: MoveManyReport) {
  return r.entries.map((e: MoveManyEntry) => ({
    key: `${e.type}:${e.id}`,
    status: e.status === "moved" ? "move" : e.status,
    code: e.code ?? null,
    title: e.title,
    attachments: e.attachments?.moved?.map((a) => a.id) ?? e.attachments?.moving.map((a) => a.id) ?? [],
  }));
}

/** Jede SQL-Anweisung zählen (Prisma spricht über `pg`). */
async function countQueries(fn: () => Promise<unknown>): Promise<number> {
  const query = vi.spyOn(pg.Client.prototype, "query");
  try {
    await fn();
    return query.mock.calls.length;
  } finally {
    query.mockRestore();
  }
}

const PNG = Buffer.from("89504e470d0a1a0a", "hex");

describe.skipIf(!hasTestDb)("Mehrere Einträge verschieben", () => {
  beforeEach(() => {
    resetMcpLimits();
    resetRateLimits();
  });

  it("gemischte Auswahl mit Teilfehlern: Vorschau ändert nichts und entspricht dem echten Lauf; Verweise, Stichworte, Audit", async () => {
    const owner = await makeUser();
    const me = await makeUser();
    const a = await makeProject(owner.user.id, ["braindump"]);
    const b = await makeProject(owner.user.id, ["ziel"]);
    const arch = await makeProject(owner.user.id);
    const ro = await makeProject(owner.user.id);
    for (const p of [a, b, arch]) await setProjectMember(owner.actor, p.id, me.user.id, "EDITOR");
    await setProjectMember(owner.actor, ro.id, me.user.id, "VIEWER");
    const dump = { projectId: a.id, topicId: a.topics[0].id };
    const ziel = { projectId: b.id, topicId: b.topics[0].id };

    const link = await createBookmark(me.actor, { ...dump, url: "https://example.org/x", title: "Ein Link" });
    const note = await createNote(me.actor, { ...dump, title: "Idee", content: `#idee\n\nSiehe [Link](${referenceHref({ type: "BOOKMARK", id: link.id })})` });
    const file = await createFile(me.actor, { ...dump, folder: "Belege", name: "rechnung.pdf", content: Buffer.from("%PDF") });
    const diagram = await createDiagram(me.actor, { ...dump, title: "Skizze", kind: "MERMAID" });
    const already = await createNote(me.actor, { ...ziel, title: "Schon da", content: "" });
    const archived = await createNote(owner.actor, { projectId: arch.id, title: "Im Archiv", content: "" });
    await setProjectArchived(owner.actor, arch.id, true);
    const readOnly = await createNote(owner.actor, { projectId: ro.id, title: "Nur lesen", content: "" });
    const secret = await createNote(owner.actor, { projectId: (await makeProject(owner.user.id)).id, title: "Unsichtbar", content: "" });
    // Wer auf den Link verweist und am alten Ort bleibt: Hinweis „used-in-left“.
    await createNote(me.actor, { ...dump, title: "Bleibt", content: `[L](${referenceHref({ type: "BOOKMARK", id: link.id })})` });

    const items = [
      { type: "note", id: note.id },
      { type: "link", id: link.id },
      { type: "file", id: file.id },
      { type: "diagram", id: diagram.id },
      { type: "note", id: already.id },
      { type: "note", id: archived.id },
      { type: "note", id: readOnly.id },
      { type: "note", id: secret.id },
      { type: "note", id: "gibt-es-nicht" },
      { type: "note", id: note.id }, // doppelt → einmal
    ] as const;
    const input = { items: [...items], target: ziel };

    const preview = await previewMoveMany(me.actor, input);
    expect(preview.preview).toBe(true);
    expect(preview.entries).toHaveLength(9);
    expect(preview.counts).toEqual({ move: 4, here: 1, rejected: 4, attachments: 0 });
    const byId = new Map(preview.entries.map((e) => [e.id, e]));
    expect(byId.get(archived.id)).toMatchObject({ status: "rejected", code: "ARCHIVED", title: "Im Archiv" });
    expect(byId.get(readOnly.id)).toMatchObject({ status: "rejected", code: "FORBIDDEN", title: "Nur lesen" });
    // Unsichtbares und Fehlendes: gleicher Code, kein Titel (keine Auskunft).
    expect(byId.get(secret.id)).toMatchObject({ status: "rejected", code: "NOT_FOUND", title: null });
    expect(byId.get("gibt-es-nicht")).toMatchObject({ status: "rejected", code: "NOT_FOUND", title: null });
    expect(byId.get(already.id)).toMatchObject({ status: "here" });
    // Folgen: Projektwechsel; der Link wird von einer zurückbleibenden Notiz verwendet;
    // die Notiz verweist auf den Link, der mitwandert → kein „references-left“.
    expect(byId.get(note.id)!.effects.map((f) => f.kind)).toEqual(["cross-project"]);
    expect(byId.get(link.id)!.effects.map((f) => f.kind)).toEqual(["cross-project", "used-in-left"]);
    // Nichts geändert.
    expect((await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).projectId).toBe(a.id);
    expect(await prisma.auditLog.count({ where: { action: { in: ["note.move", "bookmark.move", "file.move", "diagram.move"] }, entityId: { in: [note.id, link.id, file.id, diagram.id] } } })).toBe(0);

    const run = await moveMany(me.actor, input);
    expect(run.preview).toBe(false);
    expect(shape(run)).toEqual(shape(preview));
    expect(run.counts).toEqual(preview.counts);

    for (const [table, id] of [
      ["note", note.id],
      ["bookmark", link.id],
      ["fileEntry", file.id],
      ["diagram", diagram.id],
    ] as const) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Tabellenname aus fester Liste
      const row = await (prisma[table] as any).findUniqueOrThrow({ where: { id } });
      expect([row.projectId, row.topicId]).toEqual([b.id, b.topics[0].id]);
    }
    // Datei behält ihren Ordner; Abgelehntes bleibt.
    expect((await prisma.fileEntry.findUniqueOrThrow({ where: { id: file.id } })).folder).toBe("Belege");
    expect((await prisma.note.findUniqueOrThrow({ where: { id: archived.id } })).projectId).toBe(arch.id);
    expect((await prisma.note.findUniqueOrThrow({ where: { id: readOnly.id } })).projectId).toBe(ro.id);

    // Verweise und Stichworte intakt.
    expect(await prisma.noteReference.count({ where: { noteId: note.id } })).toBe(1);
    expect(await referenceTarget(me.actor, { type: "BOOKMARK", id: link.id })).toContain(`/projekte/${b.slug}/topics/ziel/links/${link.id}`);
    expect((await listReferencingNotes(me.actor, { type: "BOOKMARK", id: link.id })).map((n) => n.title).sort()).toEqual(["Bleibt", "Idee"]);
    const tags = await prisma.sourceTag.findMany({ where: { sourceType: "NOTE", sourceId: note.id } });
    expect(tags.map((t) => [t.key, t.projectId, t.topicId])).toEqual([["idee", b.id, b.topics[0].id]]);

    // Audit je Eintrag mit Sammel-Kennzeichen und gemeinsamer Kennung.
    const logs = await prisma.auditLog.findMany({ where: { entityId: { in: [note.id, link.id, file.id, diagram.id] }, action: { endsWith: ".move" } } });
    expect(logs).toHaveLength(4);
    for (const l of logs) expect(l.details).toMatchObject({ bulk: true, bulkId: run.bulkId, crossProject: true });
  });

  it("Ziel ohne Schreibrecht, unbekannt oder archiviert: ganzer Vorgang abgelehnt, nichts bewegt", async () => {
    const owner = await makeUser();
    const me = await makeUser();
    const a = await makeProject(owner.user.id);
    const ro = await makeProject(owner.user.id);
    const arch = await makeProject(owner.user.id);
    await setProjectMember(owner.actor, a.id, me.user.id, "EDITOR");
    await setProjectMember(owner.actor, ro.id, me.user.id, "VIEWER");
    await setProjectMember(owner.actor, arch.id, me.user.id, "EDITOR");
    await setProjectArchived(owner.actor, arch.id, true);
    const note = await createNote(me.actor, { projectId: a.id, title: "N", content: "" });
    const items = [{ type: "note" as const, id: note.id }];
    await expect(previewMoveMany(me.actor, { items, target: { projectId: ro.id, topicId: null } })).rejects.toBeInstanceOf(NotFoundError);
    await expect(moveMany(me.actor, { items, target: { projectId: ro.id, topicId: null } })).rejects.toBeInstanceOf(NotFoundError);
    await expect(moveMany(me.actor, { items, target: { projectId: "gibt-es-nicht", topicId: null } })).rejects.toBeInstanceOf(NotFoundError);
    await expect(moveMany(me.actor, { items, target: { projectId: arch.id, topicId: null } })).rejects.toBeInstanceOf(ArchivedProjectError);
    // Topic eines anderen Projekts als Ziel.
    const other = await makeProject(owner.user.id, ["t"]);
    await expect(moveMany(me.actor, { items, target: { projectId: a.id, topicId: other.topics[0].id } })).rejects.toBeInstanceOf(NotFoundError);
    // Zu viele Einträge.
    await expect(previewMoveMany(me.actor, { items: Array.from({ length: 101 }, () => ({ type: "note" as const, id: note.id })), target: { projectId: a.id, topicId: null } })).rejects.toThrow(/Höchstens 100/);
    expect((await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).projectId).toBe(a.id);
  });

  it("privates Projekt und öffentliche Links: Hinweise in der Vorschau, Link erlischt", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id);
    const priv = await prisma.project.create({ data: { slug: `priv-${randomUUID().slice(0, 8)}`, name: "Privat", ownerId: user.id, isPrivate: true } });
    const note = await createNote(actor, { projectId: a.id, title: "Geteilt", content: "" });
    const share = await prisma.publicShare.create({ data: { kind: "NOTE", noteId: note.id, projectId: a.id, tokenHash: randomUUID(), createdById: user.id } });
    const items = [{ type: "note" as const, id: note.id }];
    const p = await previewMoveMany(actor, { items, target: { projectId: priv.id, topicId: null } });
    expect(p.entries[0].effects.map((f) => f.kind)).toEqual(["cross-project", "private-project", "public-shares-end"]);
    expect(p.target).toMatchObject({ isPrivate: true, label: "Privat" });
    const r = await moveMany(actor, { items, target: { projectId: priv.id, topicId: null } });
    expect(r.entries[0].status).toBe("moved");
    expect((await prisma.publicShare.findUniqueOrThrow({ where: { id: share.id } })).endReason).toBe("MOVED");
  });

  it("gleiches Projekt, Topic mit eigenen Rollen: Vorschau weist auf andere Leser hin; ohne eigene Rollen kein Hinweis", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const p = await makeProject(owner.user.id);
    const offen = await prisma.topic.create({ data: { projectId: p.id, name: "Offen", slug: `offen-${randomUUID().slice(0, 8)}` } });
    const eng = await prisma.topic.create({ data: { projectId: p.id, name: "Eng", slug: `eng-${randomUUID().slice(0, 8)}` } });
    const note = await createNote(owner.actor, { projectId: p.id, title: "Wandert", content: "Text" });
    const kinds = async (topicId: string) => (await previewMoveMany(owner.actor, { items: [{ type: "note", id: note.id }], target: { projectId: p.id, topicId } })).entries[0].effects.map((f) => f.kind);
    expect(await kinds(offen.id)).toEqual([]);
    expect(await kinds(eng.id)).toEqual([]);
    await prisma.topicMember.create({ data: { topicId: eng.id, userId: other.user.id, role: "NONE" } });
    expect(await kinds(eng.id)).toEqual(["topic-access"]);
    expect(await kinds(offen.id)).toEqual([]);
  });

  it("Anhänge: nur selbst genutzte wandern mit, Einbettung bleibt gültig; gemeinsam genutzte, ausgeschaltete und Namensgleiche bleiben", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id, ["braindump"]);
    const b = await makeProject(user.id, ["ziel"]);
    const dump = { projectId: a.id, topicId: a.topics[0].id };
    const ziel = { projectId: b.id, topicId: b.topics[0].id };
    const att = (name: string) => createFile(actor, { ...dump, folder: NOTE_ATTACHMENT_FOLDER, name, content: PNG });
    const own = await att("eigen.png");
    const shared = await att("gemeinsam.png");
    const clash = await att("gleich.png");
    await createFile(actor, { ...ziel, folder: NOTE_ATTACHMENT_FOLDER, name: "gleich.png", content: PNG });
    const elsewhere = await createFile(actor, { ...dump, folder: "Fotos", name: "foto.png", content: PNG });
    const content = [own, shared, clash, elsewhere].map((f) => `![${f.name}](/api/files/${f.id}/content)`).join("\n");
    const note = await createNote(actor, { ...dump, title: "Mit Bildern", content });
    await createNote(actor, { ...dump, title: "Nutzt mit", content: `![x](/api/files/${shared.id}/content)` });
    const items = [{ type: "note" as const, id: note.id }];

    const p = await previewMoveMany(actor, { items, target: ziel });
    const e = p.entries[0];
    expect(e.attachments!.moving.map((x) => x.id)).toEqual([own.id]);
    expect(e.attachments!.staying.map((x) => [x.id, x.why])).toEqual([
      [shared.id, "shared"],
      [clash.id, "blocked"],
    ]);
    expect(e.effects.map((f) => f.kind)).toEqual(["cross-project", "attachments-move", "attachment-stays", "attachment-stays", "references-left"]);
    // „references-left“ zählt das Bild im Ordner „Fotos“ und die beiden bleibenden Anhänge.
    expect(e.effects.find((f) => f.kind === "references-left")!.count).toBe(3);
    expect(p.counts.attachments).toBe(1);

    // Ausgeschaltet: nichts wandert mit.
    const off = await previewMoveMany(actor, { items, target: ziel, takeAttachments: false });
    expect(off.entries[0].attachments!.moving).toEqual([]);
    expect(off.entries[0].attachments!.staying.map((x) => x.why)).toEqual(["off", "shared", "off"]);

    const r = await moveMany(actor, { items, target: ziel });
    expect(shape(r)).toEqual(shape(p));
    expect(r.entries[0].attachments!.moved!.map((x) => x.id)).toEqual([own.id]);
    const ownRow = await prisma.fileEntry.findUniqueOrThrow({ where: { id: own.id } });
    expect([ownRow.projectId, ownRow.topicId, ownRow.folder]).toEqual([b.id, b.topics[0].id, NOTE_ATTACHMENT_FOLDER]);
    for (const f of [shared, clash, elsewhere]) expect((await prisma.fileEntry.findUniqueOrThrow({ where: { id: f.id } })).projectId).toBe(a.id);
    // Einbettung unverändert (id-basiert), Verweise vollständig.
    expect((await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).content).toBe(content);
    expect(await prisma.noteReference.count({ where: { noteId: note.id } })).toBe(4);
    expect(await referenceTarget(actor, { type: "FILE", id: own.id })).toContain(`/projekte/${b.slug}/topics/ziel/dateien/${own.id}`);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "file.move", entityId: own.id } });
    expect(log.details).toMatchObject({ bulk: true, bulkId: r.bulkId, attachmentOf: note.id });
  });

  it("Einzel-Verschieben nimmt eigene Anhänge mit (gleiches und anderes Projekt); ohne Recht am Ziel bleibt alles", async () => {
    const owner = await makeUser();
    const me = await makeUser();
    const a = await makeProject(owner.user.id, ["eins", "gesperrt"]);
    const b = await makeProject(owner.user.id);
    const fremd = await makeProject(owner.user.id);
    for (const p of [a, b]) await setProjectMember(owner.actor, p.id, me.user.id, "EDITOR");
    const eins = a.topics.find((t) => t.slug === "eins")!;
    const gesperrt = a.topics.find((t) => t.slug === "gesperrt")!;
    await prisma.topicMember.create({ data: { topicId: gesperrt.id, userId: me.user.id, role: "VIEWER" } });
    const att = (name: string) => createFile(me.actor, { projectId: a.id, folder: NOTE_ATTACHMENT_FOLDER, name, content: PNG });
    const own = await att("eigen.png");
    const shared = await att("gemeinsam.png");
    const clash = await att("gleich.png");
    await createFile(me.actor, { projectId: b.id, folder: NOTE_ATTACHMENT_FOLDER, name: "gleich.png", content: PNG });
    const note = await createNote(me.actor, { projectId: a.id, title: "Mit Bildern", content: [own, shared, clash].map((f) => `![x](/api/files/${f.id}/content)`).join("\n") });
    await createNote(me.actor, { projectId: a.id, title: "Nutzt mit", content: `![x](/api/files/${shared.id}/content)` });
    const places = async () => {
      const rows = await prisma.fileEntry.findMany({ where: { id: { in: [own.id, shared.id, clash.id] } }, select: { id: true, projectId: true, topicId: true } });
      const n = await prisma.note.findUniqueOrThrow({ where: { id: note.id } });
      const at = (r: { projectId: string; topicId: string | null }) => `${r.projectId}|${r.topicId ?? ""}`;
      const of = (id: string) => at(rows.find((r) => r.id === id)!);
      return { note: at(n), own: of(own.id), shared: of(shared.id), clash: of(clash.id) };
    };
    expect((await ownAttachmentIds(note)).sort()).toEqual([own.id, clash.id].sort());

    // Kein Schreibrecht am Ziel: Fehler wie bisher, nichts bewegt.
    const start = await places();
    await expect(moveNoteWithAttachments(me.actor, note.id, { topicId: gesperrt.id })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(moveNoteWithAttachments(me.actor, note.id, { projectId: fremd.id, topicId: null })).rejects.toBeInstanceOf(NotFoundError);
    expect(await places()).toEqual(start);

    // Im selben Projekt (Formular ohne Projekt): eigene wandern mit, gemeinsam genutzte bleiben.
    const r1 = await moveNoteWithAttachments(me.actor, note.id, { topicId: eins.id });
    expect(r1.moved.map((x) => x.id).sort()).toEqual([own.id, clash.id].sort());
    expect(r1.failed).toEqual([]);
    expect(r1.shared.map((x) => x.id)).toEqual([shared.id]);
    expect((await leftAttachments(me.actor, { id: note.id, projectId: a.id, topicId: eins.id }, [own.id, shared.id])).map((x) => [x.id, x.why])).toEqual([[shared.id, "shared"]]);
    const atEins = `${a.id}|${eins.id}`;
    expect(await places()).toEqual({ note: atEins, own: atEins, shared: `${a.id}|`, clash: atEins });

    // Anderes Projekt: Namensgleiches am Ziel bleibt, hält die Notiz aber nicht auf.
    const r2 = await moveNoteWithAttachments(me.actor, note.id, { projectId: b.id, topicId: null });
    expect(r2.moved.map((x) => x.id)).toEqual([own.id]);
    expect(r2.failed).toMatchObject([{ id: clash.id, name: "gleich.png", reason: expect.stringContaining("gibt es am Ziel") }]);
    expect(r2.shared).toEqual([]);
    expect(await places()).toEqual({ note: `${b.id}|`, own: `${b.id}|`, shared: `${a.id}|`, clash: atEins });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "file.move", entityId: own.id }, orderBy: { createdAt: "desc" } });
    expect(log.details).toMatchObject({ attachmentOf: note.id, crossProject: true });

    // Meldung am neuen Ort: nur, was die Notiz nutzt und wirklich woanders liegt, mit Grund — für Leser beider Orte.
    const at = { id: note.id, projectId: b.id, topicId: null };
    const foreign = await att("fremd.png");
    const asked = [own.id, shared.id, clash.id, foreign.id, "gibtesnicht"];
    const left = await leftAttachments(me.actor, at, asked);
    expect(left.map((x) => [x.name, x.why])).toEqual([["gemeinsam.png", "shared"], ["gleich.png", "name"]]);
    expect(left[1].href).toBe(`/projekte/${a.slug}/topics/eins/dateien/${clash.id}`);
    const onlyTarget = await makeUser();
    await setProjectMember(owner.actor, b.id, onlyTarget.user.id, "VIEWER");
    expect(await leftAttachments(onlyTarget.actor, at, asked)).toEqual([]);
    // Nachgezogen (umbenannt und verschoben): Die Meldung fällt beim nächsten Laden weg.
    await prisma.fileEntry.update({ where: { id: clash.id }, data: { name: "anders.png" } });
    expect((await leftAttachments(me.actor, at, [clash.id])).map((x) => x.why)).toEqual(["error"]);
    await moveFile(me.actor, clash.id, { projectId: b.id, topicId: null });
    expect(await leftAttachments(me.actor, at, [clash.id])).toEqual([]);
  });

  it("Anhang, den die Anmerkung einer anderen Notiz verlinkt, gilt als gemeinsam genutzt; „used-in-left“ zählt sie mit", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id);
    const b = await makeProject(user.id);
    const file = await createFile(actor, { projectId: a.id, folder: NOTE_ATTACHMENT_FOLDER, name: "plan.png", content: PNG });
    const note = await createNote(actor, { projectId: a.id, title: "Mit Bild", content: `![x](/api/files/${file.id}/content)` });
    const other = await createNote(actor, { projectId: a.id, title: "Mit Aufgabe", content: "- [ ] Bauen" });
    const { id: taskId } = await prisma.task.findFirstOrThrow({ where: { noteId: other.id } });
    await saveTaskRemark(actor, taskId, { content: `[Plan](${referenceHref({ type: "FILE", id: file.id })}) [Notiz](${referenceHref({ type: "NOTE", id: note.id })})`, baseVersion: 0 });
    const [entry] = (await previewMoveMany(actor, { items: [{ type: "note", id: note.id }], target: { projectId: b.id, topicId: null } })).entries;
    expect(entry.attachments!.moving).toEqual([]);
    expect(entry.attachments!.staying.map((x) => x.why)).toEqual(["shared"]);
    expect(entry.effects.find((f) => f.kind === "used-in-left")).toMatchObject({ count: 1 });
  });

  it("viele Anhänge: gleiche Auswahl wie einzeln gezählt, und die Zahl der Abfragen wächst nicht mit", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id);
    const att = (name: string) => createFile(actor, { projectId: a.id, folder: NOTE_ATTACHMENT_FOLDER, name, content: PNG });
    const embed = (files: Array<{ id: string }>) => files.map((f) => `![x](/api/files/${f.id}/content)`).join("\n");
    const files = [];
    for (let i = 0; i < 12; i++) files.push(await att(`bild-${i}.png`));
    const many = await createNote(actor, { projectId: a.id, title: "Viele", content: embed(files) });
    const single = await att("einzeln.png");
    const one = await createNote(actor, { projectId: a.id, title: "Einer", content: embed([single]) });
    // 0–2 nutzt eine andere Notiz, 2–4 die Anmerkung einer anderen Notiz.
    await createNote(actor, { projectId: a.id, title: "Nutzt mit", content: embed(files.slice(0, 3)) });
    const other = await createNote(actor, { projectId: a.id, title: "Mit Anmerkung", content: "- [ ] Bauen" });
    const { id: taskId } = await prisma.task.findFirstOrThrow({ where: { noteId: other.id } });
    await saveTaskRemark(actor, taskId, { content: files.slice(2, 5).map((f) => `[x](${referenceHref({ type: "FILE", id: f.id })})`).join(" "), baseVersion: 0 });

    const expected: string[] = [];
    for (const f of files) {
      const stay = { notIn: [many.id] };
      const others = await prisma.noteReference.count({ where: { targetType: "FILE", targetId: f.id, noteId: stay } });
      const remarks = await prisma.taskRemarkReference.count({ where: { targetType: "FILE", targetId: f.id, remark: { noteId: stay } } });
      if (others + remarks === 0) expected.push(f.id);
    }
    expect(expected.sort()).toEqual(files.slice(5).map((f) => f.id).sort());
    expect((await ownAttachmentIds(many)).sort()).toEqual(expected);

    const forOne = await countQueries(() => ownAttachmentIds(one));
    expect(forOne).toBeGreaterThan(0);
    expect(await countQueries(() => ownAttachmentIds(many))).toBe(forOne);
  });

  it("zwei Notizen mit demselben Anhang wandern gemeinsam: der Anhang geht einmal mit", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id);
    const b = await makeProject(user.id);
    const img = await createFile(actor, { projectId: a.id, folder: NOTE_ATTACHMENT_FOLDER, name: "bild.png", content: PNG });
    const n1 = await createNote(actor, { projectId: a.id, title: "Eins", content: `![b](/api/files/${img.id}/content)` });
    const n2 = await createNote(actor, { projectId: a.id, title: "Zwei", content: `![b](/api/files/${img.id}/content)` });
    const r = await moveMany(actor, { items: [{ type: "note", id: n1.id }, { type: "note", id: n2.id }], target: { projectId: b.id, topicId: null } });
    expect(r.counts).toMatchObject({ move: 2, attachments: 1 });
    expect((await prisma.fileEntry.findUniqueOrThrow({ where: { id: img.id } })).projectId).toBe(b.id);
  });

  it("MCP move_item: Notiz nimmt eigene Anhänge mit; gemeinsam genutzte (auch von unlesbaren Notizen) und namensgleiche bleiben, mit Grund", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id, ["eins", "zwei", "geheim"]);
    const topic = (slug: string) => a.topics.find((t) => t.slug === slug)!;
    const [eins, zwei, geheim] = ["eins", "zwei", "geheim"].map(topic);
    const att = (name: string, topicId = eins.id) => createFile(actor, { projectId: a.id, topicId, folder: NOTE_ATTACHMENT_FOLDER, name, content: PNG });
    const own = await att("eigen.png");
    const shared = await att("gemeinsam.png");
    const clash = await att("gleich.png");
    await att("gleich.png", zwei.id);
    const embed = (...files: Array<{ id: string }>) => files.map((f) => `![x](/api/files/${f.id}/content)`).join("\n");
    const note = await createNote(actor, { projectId: a.id, topicId: eins.id, title: "Mit Bildern", content: embed(own, shared, clash) });
    // Die andere Notiz liegt außerhalb der Key-Scopes: Sie zählt trotzdem (Entscheidung des Eigentümers).
    await createNote(actor, { projectId: a.id, topicId: geheim.id, title: "Unlesbar für den Key", content: embed(shared) });

    const key = await createApiKey(actor, { name: "topics", expiresAt: null, scopes: [{ topicId: eins.id, access: "WRITE" }, { topicId: zwei.id, access: "WRITE" }] });
    const client = await connect(key.secret);
    expect(client.getInstructions()).toContain("A note takes along the attachments only it uses");
    const topics = async () => {
      const files = await prisma.fileEntry.findMany({ where: { id: { in: [own.id, shared.id, clash.id] } }, select: { id: true, topicId: true } });
      const n = await prisma.note.findUniqueOrThrow({ where: { id: note.id } });
      return [n.topicId, ...[own, shared, clash].map((f) => files.find((x) => x.id === f.id)!.topicId)];
    };

    // Ziel außerhalb der Scopes oder veraltete Version: nichts bewegt, auch kein Anhang.
    const args = { type: "note", id: note.id, target_project: a.slug };
    expect((await call(client, "move_item", { ...args, target_topic: "geheim" })).text).toContain("[NOT_FOUND]");
    expect((await call(client, "move_item", { ...args, target_topic: "zwei", base_version: 9 })).text).toContain("[CONFLICT]");
    expect(await topics()).toEqual([eins.id, eins.id, eins.id, eins.id]);

    const ok = await call(client, "move_item", { ...args, target_topic: "zwei", base_version: note.version });
    expect(ok.isError).toBeFalsy();
    expect(await topics()).toEqual([zwei.id, zwei.id, eins.id, eins.id]);
    expect(ok.structuredContent).toMatchObject({
      attachments: {
        moved: [{ id: own.id, name: "eigen.png" }],
        stayed: [
          { id: shared.id, name: "gemeinsam.png", why: "shared", reason: expect.stringContaining("auch in anderen Notizen") },
          { id: clash.id, name: "gleich.png", why: "failed", reason: expect.stringContaining("gibt es am Ziel") },
        ],
      },
    });
    expect(ok.text).toContain(`Attachments moved along: "eigen.png" (id ${own.id}).`);
    expect(ok.text).toContain(`Attachment stayed at the old place (id ${shared.id}): Anhang „gemeinsam.png“`);
    // Der Grund verrät nichts über die unlesbare Notiz.
    expect(ok.text).not.toContain("Unlesbar für den Key");
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "file.move", entityId: own.id } });
    expect(log).toMatchObject({ channel: "API_KEY", details: { attachmentOf: note.id } });

    // Andere Arten: ohne Angabe zu Anhängen.
    const link = await createBookmark(actor, { projectId: a.id, topicId: eins.id, url: "https://example.org/x", title: "Link" });
    const r = await call(client, "move_item", { type: "link", id: link.id, target_project: a.slug, target_topic: "zwei" });
    expect(r.structuredContent).not.toHaveProperty("attachments");
    await client.close();
  });

  it("MCP move_items: Vorschau als Standard, echtes Verschieben nur mit preview=false; Topic-Key", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id, ["eins", "zwei", "drei"]);
    const [eins, zwei, drei] = a.topics.sort((x, y) => ["eins", "zwei", "drei"].indexOf(x.slug) - ["eins", "zwei", "drei"].indexOf(y.slug));
    const n1 = await createNote(actor, { projectId: a.id, topicId: eins.id, title: "Erste", content: "" });
    const l1 = await createBookmark(actor, { projectId: a.id, topicId: eins.id, url: "https://example.org/m", title: "Link" });
    const n3 = await createNote(actor, { projectId: a.id, topicId: drei.id, title: "Fremd", content: "" });

    // Nur-Lese-Key: kein move_items.
    const roKey = await createApiKey(actor, { name: "lesen", expiresAt: null, scopes: [{ projectId: a.id, access: "READ" }] });
    const c0 = await connect(roKey.secret);
    expect((await c0.listTools()).tools.map((t) => t.name)).not.toContain("move_items");
    await c0.close();

    const key = await createApiKey(actor, {
      name: "topics",
      expiresAt: null,
      scopes: [
        { topicId: eins.id, access: "WRITE" },
        { topicId: zwei.id, access: "WRITE" },
      ],
    });
    expect(await actorFromApiKey(key.secret)).not.toBeNull();
    const client = await connect(key.secret);
    const tool = (await client.listTools()).tools.find((t) => t.name === "move_items");
    expect(tool?.description).toMatch(/only do this when the user explicitly asks to move/i);

    const items = [
      { type: "note", id: n1.id },
      { type: "link", id: l1.id },
      { type: "note", id: n3.id },
    ];
    const pv = await call(client, "move_items", { items, target_project: a.slug, target_topic: "zwei" });
    expect(pv.isError).toBeFalsy();
    expect(pv.text).toContain("PREVIEW — nothing was moved");
    expect(pv.structuredContent).toMatchObject({ preview: true, counts: { move: 2, rejected: 1 } });
    // Außerhalb der Key-Scopes: wie unbekannt.
    expect((pv.structuredContent as { items: Array<{ id: string; code?: string }> }).items.find((i) => i.id === n3.id)?.code).toBe("NOT_FOUND");
    expect((await prisma.note.findUniqueOrThrow({ where: { id: n1.id } })).topicId).toBe(eins.id);

    // Ziel außerhalb der Scopes → ganzer Aufruf NOT_FOUND.
    const outside = await call(client, "move_items", { items, target_project: a.slug, target_topic: "drei", preview: false });
    expect(outside.isError).toBe(true);
    expect(outside.text).toContain("[NOT_FOUND]");

    const run = await call(client, "move_items", { items, target_project: a.slug, target_topic: "zwei", preview: false });
    expect(run.isError).toBeFalsy();
    expect(run.structuredContent).toMatchObject({ preview: false, counts: { move: 2, rejected: 1 } });
    expect((await prisma.note.findUniqueOrThrow({ where: { id: n1.id } })).topicId).toBe(zwei.id);
    expect((await prisma.bookmark.findUniqueOrThrow({ where: { id: l1.id } })).topicId).toBe(zwei.id);
    expect((await prisma.note.findUniqueOrThrow({ where: { id: n3.id } })).topicId).toBe(drei.id);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "note.move", entityId: n1.id } });
    expect(log.channel).toBe("API_KEY");
    expect(log.details).toMatchObject({ bulk: true, fromTopicId: eins.id, toTopicId: zwei.id });
    await client.close();
  });
});
