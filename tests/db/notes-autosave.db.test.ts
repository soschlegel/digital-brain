import { describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access/types";
import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { ConflictError } from "@/lib/errors";
import {
  createNote,
  getNote,
  getNoteVersion,
  listNoteVersions,
  NOTE_AUTOSAVE_COALESCE_MS,
  restoreNoteVersion,
  saveNote,
  updateNote,
} from "@/lib/content/notes";
import { indexDedupeKey } from "@/lib/rag/indexing";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

async function versionNumbers(actor: Actor, id: string) {
  return (await listNoteVersions(actor, id)).map((v) => v.version);
}

async function setup() {
  const { user, actor } = await makeUser();
  const project = await makeProject(user.id);
  const note = await createNote(actor, { projectId: project.id, title: "Notiz", content: "v1" });
  return { user, actor, project, note };
}

function pick(r: Awaited<ReturnType<typeof saveNote>>) {
  return { version: r.note.version, changed: r.changed, coalesced: r.coalesced };
}

describe.skipIf(!hasTestDb)("Notizen: automatische Stände zusammenfassen", () => {
  it("automatische Stände desselben Autors ersetzen die letzte automatische Version; Nummer steigt trotzdem", async () => {
    const { actor, note } = await setup();
    // v1 (angelegt) ist fest → der erste automatische Stand wird eine neue Version.
    expect(pick(await saveNote(actor, note.id, { content: "a", baseVersion: 1, autosave: true }))).toEqual({ version: 2, changed: true, coalesced: false });
    expect(pick(await saveNote(actor, note.id, { content: "ab", baseVersion: 2, autosave: true }))).toEqual({ version: 3, changed: true, coalesced: true });
    expect(pick(await saveNote(actor, note.id, { title: "Neu", content: "abc", baseVersion: 3, autosave: true }))).toEqual({ version: 4, changed: true, coalesced: true });
    expect(await versionNumbers(actor, note.id)).toEqual([4, 1]);
    const v4 = await getNoteVersion(actor, note.id, 4);
    expect(v4).toMatchObject({ content: "abc", title: "Neu", autosave: true });
    expect(v4.updatedAt.getTime()).toBeGreaterThanOrEqual(v4.createdAt.getTime());
    expect((await getNote(actor, note.id)).version).toBe(4);
  });

  it("explizites Speichern legt immer eine feste Version an; danach beginnt eine neue automatische", async () => {
    const { actor, note } = await setup();
    await saveNote(actor, note.id, { content: "a", autosave: true }); // v2 (auto)
    expect(pick(await saveNote(actor, note.id, { content: "b" }))).toMatchObject({ version: 3, coalesced: false });
    expect(pick(await saveNote(actor, note.id, { content: "c", autosave: true }))).toMatchObject({ version: 4, coalesced: false });
    expect(pick(await saveNote(actor, note.id, { content: "d", autosave: true }))).toMatchObject({ version: 5, coalesced: true });
    expect(await versionNumbers(actor, note.id)).toEqual([5, 3, 2, 1]);
    expect((await getNoteVersion(actor, note.id, 3)).autosave).toBe(false);
  });

  it("explizites Speichern ohne Änderung macht die eigene automatische Version fest", async () => {
    const { actor, note } = await setup();
    await saveNote(actor, note.id, { content: "a", autosave: true }); // v2 (auto)
    expect(pick(await saveNote(actor, note.id, { content: "a", baseVersion: 2 }))).toEqual({ version: 2, changed: false, coalesced: false });
    expect((await getNoteVersion(actor, note.id, 2)).autosave).toBe(false);
    expect(pick(await saveNote(actor, note.id, { content: "b", autosave: true }))).toMatchObject({ version: 3, coalesced: false });
    expect(await versionNumbers(actor, note.id)).toEqual([3, 2, 1]);
  });

  it("nach Ablauf des Zeitfensters entsteht eine neue Version", async () => {
    const { actor, note } = await setup();
    await saveNote(actor, note.id, { content: "a", autosave: true }); // v2
    await prisma.noteVersion.update({
      where: { noteId_version: { noteId: note.id, version: 2 } },
      data: { createdAt: new Date(Date.now() - NOTE_AUTOSAVE_COALESCE_MS - 60_000) },
    });
    expect(pick(await saveNote(actor, note.id, { content: "b", autosave: true }))).toMatchObject({ version: 3, coalesced: false });
    expect(await versionNumbers(actor, note.id)).toEqual([3, 2, 1]);
  });

  it("anderer Autor, Wiederherstellen und API-Key legen immer fest an", async () => {
    const { actor, project, note } = await setup();
    const { actor: other } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: other.userId, role: "EDITOR" } });

    await saveNote(actor, note.id, { content: "a", autosave: true }); // v2 auto (actor)
    expect(pick(await saveNote(other, note.id, { content: "b", autosave: true }))).toMatchObject({ version: 3, coalesced: false });

    const key = await createApiKey(actor, { name: "w", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
    const keyActor = (await actorFromApiKey(key.secret)) as Actor;
    await saveNote(actor, note.id, { content: "c", autosave: true }); // v4 auto (actor; v3 ist von other)
    // Auch mit autosave: true ersetzt ein API-Key nie etwas, und seine Version ist fest (wie MCP update_note).
    expect(pick(await saveNote(keyActor, note.id, { content: "d", baseVersion: 4, autosave: true }))).toMatchObject({ version: 5, coalesced: false });
    expect((await getNoteVersion(actor, note.id, 5)).autosave).toBe(false);
    expect((await updateNote(keyActor, note.id, { content: "e", baseVersion: 5 })).version).toBe(6);

    await saveNote(actor, note.id, { content: "f", autosave: true }); // v7 auto
    expect((await restoreNoteVersion(actor, note.id, 1)).version).toBe(8);
    expect((await getNoteVersion(actor, note.id, 8)).autosave).toBe(false);
    expect(pick(await saveNote(actor, note.id, { content: "g", autosave: true }))).toMatchObject({ version: 9, coalesced: false });
    expect(await versionNumbers(actor, note.id)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1]);
  });

  it("Konflikterkennung bleibt: ein zweiter Tab mit alter Basis bekommt einen Konflikt nach dem Ersetzen", async () => {
    const { actor, note } = await setup();
    await saveNote(actor, note.id, { content: "a", baseVersion: 1, autosave: true }); // v2
    // Tab A ersetzt v2 durch v3; Tab B kennt noch Version 2.
    await saveNote(actor, note.id, { content: "A2", baseVersion: 2, autosave: true });
    await expect(saveNote(actor, note.id, { content: "B", baseVersion: 2, autosave: true })).rejects.toBeInstanceOf(ConflictError);
    await expect(saveNote(actor, note.id, { content: "B", baseVersion: 2 })).rejects.toBeInstanceOf(ConflictError);
    expect((await getNote(actor, note.id)).content).toBe("A2");
  });

  const updates = (id: string) => prisma.auditLog.findMany({ where: { entityId: id, action: "note.update" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });

  it("Audit: automatische Stände schreiben EINEN Eintrag fort (Zeit, Version, Zähler)", async () => {
    const { actor, note } = await setup();
    await saveNote(actor, note.id, { content: "a", autosave: true });
    const [first] = await updates(note.id);
    expect(first.details).toEqual({ version: 2, title: "Notiz", autosave: true, replacedVersion: null, saves: 1 });
    // Beginn etwas früher, damit das Fortschreiben der Zeit messbar ist.
    const begin = new Date(Date.now() - 5 * 60_000);
    await prisma.auditLog.update({ where: { id: first.id }, data: { createdAt: begin } });
    const before = Date.now();
    await saveNote(actor, note.id, { content: "b", autosave: true });
    await saveNote(actor, note.id, { title: "Neu", content: "c", autosave: true });
    const logs = await updates(note.id);
    expect(logs).toHaveLength(1);
    expect(logs[0].id).toBe(first.id);
    expect(logs[0].createdAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(logs[0].details).toEqual({ version: 4, title: "Neu", autosave: true, replacedVersion: 3, saves: 3, since: begin.toISOString() });
  });

  it("Audit: Fenster abgelaufen, andere Person, explizites Speichern und API-Key bekommen eigene Einträge", async () => {
    const { actor, project, note } = await setup();
    const { actor: other } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: other.userId, role: "EDITOR" } });
    const key = await createApiKey(actor, { name: "w", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
    const keyActor = (await actorFromApiKey(key.secret)) as Actor;

    await saveNote(actor, note.id, { content: "a", autosave: true }); // v2
    await prisma.noteVersion.update({
      where: { noteId_version: { noteId: note.id, version: 2 } },
      data: { createdAt: new Date(Date.now() - NOTE_AUTOSAVE_COALESCE_MS - 60_000) },
    });
    await saveNote(actor, note.id, { content: "b", autosave: true }); // v3: Fenster abgelaufen
    await saveNote(other, note.id, { content: "c", autosave: true }); // v4: andere Person
    await saveNote(other, note.id, { content: "d" }); // v5: explizit
    await saveNote(other, note.id, { content: "e", autosave: true }); // v6
    await saveNote(other, note.id, { content: "e" }); // macht v6 fest, ohne Eintrag
    await saveNote(other, note.id, { content: "f", autosave: true }); // v7
    await saveNote(keyActor, note.id, { content: "g", autosave: true }); // v8: API-Key
    await saveNote(keyActor, note.id, { content: "h", autosave: true }); // v9: API-Key
    const logs = (await updates(note.id)).map((l) => ({ ...(l.details as { version: number; saves?: number }), channel: l.channel }));
    logs.sort((a, b) => a.version - b.version);
    expect(logs.map((l) => [l.version, l.saves, l.channel])).toEqual([
      [2, 1, "WEB"],
      [3, 1, "WEB"],
      [4, 1, "WEB"],
      [5, undefined, "WEB"],
      [6, 1, "WEB"],
      [7, 1, "WEB"],
      [8, undefined, "API_KEY"],
      [9, undefined, "API_KEY"],
    ]);
  });

  it("Audit: nach dem Verschieben entsteht am neuen Ort ein eigener Eintrag; Einträge von vor dem Update werden fortgeschrieben", async () => {
    const { user, actor, note } = await setup();
    await saveNote(actor, note.id, { content: "a", autosave: true }); // v2
    // So sahen die Einträge vor dem Update aus (ohne Zähler).
    await prisma.auditLog.updateMany({ where: { entityId: note.id, action: "note.update" }, data: { details: { version: 2, title: "Notiz", autosave: true, replacedVersion: null } } });
    await saveNote(actor, note.id, { content: "b", autosave: true }); // v3
    expect((await updates(note.id)).map((l) => l.details)).toEqual([expect.objectContaining({ version: 3, saves: 2 })]);

    const target = await makeProject(user.id);
    await prisma.note.update({ where: { id: note.id }, data: { projectId: target.id } });
    expect(pick(await saveNote(actor, note.id, { content: "c", autosave: true }))).toMatchObject({ version: 4, coalesced: true });
    const logs = await updates(note.id);
    expect(logs.map((l) => l.projectId)).toEqual([note.projectId, target.id]);
  });

  it("Indexierung: automatische Stände stellen EINEN verzögerten Job ein; explizites Speichern zieht ihn vor", async () => {
    const { actor, note } = await setup();
    const key = indexDedupeKey("NOTE", note.id);
    // Den Job des Anlegens als erledigt markieren (der Worker läuft in Tests nicht).
    await prisma.job.updateMany({ where: { dedupeKey: key }, data: { status: "DONE", dedupeKey: null } });
    const before = Date.now();
    await saveNote(actor, note.id, { content: "a", autosave: true });
    await saveNote(actor, note.id, { content: "ab", autosave: true });
    await saveNote(actor, note.id, { content: "abc", autosave: true });
    const open = await prisma.job.findMany({ where: { dedupeKey: key, status: "PENDING" } });
    expect(open).toHaveLength(1);
    expect(open[0].runAt.getTime()).toBeGreaterThan(before + 10_000);
    expect((await prisma.indexStatus.findUnique({ where: { sourceType_sourceId: { sourceType: "NOTE", sourceId: note.id } } }))?.state).toBe("PENDING");

    await saveNote(actor, note.id, { content: "abcd" });
    const after = await prisma.job.findMany({ where: { dedupeKey: key, status: "PENDING" } });
    expect(after).toHaveLength(1);
    expect(after[0].runAt.getTime()).toBeLessThanOrEqual(Date.now());
  });
});
