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
import { createNote, setNoteChecklist } from "@/lib/content/notes";
import { prisma } from "@/lib/prisma";
import { setProjectMember } from "@/lib/projects/service";
import { withChangeId } from "@/lib/realtime/change-id";
import { publish } from "@/lib/realtime/events";
import { createRealtimeServer, type RealtimeServer } from "@/lib/realtime/hub";
import type { ServerMessage } from "@/lib/realtime/protocol";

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
