/**
 * Verschieben über Projektgrenzen (lib/content/move.ts und die move-
 * Funktionen der Bereiche) sowie MCP `move_item` und `get_key_info`:
 * Abhängiges wandert mit, Rechte an Ursprung UND Ziel, private Projekte,
 * API-Key-Scopes, Kollisionen, Atomarität.
 */
import { existsSync } from "node:fs";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { beforeEach, describe, expect, it } from "vitest";

import { listWritablePlaces } from "@/lib/access";
import { actorFromApiKey, createApiKey, updateApiKey } from "@/lib/auth/api-keys";
import { createBookmark, moveBookmark } from "@/lib/bookmarks/service";
import { createFile, moveFile } from "@/lib/content/files";
import { countNoteReferencesInto } from "@/lib/content/move";
import { createNote, moveNote, updateNote } from "@/lib/content/notes";
import { referenceHref } from "@/lib/content/reference-parse";
import { listReferencingNotes, referenceTarget } from "@/lib/content/references";
import { createDiagram, moveDiagram } from "@/lib/diagrams/service";
import { AccessDeniedError, ConflictError, NotFoundError } from "@/lib/errors";
import { repoGitDir } from "@/lib/git/paths";
import { createRepo, moveRepo } from "@/lib/git/service";
import { prisma } from "@/lib/prisma";
import { resetRateLimits } from "@/lib/rate-limit";
import { latestReleaseId } from "@/lib/release-notes-data";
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

async function chunk(sourceType: "NOTE" | "FILE" | "BOOKMARK" | "DIAGRAM" | "REPO", sourceId: string, place: { projectId: string; topicId: string | null }) {
  await prisma.chunk.create({ data: { sourceType, sourceId, projectId: place.projectId, topicId: place.topicId, position: 0, content: "x" } });
}

async function chunkPlaces(sourceType: "NOTE" | "FILE" | "BOOKMARK" | "DIAGRAM" | "REPO", sourceId: string) {
  return (await prisma.chunk.findMany({ where: { sourceType, sourceId } })).map((c) => `${c.projectId}/${c.topicId}`);
}

