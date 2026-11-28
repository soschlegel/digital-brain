import { describe, expect, it } from "vitest";

import { createFile, deleteFile, moveFile, renameFile, replaceFile } from "@/lib/content/files";
import { createNote, deleteNote, moveNote, updateNote } from "@/lib/content/notes";
import { audienceOf } from "@/lib/realtime/audience";
import { subscribeEvents, type RealtimeEnvelope } from "@/lib/realtime/events";

import { hasTestDb, makeProject, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("Live-Aktualisierung: Ereignisse der Notizen und Dateien", () => {
  it("anlegen, ändern, verschieben, löschen — nur Art, Ids und Ort", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["a", "b"]);
    const [a, b] = project.topics;
    const seen: RealtimeEnvelope[] = [];
    const sub = subscribeEvents({ log: () => undefined });
    sub.on("*", (e) => {
      const d = e.data as { projectId?: string };
      if ((e.type.startsWith("note.") || e.type.startsWith("file.")) && d.projectId === project.id) seen.push(e);
    });
    await new Promise((r) => setTimeout(r, 500));
    try {
      const note = await createNote(actor, { projectId: project.id, topicId: a.id, title: "Geheimer Titel", content: "geheimer Inhalt" });
      await updateNote(actor, note.id, { content: "noch geheimer" });
      await updateNote(actor, note.id, { content: "noch geheimer" }); // keine Änderung → kein Ereignis
      await moveNote(actor, note.id, { topicId: b.id });
      await deleteNote(actor, note.id);

      const file = await createFile(actor, { projectId: project.id, name: "x.txt", content: Buffer.from("geheim") });
      await replaceFile(actor, file.id, { content: Buffer.from("geheim 2") });
      await renameFile(actor, file.id, "y.txt");
      await moveFile(actor, file.id, { folder: "unter" }); // nur Ordner → ein Ereignis
      await moveFile(actor, file.id, { topicId: a.id });
      await deleteFile(actor, file.id);

      await expect.poll(() => seen.length, { timeout: 5000 }).toBe(12);
      const P = project.id;
      expect(seen.map((e) => [e.type, e.data])).toEqual([
        ["note.created", { noteId: note.id, projectId: P, topicId: a.id, version: 1 }],
        ["note.updated", { noteId: note.id, projectId: P, topicId: a.id, version: 2 }],
        ["note.moved", { noteId: note.id, projectId: P, topicId: a.id }],
        ["note.moved", { noteId: note.id, projectId: P, topicId: b.id }],
        ["note.deleted", { noteId: note.id, projectId: P, topicId: b.id }],
        ["file.created", { fileId: file.id, projectId: P, topicId: null, version: 1 }],
        ["file.updated", { fileId: file.id, projectId: P, topicId: null, version: 2 }],
        ["file.updated", { fileId: file.id, projectId: P, topicId: null, version: 2 }],
        ["file.moved", { fileId: file.id, projectId: P, topicId: null }],
        ["file.moved", { fileId: file.id, projectId: P, topicId: null }],
        ["file.moved", { fileId: file.id, projectId: P, topicId: a.id }],
        ["file.deleted", { fileId: file.id, projectId: P, topicId: a.id }],
      ]);
      expect(JSON.stringify(seen)).not.toMatch(/geheim/i);

      // Verteilung: nach Ort (Leserecht prüft der Hub), nie an einen einzelnen Nutzer gebunden.
      expect(await audienceOf(seen[0])).toEqual({ scope: { projectId: P, topicId: a.id } });
      expect(await audienceOf(seen[5])).toEqual({ scope: { projectId: P, topicId: null } });
    } finally {
      await sub.close();
    }
  });
});
