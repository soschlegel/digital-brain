/**
 * Echtzeitkanal mit echtem `ws`-Client gegen einen Testserver
 * (createRealtimeServer an einem eigenen http-Server, echte Sitzungen,
 * echtes LISTEN/NOTIFY auf der Testdatenbank).
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";

import { createDbSession } from "@/lib/auth/session-token";
import { createNote, moveNote, setNoteChecklist, updateNote } from "@/lib/content/notes";
import { prisma } from "@/lib/prisma";
import { setProjectMember } from "@/lib/projects/service";
import { withChangeId } from "@/lib/realtime/change-id";
import { publish } from "@/lib/realtime/events";
import { createRealtimeServer, type RealtimeServer } from "@/lib/realtime/hub";
import type { ServerMessage } from "@/lib/realtime/protocol";

import { assignOrphanPlaceLinks, deleteOrphanPlaceLinks, setTaskPlaceLink } from "@/lib/tasks/place-links";
import { setTaskDone } from "@/lib/tasks/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

type Client = { ws: WebSocket; messages: ServerMessage[]; closed: Promise<{ code: number; reason: string }> };

let server: Server;
let rt: RealtimeServer;
let origin: string;
let url: string;

function connect(opts: { token?: string | null; origin?: string | null }): Promise<Client | { status: number }> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {};
    if (opts.token) headers.Cookie = `other=1; authjs.session-token=${opts.token}`;
    if (opts.origin !== null) headers.Origin = opts.origin ?? origin;
    const ws = new WebSocket(url, { headers });
    const messages: ServerMessage[] = [];
    const closed = new Promise<{ code: number; reason: string }>((r) => ws.on("close", (code, reason) => r({ code, reason: reason.toString() })));
    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString()) as ServerMessage;
      messages.push(msg);
      if (msg.type === "hello") resolve({ ws, messages, closed });
    });
    ws.on("unexpected-response", (_req, res) => {
      resolve({ status: res.statusCode ?? 0 });
      ws.terminate();
    });
    ws.on("error", (err) => {
      if (!String(err.message).includes("Unexpected server response")) reject(err);
    });
  });
}

async function connected(token: string): Promise<Client> {
  const c = await connect({ token });
  if (!("ws" in c)) throw new Error(`Verbindung abgelehnt: ${c.status}`);
  return c;
}

const events = (c: Client) => c.messages.filter((m): m is Extract<ServerMessage, { type: "event" }> => m.type === "event").map((m) => m.event);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** LISTEN des Servers ist asynchron — warten, bis ein Probe-Ereignis durchkommt. */
async function waitForListen(c: Client, userId: string) {
  for (let i = 0; i < 50; i++) {
    await publish("drop.created", { userId, dropId: "probe" });
    await sleep(100);
    if (events(c).some((e) => (e.data as { dropId?: string }).dropId === "probe")) {
      c.messages.length = 0;
      return;
    }
  }
  throw new Error("LISTEN kam nicht zustande");
}

