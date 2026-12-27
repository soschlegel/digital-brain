/**
 * Transfer-Ablage (lib/drops): Besitzer-Isolation, Datei-Ablage, Limits und
 * Kontingent, Ablauf und Aufräumen, Übernahme mit/ohne Schreibrecht,
 * Ereignisse.
 */
import { randomBytes } from "node:crypto";
import { readdir } from "node:fs/promises";

import { afterEach, describe, expect, it } from "vitest";

import { readFileContent } from "@/lib/content/files";
import { getNote } from "@/lib/content/notes";
import { UploadTooLargeError } from "@/lib/content/storage";
import { dataPath } from "@/lib/data-dir";
import {
  createFileDrop,
  createTextDrop,
  deleteAllDrops,
  deleteDrop,
  DropQuotaError,
  extendDrop,
  getDrop,
  importDrop,
  listDrops,
  openDropContent,
  purgeExpiredDrops,
  readDropContent,
  runDropCleanup,
} from "@/lib/drops/service";
import { AccessDeniedError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { setProjectMember } from "@/lib/projects/service";
import { subscribeEvents, type RealtimeEnvelope } from "@/lib/realtime/events";

import { hasTestDb, makeProject, makeUser } from "./helpers";

async function streamToBuffer(s: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of s) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

const ENV_KEYS = ["MAX_DROP_BYTES", "MAX_DROPS_PER_USER", "MAX_DROP_TOTAL_BYTES", "DROP_TTL_HOURS"] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

describe.skipIf(!hasTestDb)("Transfer-Ablage mit Datenbank", () => {
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  it("nur der Besitzer sieht, lädt, verlängert, übernimmt und löscht seine Einträge", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const project = await makeProject(b.user.id); // B darf dort schreiben
    const text = await createTextDrop(a.actor, { text: "Geheimer Text von A", deviceLabel: "Windows · Chrome" });
    const file = await createFileDrop(a.actor, { name: "a.txt", content: Buffer.from("Datei von A") });

    expect((await listDrops(a.actor)).map((d) => d.id)).toEqual([file.id, text.id]);
    expect(await listDrops(b.actor)).toEqual([]);
    for (const id of [text.id, file.id]) {
      await expect(getDrop(b.actor, id)).rejects.toBeInstanceOf(NotFoundError);
      await expect(openDropContent(b.actor, id)).rejects.toBeInstanceOf(NotFoundError);
      await expect(readDropContent(b.actor, id)).rejects.toBeInstanceOf(NotFoundError);
      await expect(extendDrop(b.actor, id)).rejects.toBeInstanceOf(NotFoundError);
      await expect(deleteDrop(b.actor, id)).rejects.toBeInstanceOf(NotFoundError);
      await expect(importDrop(b.actor, id, { projectId: project.id })).rejects.toBeInstanceOf(NotFoundError);
    }
    expect(await deleteAllDrops(b.actor)).toBe(0);
    expect(await listDrops(a.actor)).toHaveLength(2);
    expect((await getDrop(a.actor, text.id)).deviceLabel).toBe("Windows · Chrome");
  });

  it("Datei: Inhalt unverändert, Ablage nur unter serverseitigem Schlüssel, Löschen entfernt die Datei", async () => {
    const { actor } = await makeUser();
    const content = randomBytes(5000);
    const drop = await createFileDrop(actor, { name: "böse seite.html", content, mimeType: "image/png" });
    expect(drop.fileName).toBe("böse seite.html");
    const row = await prisma.drop.findUniqueOrThrow({ where: { id: drop.id } });
    expect(row.storageKey).toMatch(/^[0-9a-f]{32}$/);
    // Maßgeblich ist die Endung, nicht der Browserwert (ausgeliefert wird HTML trotzdem nie als HTML).
    expect(row.mimeType).toBe("text/html");
    expect(await readdir(dataPath("drops"))).toContain(row.storageKey);
    const { meta, stream } = await openDropContent(actor, drop.id);
    expect(meta.size).toBe(5000);
    expect((await streamToBuffer(stream)).equals(content)).toBe(true);
    const head = await readDropContent(actor, drop.id, { maxBytes: 100 });
    expect(head.content.length).toBe(100);
    expect(head.truncated).toBe(true);
    await deleteDrop(actor, drop.id);
    expect(await readdir(dataPath("drops"))).not.toContain(row.storageKey);
    await expect(getDrop(actor, drop.id)).rejects.toBeInstanceOf(NotFoundError);
  }, 30_000);

  it("Dateinamen mit Schrägstrich werden abgelehnt (nie Teil eines Pfads)", async () => {
    const { actor } = await makeUser();
    await expect(createFileDrop(actor, { name: "../x", content: Buffer.from("x") })).rejects.toThrow(/Schrägstriche/);
  });

  it("Text: leer abgelehnt, Zeilenenden vereinheitlicht, als .txt herunterladbar", async () => {
    const { actor } = await makeUser();
    await expect(createTextDrop(actor, { text: "   \n " })).rejects.toThrow();
    const d = await createTextDrop(actor, { text: "Zeile 1\r\nZeile 2" });
    expect(d.text).toBe("Zeile 1\nZeile 2");
    const { meta, content } = await readDropContent(actor, d.id);
    expect(meta.name).toMatch(/^text-\d{4}-\d{2}-\d{2}-\d{4}\.txt$/);
    expect(meta.mimeType).toBe("text/plain");
    expect(content.toString("utf8")).toBe("Zeile 1\nZeile 2");
  });

  it("Größenlimit je Datei (MAX_DROP_BYTES) und Kontingent (Anzahl, Bytes)", async () => {
    const { actor } = await makeUser();
    process.env.MAX_DROP_BYTES = "100";
    await expect(createFileDrop(actor, { name: "gross.bin", content: randomBytes(101) })).rejects.toBeInstanceOf(UploadTooLargeError);
    expect(await listDrops(actor)).toHaveLength(0);

    process.env.MAX_DROP_TOTAL_BYTES = "150";
    await createFileDrop(actor, { name: "eins.bin", content: randomBytes(100) });
    const err = await createFileDrop(actor, { name: "zwei.bin", content: randomBytes(60) }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DropQuotaError);
    expect((err as DropQuotaError).status).toBe(413);

    process.env.MAX_DROPS_PER_USER = "2";
    await createTextDrop(actor, { text: "zwei" });
    const err2 = await createTextDrop(actor, { text: "drei" }).catch((e: unknown) => e);
    expect(err2).toBeInstanceOf(DropQuotaError);
    expect((err2 as DropQuotaError).status).toBe(409);
    expect(await listDrops(actor)).toHaveLength(2);
  });

  it("Ablauf: abgelaufen ist unsichtbar, Aufräumen löscht samt Datei, meldet drop.deleted und plant neu", async () => {
    const { user, actor } = await makeUser();
    process.env.DROP_TTL_HOURS = "1";
    const old = await createFileDrop(actor, { name: "alt.txt", content: Buffer.from("alt") });
    const keep = await createTextDrop(actor, { text: "bleibt" });
    expect(keep.expiresAt.getTime() - Date.now()).toBeGreaterThan(3500_000);
    expect(keep.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(3600_000);
    const job = await prisma.job.findFirst({ where: { type: "drops.cleanup", status: "PENDING" } });
    expect(job).not.toBeNull();

    const row = await prisma.drop.update({ where: { id: old.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await listDrops(actor)).map((d) => d.id)).toEqual([keep.id]);
    await expect(getDrop(actor, old.id)).rejects.toBeInstanceOf(NotFoundError);

    const seen: RealtimeEnvelope[] = [];
    const sub = subscribeEvents({ log: () => undefined });
    sub.on("drop.deleted", (e) => void seen.push(e));
    await sub.ready;
    try {
      const { removed, nextRunAt } = await runDropCleanup({});
      expect(removed).toBeGreaterThanOrEqual(1);
      expect(nextRunAt).not.toBeNull();
      expect(await prisma.drop.findUnique({ where: { id: old.id } })).toBeNull();
      expect(await readdir(dataPath("drops"))).not.toContain(row.storageKey);
      expect(await prisma.drop.findUnique({ where: { id: keep.id } })).not.toBeNull();
      await expect.poll(() => seen.some((e) => (e.data as { dropIds: string[] }).dropIds.includes(old.id)), { timeout: 5000 }).toBe(true);
      const mine = seen.find((e) => (e.data as { dropIds: string[] }).dropIds.includes(old.id))!;
      expect((mine.data as { userId: string }).userId).toBe(user.id);
    } finally {
      await sub.close();
    }
    // Verlängern setzt die Frist neu.
    await prisma.drop.update({ where: { id: keep.id }, data: { expiresAt: new Date(Date.now() + 60_000) } });
    const ext = await extendDrop(actor, keep.id);
    expect(ext.expiresAt.getTime() - Date.now()).toBeGreaterThan(3500_000);
    expect(await purgeExpiredDrops()).toBe(0);
  });

  it("Übernahme: Text als Notiz bzw. Datei, Datei als Datei — nur mit Schreibrecht", async () => {
    const owner = await makeUser();
    const viewer = await makeUser();
    const project = await makeProject(owner.user.id, ["eingang"]);
    const topic = project.topics[0];
    await setProjectMember(owner.actor, project.id, viewer.user.id, "VIEWER");

    // Viewer legt eigene Einträge ab, darf sie aber nicht ins Projekt übernehmen.
    const vText = await createTextDrop(viewer.actor, { text: "Darf nicht rein" });
    await expect(importDrop(viewer.actor, vText.id, { projectId: project.id, topicId: topic.id })).rejects.toBeInstanceOf(AccessDeniedError);
    const stranger = await makeUser();
    const sText = await createTextDrop(stranger.actor, { text: "Fremd" });
    await expect(importDrop(stranger.actor, sText.id, { projectId: project.id })).rejects.toBeInstanceOf(NotFoundError);
    expect(await listDrops(viewer.actor)).toHaveLength(1);
    expect(await prisma.note.count({ where: { projectId: project.id } })).toBe(0);

    const t = await createTextDrop(owner.actor, { text: "# Einkauf\n- Milch" });
    const asNote = await importDrop(owner.actor, t.id, { projectId: project.id, topicId: topic.id });
    expect(asNote).toMatchObject({ kind: "note", projectId: project.id, topicId: topic.id, deleted: false });
    const note = await getNote(owner.actor, asNote.id);
    expect(note.title).toBe("Einkauf");
    expect(note.content).toBe("# Einkauf\n- Milch");

    const asFile = await importDrop(owner.actor, t.id, { projectId: project.id, as: "file", name: "einkauf.md", deleteAfter: true });
    expect(asFile).toMatchObject({ kind: "file", topicId: null, deleted: true });
    expect((await readFileContent(owner.actor, asFile.id)).content.toString("utf8")).toBe("# Einkauf\n- Milch");
    await expect(getDrop(owner.actor, t.id)).rejects.toBeInstanceOf(NotFoundError);

    const bytes = randomBytes(3000);
    const f = await createFileDrop(owner.actor, { name: "bild.png", content: bytes });
    await expect(importDrop(owner.actor, f.id, { projectId: project.id, as: "note" })).rejects.toThrow(/nur als Datei/);
    const imported = await importDrop(owner.actor, f.id, { projectId: project.id, topicId: topic.id, folder: "Transfer" });
    const content = await readFileContent(owner.actor, imported.id);
    expect(content.meta.name).toBe("bild.png");
    expect(content.content.equals(bytes)).toBe(true);
    // Eintrag bleibt ohne deleteAfter erhalten.
    expect((await getDrop(owner.actor, f.id)).id).toBe(f.id);
    const audit = await prisma.auditLog.findMany({ where: { entityType: "Drop", entityId: f.id }, select: { action: true } });
    expect(audit.map((a) => a.action).sort()).toEqual(["drop.create", "drop.import"]);
  }, 30_000);

  it("Übernahme: eine reine Adresse wird ein Link, nicht doppelt und nur mit Schreibrecht", async () => {
    const owner = await makeUser();
    const viewer = await makeUser();
    const project = await makeProject(owner.user.id, ["eingang"]);
    const place = { projectId: project.id, topicId: project.topics[0].id };
    await setProjectMember(owner.actor, project.id, viewer.user.id, "VIEWER");
    const url = "https://example.org/anleitung?teil=2";

    const vDrop = await createTextDrop(viewer.actor, { text: url });
    await expect(importDrop(viewer.actor, vDrop.id, place)).rejects.toBeInstanceOf(AccessDeniedError);

    // „as: note“ schickt die Oberfläche; Leerraum um die Adresse stört nicht.
    const drop = await createTextDrop(owner.actor, { text: `  ${url}\n` });
    const asLink = await importDrop(owner.actor, drop.id, { ...place, as: "note", title: "Anleitung" });
    expect(asLink).toMatchObject({ kind: "link", ...place, duplicate: false, deleted: false });
    expect(await prisma.bookmark.findUniqueOrThrow({ where: { id: asLink.id } })).toMatchObject({ url, title: "Anleitung", ...place });

    const again = await importDrop(owner.actor, drop.id, { ...place, deleteAfter: true });
    expect(again).toMatchObject({ kind: "link", id: asLink.id, duplicate: true, deleted: true });
    expect(await prisma.bookmark.count({ where: { projectId: project.id } })).toBe(1);
    expect(await prisma.note.count({ where: { projectId: project.id } })).toBe(0);

    // Ausdrücklich als Datei bleibt Datei; Text um die Adresse bleibt Notiz.
    const file = await createTextDrop(owner.actor, { text: url });
    expect((await importDrop(owner.actor, file.id, { ...place, as: "file" })).kind).toBe("file");
    const text = await createTextDrop(owner.actor, { text: `Bitte lesen: ${url}` });
    expect((await importDrop(owner.actor, text.id, place)).kind).toBe("note");
  }, 30_000);

  it("Ereignisse: drop.created und drop.deleted tragen nur Kennungen", async () => {
    const { user, actor } = await makeUser();
    const seen: RealtimeEnvelope[] = [];
    const sub = subscribeEvents({ log: () => undefined });
    sub.on("*", (e) => {
      if (e.type.startsWith("drop.")) seen.push(e);
    });
    await sub.ready;
    try {
      const d = await createTextDrop(actor, { text: "streng geheim" });
      await deleteAllDrops(actor);
      await expect.poll(() => seen.filter((e) => (e.data as { userId: string }).userId === user.id).length, { timeout: 5000 }).toBe(2);
      const mine = seen.filter((e) => (e.data as { userId: string }).userId === user.id);
      expect(mine.map((e) => e.type)).toEqual(["drop.created", "drop.deleted"]);
      expect(mine[0].data).toEqual({ userId: user.id, dropId: d.id });
      expect(JSON.stringify(mine)).not.toContain("streng geheim");
    } finally {
      await sub.close();
    }
  });
});
