/**
 * Wiedervorlage „Später wieder zeigen“ (lib/resurface) gegen die
 * Testdatenbank: Setzen/Ändern/Entfernen je Person ohne neue Version,
 * Leserecht genügt (auch im Archiv), Rechteverlust und Verschieben (nichts
 * sickert durch), Löschen und Aufräumen, Abschnitt „Wieder da“ mit
 * Gesehen/Später, Mitteilung genau einmal am Tag (Schein-Push-Dienst), MCP.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApiKey } from "@/lib/auth/api-keys";
import { formatIsoDate, zonedDate } from "@/lib/dates/zone";
import { createBookmark, deleteBookmark } from "@/lib/bookmarks/service";
import { createFile, deleteFile, moveFile, pageFiles } from "@/lib/content/files";
import { createNote, deleteNote, moveNote } from "@/lib/content/notes";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { runOrphanCleanup } from "@/lib/maintenance/cleanup";
import { setProjectHidden } from "@/lib/navigation/hidden";
import { prisma } from "@/lib/prisma";
import { setProjectArchived, setTopicArchived } from "@/lib/projects/archive";
import { setProjectMember, setTopicMember } from "@/lib/projects/service";
import { savePushSubscription } from "@/lib/push/subscriptions";
import { runReminders } from "@/lib/reminders/run";
import { getReminderPrefs, setPlaceMuted } from "@/lib/reminders/settings";
import { runResurfaceForUser } from "@/lib/resurface/notify";
import { clearResurface, getMyResurface, listResurfacing, myResurfaceOfSources, setResurface } from "@/lib/resurface/service";
import { listTasks } from "@/lib/tasks/service";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { startPushFake } from "../../scripts/push-fake.mjs";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3463/api/mcp";

/** Berliner Wanduhrzeit (Winter, +1 h) → Zeitpunkt. */
const berlin = (s: string) => new Date(`${s.replace(" ", "T")}:00+01:00`);
const NOW = berlin("2030-12-16 12:00");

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

/**
 * Anna (Eigentümerin „Familie“ mit Topics „kind“, „geheim“), Bert (VIEWER am
 * Projekt, „geheim“ für ihn gesperrt, eigenes Projekt „bert“). Notiz in
 * „kind“, Link direkt am Projekt, Notiz in „geheim“.
 */
async function setup() {
  const u = randomUUID().slice(0, 6);
  const anna = await makeUser();
  const bert = await makeUser();
  const family = await makeProject(anna.user.id, ["geheim", "kind"]);
  const [geheim, kind] = family.topics;
  await setProjectMember(anna.actor, family.id, bert.user.id, "VIEWER");
  await setTopicMember(anna.actor, geheim.id, bert.user.id, "NONE");
  const own = await makeProject(bert.user.id);
  const note = await createNote(anna.actor, { projectId: family.id, topicId: kind.id, title: `Kita-Anmeldung ${u}`, content: "Unterlagen" });
  const link = await createBookmark(anna.actor, { projectId: family.id, url: `https://example.org/${u}`, title: `Rezept ${u}`, description: "" });
  const secret = await createNote(anna.actor, { projectId: family.id, topicId: geheim.id, title: `Geheim ${u}`, content: "x" });
  return { anna, bert, family, geheim, kind, own, note, link, secret };
}

