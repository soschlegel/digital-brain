/**
 * Eingang durchsehen (Wunsch „‚Im Eingang‘ und ‚einsortiert‘ unterscheiden“)
 * gegen die Testdatenbank: neu/gesichtet ohne Version und mit Audit, Rechte
 * (EDITOR/VIEWER/Fremde/Archiv), Verschieben heraus und zurück, Löschen, Ort
 * wird bzw. ist nicht mehr Eingang, Hilfsdateien, „alles bisherige“,
 * Listenfilter und MCP (list_inbox, mark_inbox_reviewed, list_* mit
 * `inbox`) mit Topic-Scope-Key und Lese-Key, ohne fremde Titel.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import { createApiKey } from "@/lib/auth/api-keys";
import { createBookmark, listBookmarksAtPlaces, moveBookmark } from "@/lib/bookmarks/service";
import { setCaptureInbox } from "@/lib/capture/settings";
import { createFile, deleteFile, listFilesAtPlaces, moveFile } from "@/lib/content/files";
import { moveMany } from "@/lib/content/move-many";
import { createNote, deleteNote, listNotesAtPlaces, moveNote, updateNote } from "@/lib/content/notes";
import { referenceMarkdown } from "@/lib/content/reference-parse";
import { createDiagram, listDiagramsAtPlaces, moveDiagram, pageDiagrams, renameDiagram } from "@/lib/diagrams/service";
import { buildExportPlan } from "@/lib/export/service";
import { inboxStatesOf, inboxSummaryAt, listInbox, markAllInboxReviewed, markInbox, markInboxOne } from "@/lib/inbox/service";
import { targetValue } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";
import { setProjectArchived } from "@/lib/projects/archive";
import { setProjectMember, setTopicMember } from "@/lib/projects/service";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3463/api/mcp";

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
  return { ...res, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n"), data: res.structuredContent as Record<string, unknown> | undefined };
}

/** Anna führt das Topic „braindump“ als Eingang; „ablage“ ist ein normaler Ort, „geheim“ sieht Bert nicht. */
async function setup() {
  const u = randomUUID().slice(0, 6);
  const anna = await makeUser();
  const bert = await makeUser();
  const project = await makeProject(anna.user.id, ["ablage", "braindump", "geheim"]);
  const [ablage, braindump, geheim] = project.topics;
  await setProjectMember(anna.actor, project.id, bert.user.id, "VIEWER");
  await setTopicMember(anna.actor, geheim.id, bert.user.id, "NONE");
  const inbox = { projectId: project.id, topicId: braindump.id };
  await setCaptureInbox(anna.actor, targetValue(project.id, braindump.id));
  const note = await createNote(anna.actor, { ...inbox, title: `Idee ${u}`, content: "Ein Gedanke zum Garten." });
  const link = await createBookmark(anna.actor, { ...inbox, url: `https://example.org/${u}`, title: `Rezept ${u}`, description: "Kürbissuppe" });
  const file = await createFile(anna.actor, { ...inbox, name: `scan-${u}.txt`, content: Buffer.from("Scan") });
  return { u, anna, bert, project, ablage, braindump, geheim, inbox, note, link, file };
}