describe.skipIf(!hasTestDb)("Verschieben über Projektgrenzen", () => {
  beforeEach(() => {
    resetMcpLimits();
    resetRateLimits();
  });

  it("Notiz: Versionen, Aufgaben, Verweise, Termine, Kurzfassung, Index wandern mit; Audit und Hinweis", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id, ["alt"]);
    const b = await makeProject(user.id, ["ziel"]);
    const file = await createFile(actor, { projectId: a.id, name: "bild.png", content: Buffer.from("png") });
    const note = await createNote(actor, {
      projectId: a.id,
      topicId: a.topics[0].id,
      title: "Umzug",
      content: `- [ ] Kisten packen\n\nSiehe [Datei](${referenceHref({ type: "FILE", id: file.id })}) und ![Bild](/api/files/${file.id}/content)`,
    });
    await updateNote(actor, note.id, { content: `${(await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).content}\n\nmehr` });
    await chunk("NOTE", note.id, { projectId: a.id, topicId: a.topics[0].id });
    await prisma.sourceSummary.create({ data: { sourceType: "NOTE", sourceId: note.id, origin: "RULES", summary: "kurz", keywords: [] } });
    await prisma.calendarEntry.create({ data: { noteId: note.id, key: "text:x", way: "DISMISSED", title: "t" } });
    const tasksBefore = await prisma.task.findMany({ where: { noteId: note.id } });
    expect(tasksBefore).toHaveLength(1);
    expect(await countNoteReferencesInto(actor, note.id, a.id)).toBe(1);

    await moveNote(actor, note.id, { projectId: b.id, topicId: b.topics[0].id });

    const moved = await prisma.note.findUniqueOrThrow({ where: { id: note.id } });
    expect([moved.projectId, moved.topicId]).toEqual([b.id, b.topics[0].id]);
    expect(await prisma.noteVersion.count({ where: { noteId: note.id } })).toBe(2);
    expect((await prisma.task.findMany({ where: { noteId: note.id } })).map((t) => t.id)).toEqual(tasksBefore.map((t) => t.id));
    expect(await prisma.noteReference.count({ where: { noteId: note.id } })).toBe(1);
    expect(await prisma.calendarEntry.count({ where: { noteId: note.id } })).toBe(1);
    expect(await prisma.sourceSummary.count({ where: { sourceType: "NOTE", sourceId: note.id } })).toBe(1);
    expect(await chunkPlaces("NOTE", note.id)).toEqual([`${b.id}/${b.topics[0].id}`]);
    // Datei (Anhang) bleibt im alten Projekt, Verweis bleibt auflösbar.
    expect((await prisma.fileEntry.findUniqueOrThrow({ where: { id: file.id } })).projectId).toBe(a.id);
    expect(await countNoteReferencesInto(actor, note.id, a.id)).toBe(1);
    expect(await referenceTarget(actor, { type: "NOTE", id: note.id })).toContain(`/projekte/${b.slug}/topics/ziel/notizen/${note.id}`);
    expect((await listReferencingNotes(actor, { type: "FILE", id: file.id })).map((n) => n.projectId)).toEqual([b.id]);

    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "note.move", entityId: note.id } });
    expect(log.projectId).toBe(b.id);
    expect(log.details).toEqual({ fromProjectId: a.id, toProjectId: b.id, crossProject: true, fromTopicId: a.topics[0].id, toTopicId: b.topics[0].id });
  });

  it("Rechte: Ursprung und Ziel, Viewer, nur eines von beiden, privates Projekt", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: u } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const a = await makeProject(owner.id);
    const b = await makeProject(owner.id);
    const note = await createNote(actor, { projectId: a.id, title: "Recht", content: "" });

    // Nur am Ursprung EDITOR, am Ziel nichts → Ziel „nicht gefunden“.
    await prisma.projectMember.create({ data: { projectId: a.id, userId: u.userId, role: "EDITOR" } });
    await expect(moveNote(u, note.id, { projectId: b.id, topicId: null })).rejects.toBeInstanceOf(NotFoundError);
    // Am Ziel nur VIEWER → ebenfalls „nicht gefunden“ (nicht wählbar, kein Leck).
    await prisma.projectMember.create({ data: { projectId: b.id, userId: u.userId, role: "VIEWER" } });
    await expect(moveNote(u, note.id, { projectId: b.id, topicId: null })).rejects.toBeInstanceOf(NotFoundError);
    expect((await listWritablePlaces(u)).map((p) => p.id)).not.toContain(b.id);
    // Am Ziel EDITOR, am Ursprung nur VIEWER → am Ursprung verweigert.
    await prisma.projectMember.update({ where: { projectId_userId: { projectId: b.id, userId: u.userId } }, data: { role: "EDITOR" } });
    await prisma.projectMember.update({ where: { projectId_userId: { projectId: a.id, userId: u.userId } }, data: { role: "VIEWER" } });
    await expect(moveNote(u, note.id, { projectId: b.id, topicId: null })).rejects.toBeInstanceOf(AccessDeniedError);
    // Beide EDITOR → geht.
    await prisma.projectMember.update({ where: { projectId_userId: { projectId: a.id, userId: u.userId } }, data: { role: "EDITOR" } });
    expect((await listWritablePlaces(u)).map((p) => p.id)).toEqual(expect.arrayContaining([a.id, b.id]));
    await moveNote(u, note.id, { projectId: b.id, topicId: null });
    expect((await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).projectId).toBe(b.id);
    // Unbekanntes Ziel und Topic eines anderen Projekts → nicht gefunden.
    await expect(moveNote(u, note.id, { projectId: "gibt-es-nicht", topicId: null })).rejects.toBeInstanceOf(NotFoundError);
    const c = await makeProject(owner.id, ["t"]);
    await prisma.projectMember.create({ data: { projectId: c.id, userId: u.userId, role: "EDITOR" } });
    await expect(moveNote(u, note.id, { projectId: c.id, topicId: a.id })).rejects.toBeInstanceOf(NotFoundError);

    // Privates Projekt: Admin ohne Mitgliedschaft hat dort nichts — weder als Ziel noch als Ursprung.
    const priv = await prisma.project.create({ data: { slug: `priv-${note.id.slice(-6)}`, name: "Privat", ownerId: owner.id, isPrivate: true } });
    await expect(moveNote(admin, note.id, { projectId: priv.id, topicId: null })).rejects.toBeInstanceOf(NotFoundError);
    expect((await listWritablePlaces(admin)).map((p) => p.id)).not.toContain(priv.id);
    const privNote = await createNote(actor, { projectId: priv.id, title: "geheim", content: "" });
    await expect(moveNote(admin, privNote.id, { projectId: a.id, topicId: null })).rejects.toBeInstanceOf(NotFoundError);
    // Eigentümer darf hinein und heraus.
    await moveNote(actor, note.id, { projectId: priv.id, topicId: null });
    expect((await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).projectId).toBe(priv.id);
  });

  it("API-Key: WRITE an beiden Orten nötig", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id);
    const b = await makeProject(user.id);
    const note = await createNote(actor, { projectId: a.id, title: "Key", content: "" });
    const half = await createApiKey(actor, { name: "halb", expiresAt: null, scopes: [{ projectId: a.id, access: "WRITE" }, { projectId: b.id, access: "READ" }] });
    const halfActor = (await actorFromApiKey(half.secret))!;
    await expect(moveNote(halfActor, note.id, { projectId: b.id, topicId: null })).rejects.toBeInstanceOf(NotFoundError);
    const other = await createApiKey(actor, { name: "andersrum", expiresAt: null, scopes: [{ projectId: a.id, access: "READ" }, { projectId: b.id, access: "WRITE" }] });
    await expect(moveNote((await actorFromApiKey(other.secret))!, note.id, { projectId: b.id, topicId: null })).rejects.toBeInstanceOf(AccessDeniedError);
    const full = await createApiKey(actor, { name: "voll", expiresAt: null, scopes: [{ projectId: a.id, access: "WRITE" }, { projectId: b.id, access: "WRITE" }] });
    await moveNote((await actorFromApiKey(full.secret))!, note.id, { projectId: b.id, topicId: null });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "note.move", entityId: note.id } });
    expect(log.channel).toBe("API_KEY");
  });

  it("Datei, Link, Grafik: Abhängiges wandert mit, Kollision lehnt ab", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id);
    const b = await makeProject(user.id, ["ziel"]);
    const t = b.topics[0].id;

    // Datei mit zwei Versionen; gleicher Name am Ziel → Konflikt, nichts verschoben.
    const file = await createFile(actor, { projectId: a.id, folder: "docs", name: "plan.txt", content: Buffer.from("eins") });
    await prisma.fileVersion.create({ data: { fileId: file.id, version: 2, name: "plan.txt", mimeType: "text/plain", size: 4, sha256: file.sha256 } });
    await prisma.fileEntry.update({ where: { id: file.id }, data: { version: 2 } });
    await chunk("FILE", file.id, { projectId: a.id, topicId: null });
    const clash = await createFile(actor, { projectId: b.id, topicId: t, folder: "docs", name: "plan.txt", content: Buffer.from("anders") });
    await expect(moveFile(actor, file.id, { projectId: b.id, topicId: t })).rejects.toThrow(/am Ziel in diesem Ordner schon/);
    expect((await prisma.fileEntry.findUniqueOrThrow({ where: { id: file.id } })).projectId).toBe(a.id);
    expect(await chunkPlaces("FILE", file.id)).toEqual([`${a.id}/null`]);
    // Veraltete Version → Konflikt.
    await expect(moveFile(actor, file.id, { projectId: b.id, topicId: t, folder: "neu" }, { baseVersion: 1 })).rejects.toBeInstanceOf(ConflictError);
    await moveFile(actor, file.id, { projectId: b.id, topicId: t, folder: "neu" }, { baseVersion: 2 });
    const f = await prisma.fileEntry.findUniqueOrThrow({ where: { id: file.id } });
    expect([f.projectId, f.topicId, f.folder, f.sha256]).toEqual([b.id, t, "neu", file.sha256]);
    expect(await prisma.fileVersion.count({ where: { fileId: file.id } })).toBe(2);
    expect(await chunkPlaces("FILE", file.id)).toEqual([`${b.id}/${t}`]);
    expect(clash.id).not.toBe(file.id);

    // Link mit Abruf-Daten.
    const link = await createBookmark(actor, { projectId: a.id, url: "https://example.org/a", title: "Seite" });
    await prisma.bookmark.update({ where: { id: link.id }, data: { fetchState: "FETCHED", contentText: "Seitentext" } });
    await chunk("BOOKMARK", link.id, { projectId: a.id, topicId: null });
    await moveBookmark(actor, link.id, { projectId: b.id, topicId: null });
    const l = await prisma.bookmark.findUniqueOrThrow({ where: { id: link.id } });
    expect([l.projectId, l.topicId, l.fetchState, l.contentText]).toEqual([b.id, null, "FETCHED", "Seitentext"]);
    expect(await chunkPlaces("BOOKMARK", link.id)).toEqual([`${b.id}/null`]);

    // Grafik mit Versionen.
    const d = await createDiagram(actor, { projectId: a.id, title: "Ablauf", kind: "MERMAID" });
    await chunk("DIAGRAM", d.id, { projectId: a.id, topicId: null });
    const to = await moveDiagram(actor, d.id, { projectId: b.id, topicId: t });
    expect(to).toEqual({ projectId: b.id, topicId: t });
    const dg = await prisma.diagram.findUniqueOrThrow({ where: { id: d.id } });
    expect([dg.projectId, dg.topicId]).toEqual([b.id, t]);
    expect(await prisma.diagramVersion.count({ where: { diagramId: d.id } })).toBe(1);
    expect(await chunkPlaces("DIAGRAM", d.id)).toEqual([`${b.id}/${t}`]);
    const dlog = await prisma.auditLog.findFirstOrThrow({ where: { action: "diagram.move", entityId: d.id } });
    expect(dlog.details).toMatchObject({ fromProjectId: a.id, toProjectId: b.id });
  });

  it("Repo: Kurzname-Kollision lehnt ab; sonst neue Git-Adresse, Bare-Repo und Index bleiben", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id);
    const b = await makeProject(user.id);
    const repo = await createRepo(actor, { kind: "HOSTED", projectId: a.id, name: "Werkzeug" });
    await chunk("REPO", repo.id, { projectId: a.id, topicId: null });
    const same = await createRepo(actor, { kind: "HOSTED", projectId: b.id, name: "Werkzeug" });
    await expect(moveRepo(actor, repo.id, { projectId: b.id, topicId: null })).rejects.toThrow(/im Zielprojekt schon vergeben/);
    expect((await prisma.repo.findUniqueOrThrow({ where: { id: repo.id } })).projectId).toBe(a.id);
    await prisma.repo.update({ where: { id: same.id }, data: { slug: "anders" } });

    const moved = await moveRepo(actor, repo.id, { projectId: b.id, topicId: null });
    expect(moved.projectId).toBe(b.id);
    expect(moved.gitPath).toBe(`/git/${b.slug}/${repo.slug}.git`);
    expect(existsSync(repoGitDir(repo.id))).toBe(true);
    expect(await chunkPlaces("REPO", repo.id)).toEqual([`${b.id}/null`]);
  });

  it("atomar: scheitert ein Schritt in der Transaktion, bleibt alles am alten Ort", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id);
    const b = await makeProject(user.id);
    const note = await createNote(actor, { projectId: a.id, title: "Atom", content: "- [ ] eins" });
    await chunk("NOTE", note.id, { projectId: a.id, topicId: null });
    // Der Audit-Eintrag kommt nach Notiz und Index — ein Fehler dort muss beides zurückrollen.
    const fn = `test_fail_move_${note.id.slice(-8)}`;
    await prisma.$executeRawUnsafe(
      `CREATE FUNCTION ${fn}() RETURNS trigger AS $$ BEGIN IF NEW."entityId" = '${note.id}' AND NEW."action" = 'note.move' THEN RAISE EXCEPTION 'Testfehler'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`,
    );
    await prisma.$executeRawUnsafe(`CREATE TRIGGER ${fn} BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION ${fn}()`);
    try {
      await expect(moveNote(actor, note.id, { projectId: b.id, topicId: null })).rejects.toThrow(/Testfehler/);
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER ${fn} ON "AuditLog"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION ${fn}()`);
    }
    expect((await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).projectId).toBe(a.id);
    expect(await chunkPlaces("NOTE", note.id)).toEqual([`${a.id}/null`]);
    expect(await prisma.task.count({ where: { noteId: note.id } })).toBe(1);
  });

  it("MCP move_item: nur mit Schreibrecht sichtbar, Erfolg, Ablehnung; get_key_info", async () => {
    const { user, actor } = await makeUser();
    const a = await makeProject(user.id, ["alt"]);
    const b = await makeProject(user.id, ["ziel"]);
    const c = await makeProject(user.id);
    const file = await createFile(actor, { projectId: a.id, name: "anhang.txt", content: Buffer.from("x") });
    const note = await createNote(actor, { projectId: a.id, title: "Per MCP", content: `[Anhang](${referenceHref({ type: "FILE", id: file.id })})` });

    // Nur-Lese-Key: move_item fehlt, get_key_info ist da.
    const ro = await createApiKey(actor, { name: "lesen", expiresAt: null, scopes: [{ projectId: a.id, access: "READ" }] });
    const c1 = await connect(ro.secret);
    const names1 = (await c1.listTools()).tools.map((t) => t.name);
    expect(names1).not.toContain("move_item");
    expect(names1).toContain("get_key_info");
    await c1.close();

    const key = await createApiKey(actor, {
      name: "Schreiber",
      expiresAt: null,
      scopes: [{ projectId: a.id, access: "WRITE" }, { projectId: b.id, access: "WRITE" }, { projectId: c.id, access: "READ" }],
    });
    const client = await connect(key.secret);
    expect((await client.listTools()).tools.map((t) => t.name)).toContain("move_item");

    // Ziel nur lesbar bzw. unbekannt → NOT_FOUND, nichts bewegt.
    const ro2 = await call(client, "move_item", { type: "note", id: note.id, target_project: c.slug });
    expect(ro2.isError).toBe(true);
    expect(ro2.text).toContain("[NOT_FOUND]");
    const unknown = await call(client, "move_item", { type: "note", id: note.id, target_project: "gibt-es-nicht" });
    expect(unknown.text).toContain("[NOT_FOUND]");
    // Veraltete Version → Konflikt.
    const stale = await call(client, "move_item", { type: "note", id: note.id, target_project: b.slug, base_version: 9 });
    expect(stale.text).toContain("[CONFLICT]");
    expect((await prisma.note.findUniqueOrThrow({ where: { id: note.id } })).projectId).toBe(a.id);

    const ok = await call(client, "move_item", { type: "note", id: note.id, target_project: b.slug, target_topic: "ziel", base_version: 1 });
    expect(ok.isError).toBeFalsy();
    expect(ok.structuredContent).toMatchObject({ id: note.id, projectId: b.id, topicId: b.topics[0].id, crossProject: true, referencesLeftBehind: 1 });
    expect(ok.text).toContain(`/projekte/${b.slug}/topics/ziel/notizen/${note.id}`);
    expect(ok.text).toMatch(/references 1 item/);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "note.move", entityId: note.id } });
    expect(log.channel).toBe("API_KEY");

    // Repo per MCP: neue Clone-Adresse; base_version bei Repos abgelehnt.
    const repo = await createRepo(actor, { kind: "HOSTED", projectId: a.id, name: "Quelle" });
    expect((await call(client, "move_item", { type: "repo", id: repo.id, target_project: b.slug, base_version: 1 })).text).toContain("[VALIDATION]");
    const r = await call(client, "move_item", { type: "repo", id: repo.id, target_project: b.slug });
    expect(r.text).toContain(`/git/${b.slug}/${repo.slug}.git`);

    // get_key_info: Name frisch aus der DB, nie Hash oder Klartext.
    const info1 = await call(client, "get_key_info", {});
    expect(info1.text).toContain("Schreiber");
    expect(info1.text.indexOf("Schreiber")).toBeLessThan(info1.text.indexOf(key.prefix));
    await updateApiKey(actor, key.id, { name: "Umbenannt" });
    const info2 = await call(client, "get_key_info", {});
    expect(info2.text).toContain("Umbenannt");
    expect(info2.structuredContent).toMatchObject({ name: "Umbenannt", prefix: key.prefix, topicCreate: false, transferAccess: "NONE", expiresAt: null, appVersion: latestReleaseId() });
    expect(info2.text).toContain(`Digital Brain version: ${latestReleaseId()}`);
    const { hash } = await prisma.apiKey.findUniqueOrThrow({ where: { id: key.id }, select: { hash: true } });
    const all = JSON.stringify(info2);
    expect(all).not.toContain(hash);
    expect(all).not.toContain(key.secret);
    expect((info2.structuredContent as { scopes: Array<{ place: string; access: string }> }).scopes).toEqual(
      expect.arrayContaining([expect.objectContaining({ place: a.name, access: "write" }), expect.objectContaining({ place: c.name, access: "read" })]),
    );
    await client.close();
  });
});