describe.skipIf(!hasTestDb)("Echtzeitkanal (WebSocket)", () => {
  beforeAll(async () => {
    rt = createRealtimeServer({ heartbeatMs: 60_000, sessionCheckMs: 60_000, maxConnectionsPerUser: 3, log: () => undefined, authUrl: () => undefined });
    server = createServer((_req, res) => res.end());
    server.on("upgrade", (req, socket, head) => void rt.handleUpgrade(req, socket, head));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const port = (server.address() as AddressInfo).port;
    origin = `http://127.0.0.1:${port}`;
    url = `ws://127.0.0.1:${port}/api/ws`;
  });

  afterAll(async () => {
    await rt?.close();
    await new Promise((r) => server?.close(r));
  });

  it("lehnt ohne Cookie, mit fremdem/fehlendem Origin und mit halber MFA-Sitzung ab", async () => {
    const { user } = await makeUser();
    const { token } = await createDbSession(user.id);
    expect(await connect({ token: null })).toEqual({ status: 401 });
    expect(await connect({ token: "unbekannt" })).toEqual({ status: 401 });
    expect(await connect({ token, origin: "https://evil.example" })).toEqual({ status: 403 });
    expect(await connect({ token, origin: null })).toEqual({ status: 403 });

    // Halbe Sitzung: MFA eingerichtet, in dieser Sitzung nicht bestätigt.
    const mfa = await makeUser();
    await prisma.user.update({ where: { id: mfa.user.id }, data: { totpEnabledAt: new Date() } });
    const half = await createDbSession(mfa.user.id);
    expect(await connect({ token: half.token })).toEqual({ status: 401 });

    // Gesperrt.
    const blocked = await makeUser();
    const bs = await createDbSession(blocked.user.id);
    await prisma.user.update({ where: { id: blocked.user.id }, data: { status: "BLOCKED" } });
    expect(await connect({ token: bs.token })).toEqual({ status: 401 });

    const ok = await connected(token);
    expect(ok.messages[0]).toMatchObject({ type: "hello", userId: user.id });
    ok.ws.close();
  });

  it("nutzerbezogene Ereignisse nur an diesen Nutzer, alle seine Verbindungen", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const a1 = await connected((await createDbSession(a.user.id)).token);
    const a2 = await connected((await createDbSession(a.user.id)).token);
    const b1 = await connected((await createDbSession(b.user.id)).token);
    await waitForListen(a1, a.user.id);
    a2.messages.length = 0;

    await publish("drop.created", { userId: a.user.id, dropId: "d-a" });
    await publish("drop.deleted", { userId: b.user.id, dropIds: ["d-b"] });
    await expect.poll(() => events(a2).length, { timeout: 5000 }).toBe(1);
    await expect.poll(() => events(b1).length, { timeout: 5000 }).toBe(1);
    await sleep(300);
    expect(events(a1).map((e) => e.data)).toEqual([{ userId: a.user.id, dropId: "d-a" }]);
    expect(events(a2).map((e) => e.data)).toEqual([{ userId: a.user.id, dropId: "d-a" }]);
    expect(events(b1).map((e) => e.data)).toEqual([{ userId: b.user.id, dropIds: ["d-b"] }]);
    // Interne Ereignisse gehen nie hinaus.
    await publish("job.enqueued", { jobType: "system.noop" });
    await sleep(300);
    expect(events(a1)).toHaveLength(1);
    for (const c of [a1, a2, b1]) c.ws.close();
  });

  it("inhaltsbezogene Ereignisse nur bei Leserecht (rag.indexed und Konvention projectId)", async () => {
    const owner = await makeUser();
    const outsider = await makeUser();
    const viewer = await makeUser();
    const project = await makeProject(owner.user.id, ["geheim"]);
    await setProjectMember(owner.actor, project.id, viewer.user.id, "VIEWER");
    // Topic „geheim“ für den Viewer ausdrücklich gesperrt.
    await prisma.topicMember.create({ data: { topicId: project.topics[0].id, userId: viewer.user.id, role: "NONE" } });
    const note = await createNote(owner.actor, { projectId: project.id, title: "N", content: "x" });
    const secret = await createNote(owner.actor, { projectId: project.id, topicId: project.topics[0].id, title: "S", content: "y" });

    const o = await connected((await createDbSession(owner.user.id)).token);
    const x = await connected((await createDbSession(outsider.user.id)).token);
    const v = await connected((await createDbSession(viewer.user.id)).token);
    await waitForListen(o, owner.user.id);
    x.messages.length = 0;
    v.messages.length = 0;

    await publish("rag.indexed", { sourceType: "NOTE", sourceId: note.id, state: "INDEXED" });
    await publish("rag.indexed", { sourceType: "NOTE", sourceId: secret.id, state: "INDEXED" });
    await publish("rag.indexed", { sourceType: "NOTE", sourceId: "gibt-es-nicht", state: "INDEXED" });
    await publish("test.changed" as never, { projectId: project.id, topicId: null, id: "z" } as never);

    await expect.poll(() => events(o).length, { timeout: 5000 }).toBe(3);
    await expect.poll(() => events(v).length, { timeout: 5000 }).toBe(2);
    await sleep(400);
    expect(events(x)).toEqual([]);
    expect(events(v).map((e) => {
      const data = e.data as unknown as { sourceId?: string; id?: string };
      return data.sourceId ?? data.id;
    })).toEqual([note.id, "z"]);
    // Nur Kennungen, kein Inhalt.
    expect(JSON.stringify(o.messages)).not.toContain('"content"');
    for (const c of [o, x, v]) c.ws.close();
  });

  it("Abhaken mit Kennung: Das Ereignis trägt sie bis zum Browser, ein fremdes mit gleicher Version nicht", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const note = await createNote(actor, { projectId: project.id, title: "Liste", content: "- [ ] Milch" });
    const task = await prisma.task.findFirstOrThrow({ where: { noteId: note.id } });
    const c = await connected((await createDbSession(user.id)).token);
    await waitForListen(c, user.id);

    await withChangeId("tab-a-12345678", () => setTaskDone(actor, task.id, true));
    await setNoteChecklist(actor, note.id, true);
    const updates = () => events(c).filter((e) => e.type === "note.updated");
    await expect.poll(() => updates().length, { timeout: 5000 }).toBe(2);
    // Gleiche Version: Nur die Kennung unterscheidet eigenes und fremdes Ereignis.
    expect(updates().map((e) => [(e.data as { version?: number }).version, e.changeId])).toEqual([
      [2, "tab-a-12345678"],
      [2, undefined],
    ]);
    c.ws.close();
  });

  describe("Verknüpfte Aufgaben: das Ereignis fürs Ziel braucht Leserecht an beiden Orten", () => {
    const linked = (c: Client) => events(c).filter((e) => e.type === "task.linked").map((e) => e.data);

    /** Aufgabe in `source`, Ziel `target` (Projekt und Topic); je eine Verbindung pro Rolle. */
    async function fixture() {
      const owner = await makeUser();
      const source = await makeProject(owner.user.id, ["aufgaben"]);
      const target = await makeProject(owner.user.id, ["beete"]);
      const note = await createNote(owner.actor, { projectId: source.id, topicId: source.topics[0].id, title: "Ideen", content: "- [ ] Zaun streichen\n- [ ] Heizung entlüften\n" });
      const task = await prisma.task.findFirstOrThrow({ where: { noteId: note.id }, orderBy: { position: "asc" } });
      return { owner, source, target, note, task };
    }
    const open = async (userId: string) => connected((await createDbSession(userId)).token);
    const member = async (...projectIds: string[]) => {
      const m = await makeUser();
      await prisma.projectMember.createMany({ data: projectIds.map((projectId) => ({ projectId, userId: m.user.id, role: "VIEWER" as const })) });
      return m;
    };

    it("beide Orte lesbar: Ereignis; nur Ziel: gar nichts; nur Aufgabe: nichts über das Ziel", async () => {
      const { owner, source, target, note, task } = await fixture();
      const both = await open((await member(source.id, target.id)).user.id);
      const targetOnly = await open((await member(target.id)).user.id);
      const taskOnly = await open((await member(source.id)).user.id);
      // Projekt der Aufgabe lesbar, ihr Topic aber gesperrt.
      const lockedOut = await member(source.id, target.id);
      await prisma.topicMember.create({ data: { topicId: source.topics[0].id, userId: lockedOut.user.id, role: "NONE" } });
      const topicLocked = await open(lockedOut.user.id);
      const o = await open(owner.user.id);
      await waitForListen(o, owner.user.id);

      const topic = { projectId: target.id, topicId: target.topics[0].id };
      const place = { noteId: note.id, projectId: source.id, topicId: source.topics[0].id };
      await setTaskPlaceLink(owner.actor, task.id, { projectId: target.id, topicId: null }, true);
      await setTaskPlaceLink(owner.actor, task.id, { projectId: target.id, topicId: null }, true); // schon so: kein Ereignis
      await setTaskPlaceLink(owner.actor, task.id, topic, true);
      await setTaskPlaceLink(owner.actor, task.id, topic, false);
      await setTaskDone(owner.actor, task.id, true);
      const expected = [null, topic.topicId, topic.topicId].map((targetTopicId) => ({ ...place, targetProjectId: target.id, targetTopicId }));
      await expect.poll(() => events(both).length, { timeout: 5000 }).toBe(7);
      await expect.poll(() => events(taskOnly).length, { timeout: 5000 }).toBe(4);
      await sleep(400);
      for (const c of [o, both]) expect(linked(c)).toEqual(expected);
      // Kein einziges Frame, auch kein leeres.
      for (const c of [targetOnly, topicLocked]) expect(c.messages.filter((m) => m.type !== "hello")).toEqual([]);
      expect(linked(taskOnly)).toEqual([]);
      for (const leak of [target.id, target.name, target.slug, topic.topicId, "target"]) expect(JSON.stringify(taskOnly.messages)).not.toContain(leak);
      for (const c of [o, both, targetOnly, taskOnly, topicLocked]) c.ws.close();
    });

    it("Admin ohne Mitgliedschaft: privates Ziel bleibt verborgen, private Aufgabe ebenso", async () => {
      const { owner, source, target, task } = await fixture();
      const admin = await open((await makeUser("ADMIN")).user.id);
      const o = await open(owner.user.id);
      await waitForListen(o, owner.user.id);
      const goal = { projectId: target.id, topicId: null };

      await prisma.project.update({ where: { id: target.id }, data: { isPrivate: true } });
      await setTaskPlaceLink(owner.actor, task.id, goal, true);
      await expect.poll(() => linked(o).length, { timeout: 5000 }).toBe(1);
      await expect.poll(() => events(admin).length, { timeout: 5000 }).toBe(1);
      await sleep(300);
      expect(events(admin).map((e) => e.type)).toEqual(["note.updated"]);
      expect(JSON.stringify(admin.messages)).not.toContain(target.id);
      admin.ws.close();
      await admin.closed;

      // Umgekehrt (neue Verbindung, damit keine gemerkte Rechte-Antwort gilt): Aufgabe privat, Ziel für Admins offen.
      await prisma.project.update({ where: { id: target.id }, data: { isPrivate: false } });
      await prisma.project.update({ where: { id: source.id }, data: { isPrivate: true } });
      const again = await open((await makeUser("ADMIN")).user.id);
      await setTaskPlaceLink(owner.actor, task.id, goal, false);
      await expect.poll(() => linked(o).length, { timeout: 5000 }).toBe(2);
      await sleep(300);
      expect(again.messages.map((m) => m.type)).toEqual(["hello"]);
      for (const c of [o, again]) c.ws.close();
    });

    it("Zeile verschwindet, kommt zurück, wird zugeordnet oder gelöscht; Notiz zieht um", async () => {
      const { owner, source, target, note, task } = await fixture();
      const other = await makeProject(owner.user.id);
      const o = await open(owner.user.id);
      const newPlaceOnly = await open((await member(other.id, target.id)).user.id);
      await waitForListen(o, owner.user.id);
      const goal = { projectId: target.id, topicId: null };
      const at = { noteId: note.id, projectId: source.id, topicId: source.topics[0].id, targetProjectId: target.id, targetTopicId: null };
      let n = 0;
      const step = async (what: string, run: () => Promise<unknown>, data: object = at) => {
        await run();
        n++;
        await expect.poll(() => linked(o).length, { timeout: 5000, message: what }).toBe(n);
        await sleep(150);
        expect(linked(o), what).toHaveLength(n);
        expect(linked(o).at(-1), what).toEqual(data);
      };
      const rest = "- [ ] Heizung entlüften\n";
      await step("verknüpft", () => setTaskPlaceLink(owner.actor, task.id, goal, true));
      await step("Zeile weg", () => updateNote(owner.actor, note.id, { content: rest }));
      await step("Zeile zurück", () => updateNote(owner.actor, note.id, { content: `- [ ] Zaun streichen\n${rest}` }));
      await step("wieder weg", () => updateNote(owner.actor, note.id, { content: rest }));
      const heating = await prisma.task.findFirstOrThrow({ where: { noteId: note.id } });
      await step("zugeordnet", () => assignOrphanPlaceLinks(owner.actor, note.id, "Zaun streichen", heating.id));
      expect(newPlaceOnly.messages.filter((m) => m.type !== "hello")).toEqual([]);
      // Wer erst am neuen Ort lesen darf, erfährt vom Ziel aus davon — ohne den alten Ort.
      await step("verschoben", () => moveNote(owner.actor, note.id, { projectId: other.id, topicId: null }), { ...at, projectId: other.id, topicId: null });
      await expect.poll(() => linked(newPlaceOnly).length, { timeout: 5000 }).toBe(1);
      expect(JSON.stringify(newPlaceOnly.messages)).not.toContain(source.id);
      const moved = { ...at, projectId: other.id, topicId: null };
      await step("verwaist", () => updateNote(owner.actor, note.id, { content: "- [ ] ganz anderes Vorhaben\n" }), moved);
      await step("gelöscht", () => deleteOrphanPlaceLinks(owner.actor, note.id, "Heizung entlüften"), moved);
      for (const c of [o, newPlaceOnly]) c.ws.close();
    });
  });

  it("Protokoll: ping → pong, alles andere schließt (1008/1003)", async () => {
    const { user } = await makeUser();
    const { token } = await createDbSession(user.id);
    const c = await connected(token);
    c.ws.send(JSON.stringify({ type: "ping" }));
    await expect.poll(() => c.messages.some((m) => m.type === "pong"), { timeout: 3000 }).toBe(true);
    c.ws.send(JSON.stringify({ type: "subscribe", channel: "alles" }));
    expect((await c.closed).code).toBe(1008);

    const d = await connected(token);
    d.ws.send(Buffer.from([1, 2, 3]), { binary: true });
    expect((await d.closed).code).toBe(1003);

    const e = await connected(token);
    e.ws.send("x".repeat(5000));
    expect((await e.closed).code).toBe(1009);
  });

  it("höchstens N Verbindungen je Nutzer (429)", async () => {
    const { user } = await makeUser();
    const { token } = await createDbSession(user.id);
    const conns = [await connected(token), await connected(token), await connected(token)];
    expect(await connect({ token })).toEqual({ status: 429 });
    conns[0].ws.close();
    await conns[0].closed;
    await sleep(100);
    const again = await connected(token);
    for (const c of [...conns.slice(1), again]) c.ws.close();
  });

  it("ungültig gewordene Sitzung wird bei der nächsten Prüfung geschlossen (4401)", async () => {
    const { user } = await makeUser();
    const s1 = await createDbSession(user.id);
    const s2 = await createDbSession(user.id);
    const c1 = await connected(s1.token);
    const c2 = await connected(s2.token);
    // Abmelden = Sitzung weg.
    await prisma.session.delete({ where: { sessionToken: s1.token } });
    await rt.checkSessions();
    expect((await c1.closed).code).toBe(4401);
    expect(c2.ws.readyState).toBe(WebSocket.OPEN);
    // MFA neu eingerichtet/zurückgesetzt → Sitzung nur noch halb.
    await prisma.user.update({ where: { id: user.id }, data: { totpEnabledAt: new Date() } });
    await rt.checkSessions();
    expect((await c2.closed).code).toBe(4401);
    expect(rt.stats().connections).toBe(0);
  });

  it("close() schließt alle Verbindungen (1001)", async () => {
    const { user } = await makeUser();
    const { token } = await createDbSession(user.id);
    const local = createRealtimeServer({ log: () => undefined, authUrl: () => undefined });
    const srv = createServer();
    srv.on("upgrade", (req, socket, head) => void local.handleUpgrade(req, socket, head));
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const port = (srv.address() as AddressInfo).port;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/ws`, { headers: { Cookie: `authjs.session-token=${token}`, Origin: `http://127.0.0.1:${port}` } });
    const closed = new Promise<number>((r) => ws.on("close", (code) => r(code)));
    await new Promise((r) => ws.on("message", r));
    await local.close();
    expect(await closed).toBe(1001);
    await new Promise((r) => srv.close(r));
  });
});