describe.skipIf(!hasTestDb)("Eingang durchsehen mit Datenbank", () => {
  beforeEach(() => resetMcpLimits());

  it("neu bis gesichtet: keine Version, updatedAt bleibt, Audit; wieder neu; Bearbeiten lässt gesichtet", async () => {
    const s = await setup();
    expect([...(await inboxStatesOf("note", [s.note.id])).values()]).toEqual(["new"]);
    expect((await inboxSummaryAt(s.anna.actor, s.inbox))?.newCounts).toEqual({ note: 1, link: 1, file: 1, diagram: 0 });
    const before = await prisma.note.findUniqueOrThrow({ where: { id: s.note.id } });

    const r = await markInbox(s.anna.actor, { items: [{ type: "note", id: s.note.id }, { type: "link", id: s.link.id }, { type: "file", id: s.file.id }], reviewed: true });
    expect([r.changed.length, r.unchanged.length, r.rejected.length]).toEqual([3, 0, 0]);
    const after = await prisma.note.findUniqueOrThrow({ where: { id: s.note.id } });
    expect(after.inboxReviewedAt).not.toBeNull();
    expect(after.inboxReviewedById).toBe(s.anna.user.id);
    expect(after.version).toBe(before.version);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(await prisma.auditLog.count({ where: { action: "inbox.reviewed", entityId: { in: [s.note.id, s.link.id, s.file.id] } } })).toBe(3);
    expect((await inboxSummaryAt(s.anna.actor, s.inbox))?.newCounts).toEqual({ note: 0, link: 0, file: 0, diagram: 0 });

    // Noch einmal: nichts geändert, kein weiterer Audit-Eintrag.
    const again = await markInbox(s.anna.actor, { items: [{ type: "note", id: s.note.id }], reviewed: true });
    expect(again.unchanged).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { action: "inbox.reviewed", entityId: s.note.id } })).toBe(1);

    // Bearbeiten ändert nichts am Vermerk.
    await updateNote(s.anna.actor, s.note.id, { content: "Neuer Text", baseVersion: after.version });
    expect((await inboxStatesOf("note", [s.note.id])).get(s.note.id)).toBe("reviewed");

    expect(await markInboxOne(s.anna.actor, "note", s.note.id, false)).toBe(true);
    expect((await inboxStatesOf("note", [s.note.id])).get(s.note.id)).toBe("new");
    expect(await prisma.auditLog.count({ where: { action: "inbox.unreviewed", entityId: s.note.id } })).toBe(1);
  });

  it("Rechte: VIEWER und Fremde nicht, Archiv niemand; außerhalb eines Eingangs abgelehnt", async () => {
    const s = await setup();
    const stranger = await makeUser();
    const v = await markInbox(s.bert.actor, { items: [{ type: "note", id: s.note.id }], reviewed: true });
    expect(v.rejected.map((x) => x.code)).toEqual(["FORBIDDEN"]);
    const f = await markInbox(stranger.actor, { items: [{ type: "note", id: s.note.id }], reviewed: true });
    expect(f.rejected).toEqual([{ type: "note", id: s.note.id, code: "NOT_FOUND", reason: expect.any(String) }]);
    // Bert sieht den Status (Leserecht), ändern kann er ihn nicht.
    expect((await inboxSummaryAt(s.bert.actor, s.inbox))?.newCounts.note).toBe(1);

    const elsewhere = await createNote(s.anna.actor, { projectId: s.project.id, topicId: s.ablage.id, title: "Ablage", content: "" });
    expect((await inboxStatesOf("note", [elsewhere.id])).size).toBe(0);
    expect((await markInbox(s.anna.actor, { items: [{ type: "note", id: elsewhere.id }], reviewed: true })).rejected[0].code).toBe("NOT_IN_INBOX");
    expect(await inboxSummaryAt(s.anna.actor, { projectId: s.project.id, topicId: s.ablage.id })).toBeNull();

    await setProjectArchived(s.anna.actor, s.project.id, true);
    expect((await markInbox(s.anna.actor, { items: [{ type: "note", id: s.note.id }], reviewed: true })).rejected[0].code).toBe("ARCHIVED");
    await expect(markAllInboxReviewed(s.anna.actor)).rejects.toThrow();
    expect((await prisma.note.findUniqueOrThrow({ where: { id: s.note.id } })).inboxReviewedAt).toBeNull();
  });

  it("Verschieben heraus = einsortiert (Vermerk verfällt), zurück = wieder neu; Ordnerwechsel behält; Löschen", async () => {
    const s = await setup();
    await markInbox(s.anna.actor, { items: [{ type: "note", id: s.note.id }, { type: "link", id: s.link.id }, { type: "file", id: s.file.id }], reviewed: true });
    const ablage = { projectId: s.project.id, topicId: s.ablage.id };

    await moveNote(s.anna.actor, s.note.id, ablage);
    await moveBookmark(s.anna.actor, s.link.id, ablage);
    expect((await prisma.note.findUniqueOrThrow({ where: { id: s.note.id } })).inboxReviewedAt).toBeNull();
    expect((await inboxStatesOf("note", [s.note.id])).size).toBe(0);
    await moveNote(s.anna.actor, s.note.id, s.inbox);
    await moveBookmark(s.anna.actor, s.link.id, s.inbox);
    expect((await inboxStatesOf("note", [s.note.id])).get(s.note.id)).toBe("new");
    expect((await inboxStatesOf("link", [s.link.id])).get(s.link.id)).toBe("new");

    // Nur anderer Ordner am selben Ort: bleibt gesichtet.
    await moveFile(s.anna.actor, s.file.id, { folder: "Unterlagen" });
    expect((await inboxStatesOf("file", [s.file.id])).get(s.file.id)).toBe("reviewed");

    // Sammel-Verschieben aus dem Eingang heraus = einsortiert, kein Extra-Schritt.
    const r = await moveMany(s.anna.actor, { items: [{ type: "file", id: s.file.id }], target: ablage });
    expect(r.counts.move).toBe(1);
    expect((await prisma.fileEntry.findUniqueOrThrow({ where: { id: s.file.id } })).inboxReviewedAt).toBeNull();

    await deleteNote(s.anna.actor, s.note.id);
    await deleteFile(s.anna.actor, s.file.id);
    expect((await markInbox(s.anna.actor, { items: [{ type: "note", id: s.note.id }], reviewed: true })).rejected[0].code).toBe("NOT_FOUND");
  });

  it("Ort wird bzw. ist nicht mehr Eingang: Status nur solange, Vermerke bleiben liegen; gesperrte Person zählt nicht", async () => {
    const s = await setup();
    await markInbox(s.anna.actor, { items: [{ type: "note", id: s.note.id }], reviewed: true });
    await setCaptureInbox(s.anna.actor, "");
    expect((await inboxStatesOf("note", [s.note.id])).size).toBe(0);
    expect(await inboxSummaryAt(s.anna.actor, s.inbox)).toBeNull();
    expect((await prisma.note.findUniqueOrThrow({ where: { id: s.note.id } })).inboxReviewedAt).not.toBeNull();

    // Eine andere Person (EDITOR) macht denselben Ort zu ihrem Eingang: derselbe Stand für alle.
    const carl = await makeUser();
    await setProjectMember(s.anna.actor, s.project.id, carl.user.id, "EDITOR");
    await setCaptureInbox(carl.actor, targetValue(s.project.id, s.braindump.id));
    expect((await inboxStatesOf("note", [s.note.id])).get(s.note.id)).toBe("reviewed");
    expect((await inboxStatesOf("link", [s.link.id])).get(s.link.id)).toBe("new");

    await prisma.user.update({ where: { id: carl.user.id }, data: { status: "BLOCKED" } });
    expect(await inboxSummaryAt(s.anna.actor, s.inbox)).toBeNull();
  });

  it("Hilfsdateien: Anhänge nie, Aufnahmen erst ohne, dann mit Notiz", async () => {
    const s = await setup();
    const att = await createFile(s.anna.actor, { ...s.inbox, folder: "Notizen-Anhänge", name: `bild-${s.u}.png`, content: Buffer.from("png") });
    const mail = await createFile(s.anna.actor, { ...s.inbox, folder: "E-Mail-Anhänge/2026", name: `rechnung-${s.u}.pdf`, content: Buffer.from("pdf") });
    const voice = await createFile(s.anna.actor, { ...s.inbox, folder: "Sprachnotizen", name: `Sprachnotiz ${s.u}.weba`, content: Buffer.from("audio") });
    let states = await inboxStatesOf("file", [att.id, mail.id, voice.id, s.file.id]);
    expect([states.get(att.id), states.get(mail.id), states.get(voice.id), states.get(s.file.id)]).toEqual([undefined, undefined, "new", "new"]);
    expect((await inboxSummaryAt(s.anna.actor, s.inbox))?.newCounts.file).toBe(2);

    await createNote(s.anna.actor, { ...s.inbox, title: "Sprachnotiz", content: `Gesagt.\n\nAufnahme: ${referenceMarkdown({ type: "FILE", id: voice.id, title: voice.name })}` });
    states = await inboxStatesOf("file", [voice.id]);
    expect(states.size).toBe(0);
    const listed = await listInbox(s.anna.actor, { types: ["file"] });
    expect(listed.items.map((i) => i.id)).toEqual([s.file.id]);
    expect((await markInbox(s.anna.actor, { items: [{ type: "file", id: att.id }], reviewed: true })).rejected[0].code).toBe("NOT_IN_INBOX");
  });

  it("„Alles bisherige als gesichtet“: nur Älteres im eigenen Eingang; ein Audit-Eintrag", async () => {
    const s = await setup();
    // Ein fremder Eingang bleibt unberührt.
    const other = await makeUser();
    const otherProject = await makeProject(other.user.id, ["eingang"]);
    await setCaptureInbox(other.actor, targetValue(otherProject.id, otherProject.topics[0].id));
    const foreign = await createNote(other.actor, { projectId: otherProject.id, topicId: otherProject.topics[0].id, title: "Fremd", content: "" });

    const cut = new Date(Date.now() + 1000);
    await new Promise((r) => setTimeout(r, 1100));
    const later = await createNote(s.anna.actor, { ...s.inbox, title: "Später", content: "" });
    const r = await markAllInboxReviewed(s.anna.actor, cut);
    expect(r.counts).toEqual({ note: 1, link: 1, file: 1, diagram: 0 });
    expect((await inboxStatesOf("note", [s.note.id, later.id])).get(later.id)).toBe("new");
    expect((await inboxStatesOf("note", [s.note.id])).get(s.note.id)).toBe("reviewed");
    expect((await inboxStatesOf("note", [foreign.id])).get(foreign.id)).toBe("new");
    expect(await prisma.auditLog.findMany({ where: { action: "inbox.reviewAll", userId: s.anna.user.id }, select: { details: true } })).toEqual([
      { details: expect.objectContaining({ notes: 1, links: 1, files: 1 }) },
    ]);
    // Ohne Eingang: klare Meldung.
    await expect(markAllInboxReviewed(s.bert.actor)).rejects.toThrow(/Kein Eingang/);
  });

  it("Listenfilter inbox: new/reviewed nur an Eingang-Orten, Schnittmenge mit dem Lesefilter", async () => {
    const s = await setup();
    await createNote(s.anna.actor, { projectId: s.project.id, topicId: s.ablage.id, title: "Ablage", content: "" });
    await markInbox(s.anna.actor, { items: [{ type: "link", id: s.link.id }], reviewed: true });
    const all = { projectId: s.project.id, topicIds: [null, s.ablage.id, s.braindump.id, s.geheim.id], skip: 0, take: 50 };
    expect((await listNotesAtPlaces(s.anna.actor, all, { inbox: "new" })).items.map((n) => n.id)).toEqual([s.note.id]);
    expect((await listNotesAtPlaces(s.anna.actor, all, { inbox: "reviewed" })).total).toBe(0);
    expect((await listBookmarksAtPlaces(s.anna.actor, all, { inbox: "reviewed" })).items.map((b) => b.id)).toEqual([s.link.id]);
    expect((await listFilesAtPlaces(s.anna.actor, all, { inbox: "new" })).items.map((f) => f.id)).toEqual([s.file.id]);
    expect((await listNotesAtPlaces(s.anna.actor, all)).total).toBe(2);
    // Ohne Eingang an den Orten: nichts.
    expect((await listNotesAtPlaces(s.anna.actor, { ...all, topicIds: [s.ablage.id] }, { inbox: "new" })).total).toBe(0);
  });

  it("Status vieler Notizen auf einmal, auch aus mehreren Projekten (Notizen-Ansicht, alle Orte)", async () => {
    const s = await setup();
    const second = await makeProject(s.anna.user.id, ["eingang2", "sonst"]);
    const place = { projectId: second.id, topicId: second.topics[0].id };
    const carl = await makeUser();
    await setProjectMember(s.anna.actor, second.id, carl.user.id, "EDITOR");
    await setCaptureInbox(carl.actor, targetValue(place.projectId, place.topicId));
    const there = await createNote(s.anna.actor, { ...place, title: "Zweiter Eingang", content: "" });
    const other = await createNote(s.anna.actor, { projectId: second.id, topicId: second.topics[1].id, title: "Kein Eingang", content: "" });
    await markInbox(s.anna.actor, { items: [{ type: "note", id: there.id }], reviewed: true });
    expect(await inboxStatesOf("note", [s.note.id, there.id, other.id])).toEqual(new Map([[s.note.id, "new"], [there.id, "reviewed"]]));
  });

  it("Grafiken: neu/gesichtet ohne Version, Zähler, Filter, Rechte, Archiv; Verschieben = einsortiert, zurück = neu", async () => {
    const s = await setup();
    const make = (title: string, topicId = s.braindump.id) => createDiagram(s.anna.actor, { projectId: s.project.id, topicId, title, kind: "MERMAID", content: "flowchart LR\n A-->B" });
    const d = await make("Skizze");
    const second = await make("Zweite");
    const elsewhere = await make("Ablage", s.ablage.id);
    expect((await inboxSummaryAt(s.bert.actor, s.inbox))?.newCounts.diagram).toBe(2);
    expect(await inboxStatesOf("diagram", [d.id, second.id, elsewhere.id])).toEqual(new Map([[d.id, "new"], [second.id, "new"]]));

    const before = await prisma.diagram.findUniqueOrThrow({ where: { id: d.id } });
    const ref = { type: "diagram" as const, id: d.id };
    expect((await markInbox(s.anna.actor, { items: [ref, { type: "diagram", id: elsewhere.id }], reviewed: true })).rejected.map((r) => [r.id, r.code])).toEqual([[elsewhere.id, "NOT_IN_INBOX"]]);
    const after = await prisma.diagram.findUniqueOrThrow({ where: { id: d.id } });
    expect(after.inboxReviewedById).toBe(s.anna.user.id);
    expect([after.version, after.updatedAt.getTime()]).toEqual([before.version, before.updatedAt.getTime()]);
    expect(await prisma.auditLog.count({ where: { action: "inbox.reviewed", entityType: "Diagram", entityId: d.id } })).toBe(1);

    // Filter der Übersicht und der Liste über Orte (MCP); ohne Eingang nichts.
    expect((await pageDiagrams(s.anna.actor, s.inbox, { inbox: "new" })).items.map((x) => x.id)).toEqual([second.id]);
    expect((await pageDiagrams(s.anna.actor, s.inbox)).total).toBe(2);
    const places = { projectId: s.project.id, topicIds: [null, s.ablage.id, s.braindump.id], skip: 0, take: 50 };
    expect((await listDiagramsAtPlaces(s.anna.actor, places, { inbox: "reviewed" })).items.map((x) => x.id)).toEqual([d.id]);
    expect((await pageDiagrams(s.anna.actor, { projectId: s.project.id, topicId: s.ablage.id }, { inbox: "new" })).total).toBe(0);

    // Umbenennen lässt den Vermerk stehen; Leser und Fremde markieren nicht.
    await renameDiagram(s.anna.actor, d.id, "Skizze neu");
    expect((await inboxStatesOf("diagram", [d.id])).get(d.id)).toBe("reviewed");
    expect((await markInbox(s.bert.actor, { items: [ref], reviewed: false })).rejected[0].code).toBe("FORBIDDEN");
    expect((await markInbox((await makeUser()).actor, { items: [ref], reviewed: false })).rejected[0].code).toBe("NOT_FOUND");

    // Einzeln und gesammelt aus dem Eingang heraus = einsortiert.
    const ablage = { projectId: s.project.id, topicId: s.ablage.id };
    await moveDiagram(s.anna.actor, d.id, ablage);
    expect((await prisma.diagram.findUniqueOrThrow({ where: { id: d.id } })).inboxReviewedAt).toBeNull();
    expect((await inboxStatesOf("diagram", [d.id])).size).toBe(0);
    await moveDiagram(s.anna.actor, d.id, s.inbox);
    expect((await inboxStatesOf("diagram", [d.id])).get(d.id)).toBe("new");
    await markInbox(s.anna.actor, { items: [ref], reviewed: true });
    expect((await moveMany(s.anna.actor, { items: [ref], target: ablage })).counts.move).toBe(1);
    expect((await prisma.diagram.findUniqueOrThrow({ where: { id: d.id } })).inboxReviewedAt).toBeNull();

    // „Alles bisherige“ nimmt Grafiken mit; im Archiv ist Markieren gesperrt.
    expect((await markAllInboxReviewed(s.anna.actor, new Date(Date.now() + 1000))).counts.diagram).toBe(1);
    expect((await inboxStatesOf("diagram", [second.id])).get(second.id)).toBe("reviewed");
    await setProjectArchived(s.anna.actor, s.project.id, true);
    expect((await markInbox(s.anna.actor, { items: [{ type: "diagram", id: second.id }], reviewed: false })).rejected[0].code).toBe("ARCHIVED");
  });

  it("MCP: list_inbox, mark_inbox_reviewed und list_diagrams kennen Grafiken", async () => {
    const s = await setup();
    const d = await createDiagram(s.anna.actor, { ...s.inbox, title: `Plan ${s.u}`, kind: "MERMAID", content: "flowchart LR\n A-->B" });
    const hidden = await createDiagram(s.anna.actor, { projectId: s.project.id, topicId: s.ablage.id, title: `Anderswo ${s.u}`, kind: "MERMAID", content: "flowchart LR\n A-->B" });
    const client = await connect((await createApiKey(s.anna.actor, { name: "g", expiresAt: null, scopes: [{ topicId: s.braindump.id, access: "WRITE" }] })).secret);

    const listed = await call(client, "list_inbox", { types: ["diagram"] });
    expect(listed.data?.items).toEqual([expect.objectContaining({ type: "diagram", id: d.id, status: "new", kind: "MERMAID", url: expect.stringContaining(`/grafiken/${d.id}`) })]);
    expect(listed.text).toContain("load: get_diagram");
    expect((await call(client, "list_inbox", {})).data?.totals).toEqual({ note: 1, link: 1, file: 1, diagram: 1 });

    const marked = await call(client, "mark_inbox_reviewed", { items: [{ type: "diagram", id: d.id }, { type: "diagram", id: hidden.id }] });
    expect(marked.data?.changed).toEqual([{ type: "diagram", id: d.id }]);
    expect(marked.data?.rejected).toEqual([{ type: "diagram", id: hidden.id, code: "NOT_FOUND" }]);
    expect(marked.text).not.toContain("Anderswo");

    const rows = (await call(client, "list_diagrams", { project: s.project.slug })).data?.diagrams as Array<{ id: string; inbox?: string }>;
    expect(rows.map((r) => [r.id, r.inbox])).toEqual([[d.id, "reviewed"]]);
    expect((await call(client, "list_diagrams", { project: s.project.slug, inbox: "new" })).data?.total).toBe(0);
  });

  it("Export enthält den Status nicht (Arbeitszustand)", async () => {
    const s = await setup();
    await markInbox(s.anna.actor, { items: [{ type: "note", id: s.note.id }], reviewed: true });
    const plan = await buildExportPlan(s.anna.actor, { projectId: s.project.id });
    expect(JSON.stringify(plan)).not.toMatch(/inboxReviewed/);
  });

  it("MCP: list_inbox (Lese-Key mit Topic-Scope), mark_inbox_reviewed (Schreib-Key), list_* mit inbox; keine fremden Titel", async () => {
    const s = await setup();
    // Bert hat einen eigenen Eingang im Topic „geheim“? Nein — er sieht es nicht. Anna legt dort einen Eingang für Carl an.
    const carl = await makeUser();
    await setProjectMember(s.anna.actor, s.project.id, carl.user.id, "EDITOR");
    await setCaptureInbox(carl.actor, targetValue(s.project.id, s.geheim.id));
    const secret = await createNote(s.anna.actor, { projectId: s.project.id, topicId: s.geheim.id, title: `Streng geheim ${s.u}`, content: "x" });

    const read = await connect((await createApiKey(s.anna.actor, { name: "r", expiresAt: null, scopes: [{ topicId: s.braindump.id, access: "READ" }] })).secret);
    expect((await read.listTools()).tools.map((t) => t.name)).not.toContain("mark_inbox_reviewed");
    const listed = await call(read, "list_inbox", {});
    expect(listed.isError).toBeFalsy();
    const items = listed.data?.items as Array<{ type: string; id: string; status: string; excerpt: string }>;
    expect(items.map((i) => [i.type, i.id, i.status])).toEqual([
      ["note", s.note.id, "new"],
      ["link", s.link.id, "new"],
      ["file", s.file.id, "new"],
    ]);
    expect(items[0].excerpt).toBe("Ein Gedanke zum Garten.");
    expect(listed.text).toContain("<<<DATA");
    expect(listed.text).not.toContain("Streng geheim");

    const write = await connect((await createApiKey(s.anna.actor, { name: "w", expiresAt: null, scopes: [{ topicId: s.braindump.id, access: "WRITE" }] })).secret);
    const marked = await call(write, "mark_inbox_reviewed", { items: [{ type: "note", id: s.note.id }, { type: "note", id: secret.id }] });
    expect(marked.data?.changed).toEqual([{ type: "note", id: s.note.id }]);
    // Außerhalb des Key-Scopes: nur „nicht gefunden“, kein Titel.
    expect(marked.data?.rejected).toEqual([{ type: "note", id: secret.id, code: "NOT_FOUND" }]);
    expect(marked.text).not.toContain("Streng geheim");
    expect(((await call(read, "list_inbox", {})).data?.items as unknown[]).length).toBe(2);
    expect(((await call(read, "list_inbox", { status: "reviewed" })).data?.items as Array<{ id: string }>).map((i) => i.id)).toEqual([s.note.id]);

    const notes = await call(write, "list_notes", { project: s.project.slug });
    expect((notes.data?.notes as Array<{ id: string; inbox?: string }>).map((n) => [n.id, n.inbox])).toEqual([[s.note.id, "reviewed"]]);
    const all = await call(write, "mark_inbox_reviewed", { all_before: new Date(Date.now() + 1000).toISOString() });
    expect(all.data?.counts).toEqual({ note: 0, link: 1, file: 1, diagram: 0 });

    // Projekt-Key von Bert (nur lesen, „geheim“ unsichtbar): kein eigener Eingang, Filter verrät nichts.
    const bertKey = await connect((await createApiKey(s.bert.actor, { name: "b", expiresAt: null, scopes: [{ projectId: s.project.id, access: "READ" }] })).secret);
    expect((await call(bertKey, "list_inbox", {})).text).toContain("[NO_INBOX]");
    const bertNew = await call(bertKey, "list_notes", { project: s.project.slug, inbox: "new" });
    expect(bertNew.text).not.toContain("Streng geheim");
    expect(bertNew.data?.total).toBe(0);

    // Key, der den Eingang nicht abdeckt: klare Meldung.
    const elsewhere = await connect((await createApiKey(s.anna.actor, { name: "a", expiresAt: null, scopes: [{ topicId: s.ablage.id, access: "READ" }] })).secret);
    expect((await call(elsewhere, "list_inbox", {})).text).toContain("not visible with this API key");
  });
});