describe.skipIf(!hasTestDb)("Wiedervorlage mit Datenbank", () => {
  it("Setzen, Ändern, Entfernen: je Person, Leserecht genügt, keine neue Version, Audit", async () => {
    const s = await setup();
    const before = await prisma.note.findUniqueOrThrow({ where: { id: s.note.id } });
    // Bert darf nur lesen — eine Wiedervorlage ist sein eigener Merker.
    const v = await setResurface(s.bert.actor, { type: "NOTE", id: s.note.id, when: { text: "in 3 Monaten" } }, NOW);
    expect(v).toMatchObject({ iso: "2031-03-16", label: "16.3.2031", due: false, notify: false });
    expect(await getMyResurface(s.bert.actor, "NOTE", s.note.id, NOW)).toMatchObject({ iso: "2031-03-16" });
    // Anna sieht Berts Wiedervorlage nicht und hat ihre eigene.
    expect(await getMyResurface(s.anna.actor, "NOTE", s.note.id, NOW)).toBeNull();
    await setResurface(s.anna.actor, { type: "NOTE", id: s.note.id, when: { choice: "1w" } }, NOW);
    expect((await getMyResurface(s.anna.actor, "NOTE", s.note.id, NOW))?.iso).toBe("2030-12-23");
    expect((await getMyResurface(s.bert.actor, "NOTE", s.note.id, NOW))?.iso).toBe("2031-03-16");

    // Ändern: eine Zeile je Person und Quelle; Mitteilung bleibt ohne Angabe.
    await setResurface(s.bert.actor, { type: "NOTE", id: s.note.id, when: { text: "ab Februar" }, notify: true }, NOW);
    await setResurface(s.bert.actor, { type: "NOTE", id: s.note.id, when: { date: "2031-02-03" } }, NOW);
    expect(await getMyResurface(s.bert.actor, "NOTE", s.note.id, NOW)).toMatchObject({ iso: "2031-02-03", notify: true });
    expect(await prisma.resurface.count({ where: { sourceId: s.note.id } })).toBe(2);

    // Ungültig → verständliche Meldung, nichts geändert.
    await expect(setResurface(s.bert.actor, { type: "NOTE", id: s.note.id, when: { text: "irgendwann" } }, NOW)).rejects.toBeInstanceOf(ValidationError);
    await expect(setResurface(s.bert.actor, { type: "NOTE", id: s.note.id, when: { date: "2020-01-01" } }, NOW)).rejects.toThrow(/Vergangenheit/);

    // Keine neue Inhaltsversion.
    const after = await prisma.note.findUniqueOrThrow({ where: { id: s.note.id } });
    expect(after.version).toBe(before.version);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(await prisma.auditLog.count({ where: { action: "resurface.set", entityId: s.note.id, userId: s.bert.user.id } })).toBe(3);

    // Links ebenso.
    await setResurface(s.bert.actor, { type: "BOOKMARK", id: s.link.id, when: { choice: "1t" } }, NOW);
    expect((await getMyResurface(s.bert.actor, "BOOKMARK", s.link.id, NOW))?.iso).toBe("2030-12-17");

    // Entfernen: nur die eigene.
    expect(await clearResurface(s.bert.actor, "NOTE", s.note.id)).toBe(true);
    expect(await clearResurface(s.bert.actor, "NOTE", s.note.id)).toBe(false);
    expect(await getMyResurface(s.anna.actor, "NOTE", s.note.id, NOW)).not.toBeNull();
  });

  it("Rechte: ohne Leserecht nicht setzbar; Rechteverlust und Verschieben blenden aus, ohne Titel zu verraten", async () => {
    const s = await setup();
    const stranger = await makeUser();
    await expect(setResurface(stranger.actor, { type: "NOTE", id: s.note.id, when: { choice: "1t" } }, NOW)).rejects.toBeInstanceOf(NotFoundError);
    await expect(setResurface(s.bert.actor, { type: "NOTE", id: s.secret.id, when: { choice: "1t" } }, NOW)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getMyResurface(s.bert.actor, "NOTE", s.secret.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(setResurface(s.bert.actor, { type: "DIAGRAM", id: s.note.id, when: { choice: "1t" } } as never, NOW)).rejects.toThrow();

    await setResurface(s.bert.actor, { type: "NOTE", id: s.note.id, when: { date: "2030-12-16" } }, NOW);
    await setResurface(s.bert.actor, { type: "BOOKMARK", id: s.link.id, when: { date: "2030-12-16" } }, NOW);
    const titles = async () => (await listResurfacing(s.bert.actor, { due: true, now: NOW })).items.map((i) => i.title);
    expect(await titles()).toEqual(expect.arrayContaining([s.note.title, s.link.title]));

    // Anna verschiebt die Notiz in „geheim“: für Bert verschwunden, Zeile bleibt.
    await moveNote(s.anna.actor, s.note.id, { topicId: s.geheim.id });
    expect(await titles()).toEqual([s.link.title]);
    expect((await listResurfacing(s.bert.actor, { due: true, now: NOW })).total).toBe(1);
    // Zurück: wieder da.
    await moveNote(s.anna.actor, s.note.id, { topicId: s.kind.id });
    expect(await titles()).toContain(s.note.title);
    // Topic für Bert gesperrt → weg; Projektmitgliedschaft entzogen → alles weg.
    await setTopicMember(s.anna.actor, s.kind.id, s.bert.user.id, "NONE");
    expect(await titles()).toEqual([s.link.title]);
    await prisma.projectMember.deleteMany({ where: { projectId: s.family.id, userId: s.bert.user.id } });
    expect(await titles()).toEqual([]);
    expect(await prisma.resurface.count({ where: { userId: s.bert.user.id } })).toBe(2);
  });

  it("Archiviertes Projekt: Setzen und Entfernen gehen (nur ein eigener Merker), der Eintrag erscheint", async () => {
    const s = await setup();
    await setProjectArchived(s.anna.actor, s.family.id, true);
    await setResurface(s.bert.actor, { type: "NOTE", id: s.note.id, when: { date: "2030-12-16" } }, NOW);
    const due = await listResurfacing(s.bert.actor, { due: true, now: NOW });
    expect(due.items.map((i) => [i.title, i.archived])).toEqual([[s.note.title, true]]);
    expect(await clearResurface(s.bert.actor, "NOTE", s.note.id)).toBe(true);
  });

  it("Löschen der Quelle löscht die Wiedervorlagen aller; Aufräumen entfernt Reste ohne Quelle", async () => {
    const s = await setup();
    await setResurface(s.bert.actor, { type: "NOTE", id: s.note.id, when: { choice: "1m" } }, NOW);
    await setResurface(s.anna.actor, { type: "NOTE", id: s.note.id, when: { choice: "1m" } }, NOW);
    await setResurface(s.anna.actor, { type: "BOOKMARK", id: s.link.id, when: { choice: "1m" } }, NOW);
    await deleteNote(s.anna.actor, s.note.id);
    await deleteBookmark(s.anna.actor, s.link.id);
    expect(await prisma.resurface.count({ where: { sourceId: { in: [s.note.id, s.link.id] } } })).toBe(0);

    // Projekt gelöscht (Kaskade erreicht die Zeile nicht) → Aufräumen.
    const n2 = await createNote(s.anna.actor, { projectId: s.family.id, title: "Rest", content: "" });
    await setResurface(s.anna.actor, { type: "NOTE", id: n2.id, when: { choice: "1m" } }, NOW);
    await prisma.resurface.updateMany({ where: { sourceId: n2.id }, data: { createdAt: new Date(Date.now() - 2 * 3600_000) } });
    await prisma.project.delete({ where: { id: s.family.id } });
    expect(await prisma.resurface.count({ where: { sourceId: n2.id } })).toBe(1);
    const r = await runOrphanCleanup({ orphanMinAgeMs: 60_000 });
    if (r.skipped) return; // Datenordner gehört einer anderen Datenbank — dann prüft das der Wartungstest.
    expect(r.resurface).toBeGreaterThanOrEqual(1);
    expect(await prisma.resurface.count({ where: { sourceId: n2.id } })).toBe(0);
  });

  it("„Wieder da“: nur Fälliges, neueste zuerst, Gesehen und Später; keine Aufgabe", async () => {
    const s = await setup();
    const a = await createNote(s.anna.actor, { projectId: s.family.id, title: "A", content: "" });
    const b = await createNote(s.anna.actor, { projectId: s.family.id, title: "B", content: "" });
    await setResurface(s.anna.actor, { type: "NOTE", id: a.id, when: { date: "2030-12-16" } }, berlin("2030-12-10 12:00"));
    await setResurface(s.anna.actor, { type: "NOTE", id: b.id, when: { date: "2030-12-12" } }, berlin("2030-12-10 12:00"));
    await setResurface(s.anna.actor, { type: "BOOKMARK", id: s.link.id, when: { date: "2030-12-17" } }, berlin("2030-12-10 12:00"));
    const due = await listResurfacing(s.anna.actor, { due: true, now: NOW });
    expect(due.items.map((i) => i.title)).toEqual(["A", "B"]);
    expect(due.items[0]).toMatchObject({ due: true, type: "NOTE", projectName: s.family.name });
    expect(due.items[0].href).toBe(`/projekte/${s.family.slug}/notizen/${a.id}`);
    // Alle: die nächste zuerst.
    expect((await listResurfacing(s.anna.actor, { now: NOW })).items.map((i) => i.title)).toEqual(["B", "A", s.link.title]);
    // Gesehen → weg; Später → wieder in der Zukunft.
    await clearResurface(s.anna.actor, "NOTE", a.id, { seen: true });
    await setResurface(s.anna.actor, { type: "NOTE", id: b.id, when: { choice: "1w" } }, NOW);
    expect((await listResurfacing(s.anna.actor, { due: true, now: NOW })).items).toEqual([]);
    expect(await prisma.auditLog.count({ where: { action: "resurface.seen", entityId: a.id } })).toBe(1);
    // Keine Aufgabe: nichts in der Aufgabenliste.
    expect((await listTasks(s.anna.actor, { status: "open" })).filter((t) => [a.id, b.id].includes(t.noteId))).toEqual([]);
  });

  describe("Dateien", () => {
    const makeFile = (s: Awaited<ReturnType<typeof setup>>, topicId: string | null, name = `Garantie-${randomUUID().slice(0, 6)}.txt`) =>
      createFile(s.anna.actor, { projectId: s.family.id, topicId, name, content: Buffer.from(name) });

    it("wie Notiz und Link: Leserecht genügt, je Person, keine neue Version, Audit, „Wieder da“ mit Gesehen", async () => {
      const s = await setup();
      const file = await makeFile(s, s.kind.id);
      const before = await prisma.fileEntry.findUniqueOrThrow({ where: { id: file.id } });
      await setResurface(s.bert.actor, { type: "FILE", id: file.id, when: { text: "ab Februar" } }, NOW);
      expect(await getMyResurface(s.bert.actor, "FILE", file.id, NOW)).toMatchObject({ iso: "2031-02-01", due: false });
      expect(await getMyResurface(s.anna.actor, "FILE", file.id, NOW)).toBeNull();
      const after = await prisma.fileEntry.findUniqueOrThrow({ where: { id: file.id } });
      expect([after.version, after.updatedAt.getTime()]).toEqual([before.version, before.updatedAt.getTime()]);
      expect(await prisma.auditLog.count({ where: { action: "resurface.set", entityType: "FileEntry", entityId: file.id, userId: s.bert.user.id } })).toBe(1);

      await setResurface(s.bert.actor, { type: "FILE", id: file.id, when: { date: "2030-12-16" } }, NOW);
      const due = await listResurfacing(s.bert.actor, { due: true, now: NOW });
      expect(due.items).toHaveLength(1);
      expect(due.items[0]).toMatchObject({ type: "FILE", title: file.name, href: `/projekte/${s.family.slug}/topics/kind/dateien/${file.id}`, archived: false });
      expect(await clearResurface(s.bert.actor, "FILE", file.id, { seen: true })).toBe(true);
      expect((await listResurfacing(s.bert.actor, { due: true, now: NOW })).total).toBe(0);
    });

    it("Rechte: Fremde, gesperrtes Topic, Verschieben, entzogene Mitgliedschaft; Archiv erlaubt und gekennzeichnet", async () => {
      const s = await setup();
      const stranger = await makeUser();
      const file = await makeFile(s, s.kind.id);
      const hidden = await makeFile(s, s.geheim.id);
      await expect(setResurface(stranger.actor, { type: "FILE", id: file.id, when: { choice: "1t" } }, NOW)).rejects.toBeInstanceOf(NotFoundError);
      for (const run of [
        () => setResurface(s.bert.actor, { type: "FILE", id: hidden.id, when: { choice: "1t" } }, NOW),
        () => getMyResurface(s.bert.actor, "FILE", hidden.id, NOW),
        () => clearResurface(s.bert.actor, "FILE", hidden.id),
      ])
        await expect(run()).rejects.toBeInstanceOf(NotFoundError);

      await setResurface(s.bert.actor, { type: "FILE", id: file.id, when: { date: "2030-12-16" } }, NOW);
      const due = async () => (await listResurfacing(s.bert.actor, { due: true, now: NOW })).items.map((i) => [i.title, i.archived]);
      await moveFile(s.anna.actor, file.id, { topicId: s.geheim.id });
      expect(await due()).toEqual([]);
      await moveFile(s.anna.actor, file.id, { topicId: s.kind.id });
      expect(await due()).toEqual([[file.name, false]]);

      // Archiviertes Topic, dann archiviertes Projekt: bleibt sichtbar und setzbar.
      await setTopicArchived(s.anna.actor, s.kind.id, true);
      expect(await due()).toEqual([[file.name, true]]);
      await setTopicArchived(s.anna.actor, s.kind.id, false);
      await setProjectArchived(s.anna.actor, s.family.id, true);
      await setResurface(s.bert.actor, { type: "FILE", id: file.id, when: { date: "2030-12-16" } }, NOW);
      expect(await due()).toEqual([[file.name, true]]);
      await setProjectArchived(s.anna.actor, s.family.id, false);

      // Mitgliedschaft weg → nichts mehr, Zeile bleibt.
      await prisma.projectMember.deleteMany({ where: { projectId: s.family.id, userId: s.bert.user.id } });
      expect(await due()).toEqual([]);
      expect(await prisma.resurface.count({ where: { userId: s.bert.user.id, sourceType: "FILE" } })).toBe(1);
    });

    it("privates Projekt: Admin ohne Mitgliedschaft sieht und setzt nichts; Zeile von vorher bleibt still", async () => {
      const s = await setup();
      const admin = await makeUser("ADMIN");
      const file = await makeFile(s, null);
      await setResurface(admin.actor, { type: "FILE", id: file.id, when: { date: "2030-12-16" } }, NOW);
      const due = async () => (await listResurfacing(admin.actor, { due: true, now: NOW })).items.map((i) => i.id);
      expect(await due()).toEqual([file.id]);
      await prisma.project.update({ where: { id: s.family.id }, data: { isPrivate: true } });
      expect(await due()).toEqual([]);
      await expect(setResurface(admin.actor, { type: "FILE", id: file.id, when: { choice: "1t" } }, NOW)).rejects.toBeInstanceOf(NotFoundError);
    });

    it("Löschen nimmt die Wiedervorlagen mit; Aufräumen entfernt nur Reste ohne Datei", async () => {
      const s = await setup();
      const gone = await makeFile(s, null);
      await setResurface(s.bert.actor, { type: "FILE", id: gone.id, when: { choice: "1m" } }, NOW);
      await deleteFile(s.anna.actor, gone.id);
      expect(await prisma.resurface.count({ where: { sourceId: gone.id } })).toBe(0);

      const kept = await makeFile(s, null);
      await setResurface(s.anna.actor, { type: "FILE", id: kept.id, when: { choice: "1m" } }, NOW);
      const orphanId = `weg-${randomUUID()}`;
      await prisma.resurface.create({ data: { userId: s.anna.user.id, sourceType: "FILE", sourceId: orphanId, showFrom: new Date("2031-01-01T00:00:00Z") } });
      await prisma.resurface.updateMany({ where: { sourceId: { in: [kept.id, orphanId] } }, data: { createdAt: new Date(Date.now() - 2 * 3600_000) } });
      const r = await runOrphanCleanup({ orphanMinAgeMs: 60_000 });
      if (r.skipped) return; // wie oben
      expect(await prisma.resurface.count({ where: { sourceId: orphanId } })).toBe(0);
      expect(await prisma.resurface.count({ where: { sourceId: kept.id } })).toBe(1);
    });
  });

  it("Etiketten der Listen: nur eigene, nur die gefragten; Liste und Zählung bleiben gleich", async () => {
    const s = await setup();
    const file = await createFile(s.anna.actor, { projectId: s.family.id, name: "Etikett.txt", content: Buffer.from("x") });
    const other = await createFile(s.anna.actor, { projectId: s.family.id, name: "Ohne.txt", content: Buffer.from("y") });
    const place = { projectId: s.family.id, topicId: null };
    const before = await pageFiles(s.anna.actor, place, {});
    await setResurface(s.bert.actor, { type: "FILE", id: file.id, when: { date: "2031-03-01" } }, NOW);
    await setResurface(s.bert.actor, { type: "NOTE", id: s.note.id, when: { date: "2030-12-16" } }, NOW);
    const ids = [file.id, other.id];
    const mine = await myResurfaceOfSources(s.bert.actor, "FILE", ids, NOW);
    expect([...mine.entries()]).toEqual([[file.id, expect.objectContaining({ iso: "2031-03-01", due: false })]]);
    expect((await myResurfaceOfSources(s.anna.actor, "FILE", ids, NOW)).size).toBe(0);
    // Art gehört zum Schlüssel; Fälliges ist gekennzeichnet; leere Liste fragt nichts.
    expect((await myResurfaceOfSources(s.bert.actor, "BOOKMARK", ids, NOW)).size).toBe(0);
    expect((await myResurfaceOfSources(s.bert.actor, "NOTE", [s.note.id], NOW)).get(s.note.id)).toMatchObject({ due: true });
    expect((await myResurfaceOfSources(s.bert.actor, "NOTE", [], NOW)).size).toBe(0);
    const after = await pageFiles(s.anna.actor, place, {});
    expect([after.items.map((f) => f.id), after.total]).toEqual([before.items.map((f) => f.id), before.total]);
  });

  describe("Mitteilung", () => {
    let fake: Awaited<ReturnType<typeof startPushFake>>;
    beforeAll(async () => {
      fake = await startPushFake();
      process.env.PUSH_TEST_ORIGIN = fake.url;
    });
    afterAll(async () => {
      delete process.env.PUSH_TEST_ORIGIN;
      await fake.close();
    });

    async function subscribe(actor: Parameters<typeof savePushSubscription>[0]) {
      const sub = fake.subscribe();
      await savePushSubscription(actor, { endpoint: sub.endpoint, keys: sub.keys }, null);
      return sub;
    }

    it("genau einmal am Tag, ab der Erinnerungszeit, nicht in der Ruhezeit, nur mit Haken, Rechte beim Senden", async () => {
      const s = await setup();
      const sub = await subscribe(s.bert.actor);
      const prefs = await getReminderPrefs(s.bert.user.id);
      const day = berlin("2030-12-16 06:00");
      await setResurface(s.bert.actor, { type: "NOTE", id: s.note.id, when: { date: "2030-12-16" }, notify: true }, day);
      await setResurface(s.bert.actor, { type: "BOOKMARK", id: s.link.id, when: { date: "2030-12-16" } }, day);
      // Ruhezeit (bis 07:00), dann vor der Erinnerungszeit (08:00): nichts.
      expect(await runResurfaceForUser(s.bert.actor, prefs, berlin("2030-12-16 06:30"))).toBe("quiet");
      expect(await runResurfaceForUser(s.bert.actor, prefs, berlin("2030-12-16 07:30"))).toBe("nothing");
      expect(await runResurfaceForUser(s.bert.actor, prefs, berlin("2030-12-16 08:05"))).toBe("sent");
      const [msg] = fake.messages(sub.id);
      expect(msg.payload).toMatchObject({ title: `Wieder da: ${s.note.title}`, body: `Notiz · ${s.family.name} › kind`, url: `/projekte/${s.family.slug}/topics/kind/notizen/${s.note.id}` });
      // Genau einmal — auch über den gemeinsamen Lauf.
      expect(await runResurfaceForUser(s.bert.actor, prefs, berlin("2030-12-16 15:00"))).toBe("nothing");
      await runReminders({ now: berlin("2030-12-16 15:05") });
      expect(fake.messages(sub.id)).toHaveLength(1);
      // Am nächsten Tag nicht wieder (der Eintrag steht ja auf der Übersicht).
      expect(await runResurfaceForUser(s.bert.actor, prefs, berlin("2030-12-17 09:00"))).toBe("nothing");
      // „Später“ auf einen neuen Tag → an dem Tag wieder eine Mitteilung.
      await setResurface(s.bert.actor, { type: "NOTE", id: s.note.id, when: { date: "2030-12-20" } }, berlin("2030-12-17 09:00"));
      // Rechte zum Zeitpunkt des Sendens: inzwischen in „geheim“ → keine Mitteilung.
      await moveNote(s.anna.actor, s.note.id, { topicId: s.geheim.id });
      expect(await runResurfaceForUser(s.bert.actor, prefs, berlin("2030-12-20 09:00"))).toBe("nothing");
      await moveNote(s.anna.actor, s.note.id, { topicId: s.kind.id });
      expect(await runResurfaceForUser(s.bert.actor, prefs, berlin("2030-12-20 09:05"))).toBe("sent");
      expect(fake.messages(sub.id)).toHaveLength(2);
    });

    it("Datei: Mitteilung nennt „Datei“ und führt zu ihr", async () => {
      const s = await setup();
      const sub = await subscribe(s.bert.actor);
      const file = await createFile(s.anna.actor, { projectId: s.family.id, topicId: s.kind.id, name: "Garantie.txt", content: Buffer.from("g") });
      await setResurface(s.bert.actor, { type: "FILE", id: file.id, when: { date: "2030-12-16" }, notify: true }, berlin("2030-12-16 06:00"));
      expect(await runResurfaceForUser(s.bert.actor, await getReminderPrefs(s.bert.user.id), berlin("2030-12-16 09:00"))).toBe("sent");
      expect(fake.messages(sub.id)[0].payload).toMatchObject({
        title: "Wieder da: Garantie.txt",
        body: `Datei · ${s.family.name} › kind`,
        url: `/projekte/${s.family.slug}/topics/kind/dateien/${file.id}`,
      });
    });

    it("stumme Orte, ausgeblendete und archivierte Projekte: keine Mitteilung; mehrere gebündelt; Inhalt aus", async () => {
      const s = await setup();
      const sub = await subscribe(s.anna.actor);
      const day = berlin("2030-12-16 06:00");
      const n2 = await createNote(s.anna.actor, { projectId: s.family.id, title: "Zweite", content: "" });
      for (const id of [s.note.id, n2.id]) await setResurface(s.anna.actor, { type: "NOTE", id, when: { date: "2030-12-16" }, notify: true }, day);

      await setPlaceMuted(s.anna.actor, `t:${s.kind.id}`, true);
      await setPlaceMuted(s.anna.actor, `p:${s.family.id}`, true);
      expect(await runResurfaceForUser(s.anna.actor, await getReminderPrefs(s.anna.user.id), berlin("2030-12-16 09:00"))).toBe("nothing");
      await setPlaceMuted(s.anna.actor, `t:${s.kind.id}`, false);
      await setPlaceMuted(s.anna.actor, `p:${s.family.id}`, false);

      await setProjectHidden(s.anna.actor, s.family.id, true);
      expect(await runResurfaceForUser(s.anna.actor, await getReminderPrefs(s.anna.user.id), berlin("2030-12-16 09:00"))).toBe("nothing");
      await setProjectHidden(s.anna.actor, s.family.id, false);
      await setProjectArchived(s.anna.actor, s.family.id, true);
      expect(await runResurfaceForUser(s.anna.actor, await getReminderPrefs(s.anna.user.id), berlin("2030-12-16 09:00"))).toBe("nothing");
      // Auf der Übersicht stehen sie trotzdem (eigener Wunsch).
      expect((await listResurfacing(s.anna.actor, { due: true, now: berlin("2030-12-16 09:00") })).total).toBe(2);
      await setProjectArchived(s.anna.actor, s.family.id, false);

      await prisma.reminderSettings.upsert({ where: { userId: s.anna.user.id }, create: { userId: s.anna.user.id, showContent: false }, update: { showContent: false } });
      expect(await runResurfaceForUser(s.anna.actor, await getReminderPrefs(s.anna.user.id), berlin("2030-12-16 09:00"))).toBe("sent");
      const [msg] = fake.messages(sub.id);
      expect(msg.payload).toMatchObject({ title: "Digital Brain", body: "2 Einträge sind wieder da.", url: "/#wieder-da" });
      expect(JSON.stringify(msg.payload)).not.toContain("Zweite");
    });
  });

  describe("MCP", () => {
    beforeAll(() => resetMcpLimits());

    it("eigene Wiedervorlage in get_note/get_link, set_resurface nur mit schreibendem Key, list_resurfacing nur Lesbares", async () => {
      const s = await setup();
      // Bert: Lese-Key → list_resurfacing ja, set_resurface nicht.
      const readKey = await connect((await createApiKey(s.bert.actor, { name: "r", expiresAt: null, scopes: [{ projectId: s.family.id, access: "READ" }] })).secret);
      const tools = (await readKey.listTools()).tools.map((t) => t.name);
      expect(tools).toContain("list_resurfacing");
      expect(tools).not.toContain("set_resurface");

      // Schreibender Key (Bert darf im eigenen Projekt schreiben): Leserecht an der Familien-Notiz genügt.
      const writeKey = await connect(
        (await createApiKey(s.bert.actor, { name: "w", expiresAt: null, scopes: [{ projectId: s.family.id, access: "WRITE" }, { projectId: s.own.id, access: "WRITE" }] })).secret,
      );
      const set = await call(writeKey, "set_resurface", { type: "note", id: s.note.id, expression: "ab Februar", notify: true });
      expect(set.isError).toBeFalsy();
      const iso = (set.data?.resurface as { date: string }).date;
      expect(iso).toMatch(/-02-01$/);
      expect((await call(writeKey, "set_resurface", { type: "note", id: s.note.id })).isError).toBe(true);
      expect((await call(writeKey, "set_resurface", { type: "note", id: s.secret.id, date: "2099-01-01" })).text).toMatch(/NOT_FOUND|nicht gefunden|not found/i);

      const got = await call(readKey, "get_note", { note_id: s.note.id });
      expect(got.data?.resurface).toEqual({ date: iso, due: false, notify: true });
      expect(got.text).toContain(`resurface (yours only): from ${iso}`);
      // Anna sieht Berts Wiedervorlage nicht.
      const annaKey = await connect((await createApiKey(s.anna.actor, { name: "a", expiresAt: null, scopes: [{ projectId: s.family.id, access: "WRITE" }] })).secret);
      expect((await call(annaKey, "get_note", { note_id: s.note.id })).data?.resurface).toBeNull();
      expect((await call(annaKey, "list_resurfacing", { which: "all" })).data?.total).toBe(0);

      await call(writeKey, "set_resurface", { type: "link", id: s.link.id, date: formatIsoDate(zonedDate(new Date())) });
      expect((await call(readKey, "get_link", { link_id: s.link.id })).data?.resurface).toMatchObject({ due: true });
      const all = await call(readKey, "list_resurfacing", { which: "all" });
      expect(all.data?.total).toBe(2);
      const due = await call(readKey, "list_resurfacing", {});
      expect((due.data?.items as Array<{ id: string }>).map((i) => i.id)).toEqual([s.link.id]);

      // Key nur für das eigene Projekt: Familien-Einträge bleiben unsichtbar (Key-Scope).
      const ownKey = await connect((await createApiKey(s.bert.actor, { name: "o", expiresAt: null, scopes: [{ projectId: s.own.id, access: "WRITE" }] })).secret);
      expect((await call(ownKey, "list_resurfacing", { which: "all" })).data?.total).toBe(0);
      expect((await call(ownKey, "set_resurface", { type: "note", id: s.note.id, clear: true })).isError).toBe(true);

      // Dateien ebenso: setzen, in get_file und in der Liste, Key-Scope, entfernen.
      const file = await createFile(s.anna.actor, { projectId: s.family.id, topicId: s.kind.id, name: "Garantie.txt", content: Buffer.from("g") });
      const locked = await createFile(s.anna.actor, { projectId: s.family.id, topicId: s.geheim.id, name: "Geheim.txt", content: Buffer.from("h") });
      expect((await call(writeKey, "set_resurface", { type: "file", id: file.id, date: iso })).isError).toBeFalsy();
      expect((await call(writeKey, "set_resurface", { type: "file", id: locked.id, date: iso })).isError).toBe(true);
      const gotFile = await call(readKey, "get_file", { file_id: file.id });
      expect(gotFile.data?.resurface).toEqual({ date: iso, due: false, notify: false });
      expect(gotFile.text).toContain(`resurface (yours only): from ${iso}`);
      expect((await call(annaKey, "get_file", { file_id: file.id })).data?.resurface).toBeNull();
      const withFile = await call(readKey, "list_resurfacing", { which: "all" });
      expect(withFile.data?.items).toEqual(expect.arrayContaining([expect.objectContaining({ type: "file", id: file.id, title: "Garantie.txt" })]));
      expect(withFile.text).toContain(`(file_id ${file.id})`);
      expect(withFile.text).toContain("load: get_file");
      expect((await call(ownKey, "list_resurfacing", { which: "all" })).data?.total).toBe(0);
      expect((await call(ownKey, "set_resurface", { type: "file", id: file.id, clear: true })).isError).toBe(true);
      expect((await call(writeKey, "set_resurface", { type: "file", id: file.id, clear: true })).text).toMatch(/removed/);
      expect((await call(readKey, "get_file", { file_id: file.id })).data?.resurface).toBeNull();

      const cleared = await call(writeKey, "set_resurface", { type: "note", id: s.note.id, clear: true });
      expect(cleared.text).toMatch(/removed/);
      expect((await call(readKey, "get_note", { note_id: s.note.id })).data?.resurface).toBeNull();
    });
  });
});
