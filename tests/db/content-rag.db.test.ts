import { randomBytes } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access/types";
import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { createFile, deleteFile, getFile, readFileContent, replaceFile } from "@/lib/content/files";
import { createNote, deleteNote, getNote, listNoteVersions, moveNote, restoreNoteVersion, updateNote } from "@/lib/content/notes";
import { blobExists, blobPath, removeUnreferencedBlobs, stageBlob, UploadTooLargeError } from "@/lib/content/storage";
import { dataPath } from "@/lib/data-dir";
import { AccessDeniedError, ConflictError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { runIndexJob } from "@/lib/rag/indexing";
import { searchHits as search } from "./search-hits";
import { setTopicMember } from "@/lib/projects/service";

import { makeBrokenPdf } from "../support/fixtures";

import { hasTestDb, makeProject, makeUser } from "./helpers";

/** Deterministisches „Embedding“ (Wortbeutel) — Tests brauchen das Modell nicht. */
function fakeVector(text: string): number[] {
  const v = new Array<number>(384).fill(0);
  for (const w of text.toLowerCase().replace(/^(query|passage): /, "").match(/[\p{L}\p{N}]+/gu) ?? []) {
    let h = 7;
    for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    v[h % 384] += 1;
  }
  const n = Math.hypot(...v);
  if (n === 0) {
    v[0] = 1;
    return v;
  }
  return v.map((x) => x / n);
}
const fakeEmbed = async (texts: string[]) => texts.map(fakeVector);
const deps = { embedQuery: async (q: string) => fakeVector(q) };

async function index(sourceType: "NOTE" | "FILE", id: string) {
  return runIndexJob(sourceType, id, { embed: fakeEmbed });
}

describe.skipIf(!hasTestDb)("Inhalte und RAG mit Datenbank", () => {
  it("Ablage: Hash, Größenlimit, atomare Ablage, Aufräumen", async () => {
    const content = randomBytes(1000);
    const staged = await stageBlob(content);
    expect(staged.size).toBe(1000);
    expect(staged.sha256).toMatch(/^[0-9a-f]{64}$/);
    // Zu groß → abgebrochen, temporäre Datei weg
    const before = await readdir(path.join(dataPath("files"), "tmp"));
    await expect(stageBlob(randomBytes(2048), 1024)).rejects.toBeInstanceOf(UploadTooLargeError);
    const after = await readdir(path.join(dataPath("files"), "tmp"));
    expect(after.length).toBe(before.length);
    await import("@/lib/content/storage").then((s) => s.discardBlob(staged));
    expect(() => blobPath("../../etc/passwd")).toThrow();
  });

  it("Notizen: Versionen, Konflikt, Wiederherstellen, Rechte, Index-Job", async () => {
    const { user: owner, actor } = await makeUser();
    const { actor: viewer } = await makeUser();
    const project = await makeProject(owner.id, ["a"]);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });

    const note = await createNote(actor, { projectId: project.id, title: "Erste", content: "Inhalt eins" });
    expect(note.version).toBe(1);
    const job = await prisma.job.findFirst({ where: { dedupeKey: `index:NOTE:${note.id}`, status: "PENDING" } });
    expect(job?.type).toBe("rag.index");
    expect((await prisma.indexStatus.findFirst({ where: { sourceId: note.id } }))?.state).toBe("PENDING");

    const v2 = await updateNote(actor, note.id, { content: "Inhalt zwei", baseVersion: 1 });
    expect(v2.version).toBe(2);
    // Gleicher Inhalt → keine neue Version
    expect((await updateNote(actor, note.id, { content: "Inhalt zwei" })).version).toBe(2);
    await expect(updateNote(actor, note.id, { content: "veraltet", baseVersion: 1 })).rejects.toBeInstanceOf(ConflictError);
    // Nur ein offener Index-Job je Notiz
    expect(await prisma.job.count({ where: { dedupeKey: `index:NOTE:${note.id}`, status: "PENDING" } })).toBe(1);

    const restored = await restoreNoteVersion(actor, note.id, 1);
    expect(restored.version).toBe(3);
    expect(restored.content).toBe("Inhalt eins");
    expect((await listNoteVersions(actor, note.id)).map((v) => v.version)).toEqual([3, 2, 1]);

    // VIEWER liest, ändert nicht; Fremde sehen nichts
    expect((await getNote(viewer, note.id)).canEdit).toBe(false);
    await expect(updateNote(viewer, note.id, { content: "x" })).rejects.toBeInstanceOf(AccessDeniedError);
    const { actor: stranger } = await makeUser();
    await expect(getNote(stranger, note.id)).rejects.toBeInstanceOf(NotFoundError);

    // Index, dann Verschieben: Chunks wechseln sofort ins Topic
    await index("NOTE", note.id);
    expect(await prisma.chunk.count({ where: { sourceId: note.id, topicId: null } })).toBeGreaterThan(0);
    await moveNote(actor, note.id, { topicId: project.topics[0].id });
    expect(await prisma.chunk.count({ where: { sourceId: note.id, topicId: project.topics[0].id } })).toBeGreaterThan(0);
    expect(await prisma.chunk.count({ where: { sourceId: note.id, topicId: null } })).toBe(0);

    // Löschen entfernt Chunks und Status
    await deleteNote(actor, note.id);
    expect(await prisma.chunk.count({ where: { sourceId: note.id } })).toBe(0);
    expect(await prisma.indexStatus.count({ where: { sourceId: note.id } })).toBe(0);
    expect(await prisma.noteVersion.count({ where: { noteId: note.id } })).toBe(0);
  });

  it("Dateien: Versionen, alte Fassung abrufbar, Inhalte erst ohne Verweis gelöscht", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const shared = Buffer.from(`gemeinsamer Inhalt ${randomBytes(8).toString("hex")}`);
    const f1 = await createFile(actor, { projectId: project.id, folder: "/docs//", name: "a.txt", content: shared });
    expect(f1.folder).toBe("docs");
    expect(f1.mimeType).toBe("text/plain");
    await expect(createFile(actor, { projectId: project.id, folder: "docs", name: "a.txt", content: Buffer.from("x") })).rejects.toBeInstanceOf(ConflictError);
    const f2 = await createFile(actor, { projectId: project.id, name: "b.txt", content: shared });
    expect(f2.sha256).toBe(f1.sha256);

    const v2content = Buffer.from(`neu ${randomBytes(8).toString("hex")}`);
    const r = await replaceFile(actor, f1.id, { content: v2content });
    expect(r.version).toBe(2);
    expect(r.name).toBe("a.txt");
    expect((await readFileContent(actor, f1.id)).content.equals(v2content)).toBe(true);
    expect((await readFileContent(actor, f1.id, { version: 1 })).content.equals(shared)).toBe(true);
    expect((await getFile(actor, f1.id)).versions.map((v) => v.version)).toEqual([2, 1]);

    // f1 löschen: v2-Inhalt verschwindet, gemeinsamer Inhalt bleibt (f2)
    await deleteFile(actor, f1.id);
    expect(await blobExists(r.sha256)).toBe(false);
    expect(await blobExists(f1.sha256)).toBe(true);
    await deleteFile(actor, f2.id);
    expect(await blobExists(f1.sha256)).toBe(false);
    expect(await removeUnreferencedBlobs([f1.sha256])).toBe(0);
  });

  it("Indexierung: Chunks ersetzen, nicht indexierbar, verschwundene Quelle", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const md = "# Titel\n\nErster Abschnitt.\n\n## Unterpunkt\n\nZweiter Abschnitt.";
    const f = await createFile(actor, { projectId: project.id, name: "doku.md", content: Buffer.from(md) });
    expect(await index("FILE", f.id)).toEqual({ result: "indexed", chunks: 2 });
    const chunks = await prisma.chunk.findMany({ where: { sourceId: f.id }, orderBy: { position: "asc" } });
    expect(chunks.map((c) => (c.metadata as { heading?: string[] }).heading)).toEqual([["Titel"], ["Titel", "Unterpunkt"]]);
    const withVec = await prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM "Chunk" WHERE "sourceId" = ${f.id} AND "embedding" IS NOT NULL AND "tsv" IS NOT NULL`;
    expect(Number(withVec[0].n)).toBe(2);

    // Ersetzen → erneut indexieren ersetzt (nicht ergänzt)
    await replaceFile(actor, f.id, { content: Buffer.from("Nur noch ein Satz.") });
    await index("FILE", f.id);
    expect(await prisma.chunk.count({ where: { sourceId: f.id } })).toBe(1);

    const png = await createFile(actor, { projectId: project.id, name: "bild.png", content: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]) });
    expect((await index("FILE", png.id)).result).toBe("unsupported");
    expect((await prisma.indexStatus.findFirst({ where: { sourceId: png.id } }))?.state).toBe("UNSUPPORTED");

    // Defektes PDF: nicht indexierbar mit Grund, kein FAILED (Wiederholen hilft nicht)
    const broken = await createFile(actor, { projectId: project.id, name: "kaputt.pdf", content: makeBrokenPdf() });
    expect(await index("FILE", broken.id)).toEqual({ result: "unsupported", reason: "PDF ist beschädigt oder kein gültiges PDF." });
    expect(await prisma.indexStatus.findFirst({ where: { sourceId: broken.id } })).toMatchObject({
      state: "UNSUPPORTED",
      message: "PDF ist beschädigt oder kein gültiges PDF.",
    });

    expect(await runIndexJob("NOTE", "gibt-es-nicht", { embed: fakeEmbed })).toEqual({ result: "gone" });
  });

  it("Suche: Rechtefilter im SQL (Topic-Rolle NONE, Fremde, API-Key-Scope)", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["offen", "zu"]);
    const [offen, zu] = project.topics;
    const word = `zebra${randomBytes(4).toString("hex")}`;
    const mk = async (topicId: string | null, title: string) => {
      const n = await createNote(actor, { projectId: project.id, topicId, title, content: `Der ${word} steht im Bereich ${title}.` });
      await index("NOTE", n.id);
      return n;
    };
    const atProject = await mk(null, "Projektebene");
    const inOffen = await mk(offen.id, "Offen");
    const inZu = await mk(zu.id, "Zu");

    const ids = async (a: Actor, extra: Partial<Parameters<typeof search>[1]> = {}) =>
      (await search(a, { query: word, limit: 20, ...extra }, deps)).map((h) => h.sourceId).sort();

    // Eigentümer: alles; Treffer haben Titel, Link, Ausschnitt
    expect(await ids(actor)).toEqual([atProject.id, inOffen.id, inZu.id].sort());
    const hit = (await search(actor, { query: word, topicId: offen.id }, deps))[0];
    expect(hit).toMatchObject({ sourceType: "NOTE", sourceId: inOffen.id, title: "Offen", topicId: offen.id });
    expect(hit.href).toBe(`/projekte/${project.slug}/topics/offen/notizen/${inOffen.id}`);
    expect(hit.snippet).toContain(word);
    expect(hit.textRank).toBe(1);

    // Projekt-VIEWER mit Topic-Rolle NONE auf „zu“
    const { actor: viewer } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });
    await setTopicMember(actor, zu.id, viewer.userId, "NONE");
    expect(await ids(viewer)).toEqual([atProject.id, inOffen.id].sort());
    expect(await ids(viewer, { topicId: zu.id })).toEqual([]);

    // Nur Topic-Mitglied „offen“: sieht nur dieses Topic
    const { actor: topicOnly } = await makeUser();
    await setTopicMember(actor, offen.id, topicOnly.userId, "VIEWER");
    expect(await ids(topicOnly)).toEqual([inOffen.id]);

    // Fremder: nichts
    const { actor: stranger } = await makeUser();
    expect(await ids(stranger)).toEqual([]);

    // API-Key des Eigentümers, nur auf Topic „offen“ (READ)
    const { secret: key } = await createApiKey(actor, { name: "test", expiresAt: null, scopes: [{ topicId: offen.id, access: "READ" }] });
    const keyActor = await actorFromApiKey(key);
    expect(keyActor).not.toBeNull();
    expect(await ids(keyActor!)).toEqual([inOffen.id]);
    // Key ohne passenden Scope: nichts
    const other = await makeProject(owner.id);
    const { secret: key2 } = await createApiKey(actor, { name: "andere", expiresAt: null, scopes: [{ projectId: other.id, access: "READ" }] });
    expect(await ids((await actorFromApiKey(key2))!)).toEqual([]);

    // Quellart-Filter
    expect(await ids(actor, { sourceTypes: ["FILE"] })).toEqual([]);
  });

  it("Upload-Ablage liegt nur unter DATA_DIR/files", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const f = await createFile(actor, { projectId: project.id, name: "x.bin", content: randomBytes(64) });
    const p = blobPath(f.sha256);
    expect(p.startsWith(dataPath("files"))).toBe(true);
    expect((await stat(p)).size).toBe(64);
  });
});
