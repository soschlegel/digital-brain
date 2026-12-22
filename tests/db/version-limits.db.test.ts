/**
 * Versionslisten mit Obergrenze: Notiz-Versionsseite und Dateiseite zeigen
 * die neuesten 200, nennen die Gesamtzahl; ältere Fassungen bleiben einzeln
 * erreichbar (Notiz über `getNoteVersion`, Datei über `getFile(…, { version })`).
 */
import { describe, expect, it } from "vitest";

import { createFile, FILE_VERSIONS_SHOWN, getFile } from "@/lib/content/files";
import { createNote, getNoteVersion, listNoteVersions, NOTE_VERSIONS_SHOWN, pageNoteVersions } from "@/lib/content/notes";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("Versionslisten mit Obergrenze", () => {
  it("Notiz: neueste 200, Gesamtzahl, Blättern bis zur ältesten", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const note = await createNote(actor, { projectId: project.id, title: "Viele", content: "v1" });
    await prisma.noteVersion.createMany({
      data: Array.from({ length: 204 }, (_, i) => ({ noteId: note.id, version: i + 2, title: "Viele", content: `v${i + 2}`, authorId: user.id })),
    });
    await prisma.note.update({ where: { id: note.id }, data: { version: 205 } });

    const shown = await listNoteVersions(actor, note.id);
    expect(shown).toHaveLength(NOTE_VERSIONS_SHOWN);
    expect(shown[0].version).toBe(205);
    expect(shown.at(-1)!.version).toBe(6);
    const page = await pageNoteVersions(actor, note.id);
    expect(page.total).toBe(205);
    const tail = await pageNoteVersions(actor, note.id, { skip: 200, take: 50 });
    expect(tail.items.map((v) => v.version)).toEqual([5, 4, 3, 2, 1]);
    expect((await getNoteVersion(actor, note.id, 1)).content).toBe("v1");
  });

  it("Datei: neueste 200, Gesamtzahl, ältere Fassung einzeln erreichbar", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const file = await createFile(actor, { projectId: project.id, name: "a.txt", content: Buffer.from("eins") });
    const first = await prisma.fileVersion.findFirstOrThrow({ where: { fileId: file.id } });
    const { id: _id, ...base } = first;
    await prisma.fileVersion.createMany({ data: Array.from({ length: 204 }, (_, i) => ({ ...base, version: i + 2 })) });
    await prisma.fileEntry.update({ where: { id: file.id }, data: { version: 205 } });

    const detail = await getFile(actor, file.id);
    expect(detail.versions).toHaveLength(FILE_VERSIONS_SHOWN);
    expect(detail.versionsTotal).toBe(205);
    expect(detail.requestedVersion).toBeNull();
    expect((await getFile(actor, file.id, { version: 1 })).requestedVersion?.version).toBe(1);
    expect((await getFile(actor, file.id, { version: 150 })).requestedVersion?.version).toBe(150);
    expect((await getFile(actor, file.id, { version: 999 })).requestedVersion).toBeNull();

    const few = await createFile(actor, { projectId: project.id, name: "b.txt", content: Buffer.from("x") });
    expect((await getFile(actor, few.id)).versionsTotal).toBe(1);
  });
});
