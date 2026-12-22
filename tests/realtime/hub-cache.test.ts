/**
 * Rechte-Cache des Echtzeitkanals (lib/realtime/hub.ts) ohne Datenbank:
 * echter `ws`-Server und -Client, Akteure, Ereignisquelle und Leserecht
 * als Platzhalter. Geprüft: eine Prüfung je Nutzer statt je Verbindung,
 * gleichzeitige Prüfungen teilen sich ein Promise, nach `accessCacheMs` wird
 * neu geprüft (nicht länger gemerkt als bisher), Rollenwechsel prüft sofort
 * neu, Fehlschläge werden nicht gemerkt, andere Nutzer getrennt.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";

import type { Actor } from "@/lib/access";
import type { EventSubscription, RealtimeEnvelope } from "@/lib/realtime/events";
import { createRealtimeServer, type RealtimeServer } from "@/lib/realtime/hub";
import type { ServerMessage } from "@/lib/realtime/protocol";

type Client = { ws: WebSocket; messages: ServerMessage[] };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let server: Server | null = null;
let rt: RealtimeServer | null = null;

afterEach(async () => {
  await rt?.close();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  rt = null;
  server = null;
});

async function setup(opts: { accessCacheMs: number; canRead: (actor: Actor, scope: { projectId: string; topicId: string | null }) => Promise<boolean> }) {
  const actors = new Map<string, Actor>([
    ["tab1", { kind: "session", userId: "u1", userRole: "USER" }],
    ["tab2", { kind: "session", userId: "u1", userRole: "USER" }],
    ["other", { kind: "session", userId: "u2", userRole: "USER" }],
  ]);
  let emit: (e: RealtimeEnvelope) => void = () => undefined;
  const subscription: EventSubscription = {
    on: (_type, handler) => {
      emit = (e) => void handler(e as never);
      return () => undefined;
    },
    close: async () => undefined,
    ready: Promise.resolve(),
  };
  rt = createRealtimeServer({
    heartbeatMs: 60_000,
    sessionCheckMs: 60_000,
    accessCacheMs: opts.accessCacheMs,
    authenticate: async (token) => (token ? (actors.get(token) ?? null) : null),
    canRead: opts.canRead,
    subscribe: () => subscription,
    authUrl: () => undefined,
    log: () => undefined,
  });
  const srv = createServer((_req, res) => res.end());
  server = srv;
  const hub = rt;
  srv.on("upgrade", (req, socket, head) => void hub.handleUpgrade(req, socket, head));
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const port = (srv.address() as AddressInfo).port;
  const connect = (token: string) =>
    new Promise<Client>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/api/ws`, { headers: { Cookie: `authjs.session-token=${token}`, Origin: `http://127.0.0.1:${port}` } });
      const messages: ServerMessage[] = [];
      ws.on("message", (data) => {
        const msg = JSON.parse(data.toString()) as ServerMessage;
        messages.push(msg);
        if (msg.type === "hello") resolve({ ws, messages });
      });
      ws.on("error", reject);
    });
  let n = 0;
  const event = (projectId = "p1"): RealtimeEnvelope =>
    ({ type: "note.updated", data: { noteId: `n${++n}`, projectId, topicId: null, version: 1 }, at: new Date().toISOString() }) as RealtimeEnvelope;
  return { actors, connect, send: (e: RealtimeEnvelope) => emit(e), event };
}

const received = (c: Client) => c.messages.filter((m) => m.type === "event").length;

describe("Echtzeitkanal: Rechte-Cache je Nutzer", () => {
  it("eine Prüfung je Nutzer statt je Verbindung, gleichzeitige teilen sich ein Promise", async () => {
    const calls: string[] = [];
    const s = await setup({
      accessCacheMs: 60_000,
      canRead: async (actor) => {
        calls.push(actor.userId);
        await sleep(30);
        return actor.userId === "u1";
      },
    });
    const [a, b, o] = [await s.connect("tab1"), await s.connect("tab2"), await s.connect("other")];
    // Zwei Ereignisse direkt hintereinander: die Prüfung läuft noch, wenn das zweite kommt.
    s.send(s.event());
    s.send(s.event());
    await sleep(150);
    expect(calls.sort()).toEqual(["u1", "u2"]);
    expect([received(a), received(b), received(o)]).toEqual([2, 2, 0]);
    // Anderer Ort: eigene Prüfung.
    s.send(s.event("p2"));
    await sleep(100);
    expect(calls.filter((u) => u === "u1")).toHaveLength(2);
    for (const c of [a, b, o]) c.ws.close();
  });

  it("nicht länger gemerkt als accessCacheMs; Rollenwechsel prüft sofort neu", async () => {
    let calls = 0;
    let allow = true;
    const s = await setup({
      accessCacheMs: 400,
      canRead: async () => {
        calls += 1;
        return allow;
      },
    });
    const a = await s.connect("tab1");
    s.send(s.event());
    await sleep(40);
    expect(calls).toBe(1);
    allow = false;
    s.send(s.event());
    await sleep(40);
    expect(calls).toBe(1); // noch gemerkt
    expect(received(a)).toBe(2);
    await sleep(400); // abgelaufen
    s.send(s.event());
    await sleep(40);
    expect(calls).toBe(2);
    expect(received(a)).toBe(2); // Recht inzwischen weg

    // Rolle geändert: kein Warten auf den Ablauf.
    allow = true;
    s.send(s.event());
    await sleep(20);
    expect(received(a)).toBe(2); // noch die gemerkte Absage
    s.actors.set("tab1", { kind: "session", userId: "u1", userRole: "ADMIN" });
    await rt!.checkSessions();
    s.send(s.event());
    await sleep(40);
    expect(calls).toBe(3);
    expect(received(a)).toBe(3);
    a.ws.close();
  });

  it("Fehlschlag der Prüfung wird nicht gemerkt", async () => {
    let calls = 0;
    const s = await setup({
      accessCacheMs: 60_000,
      canRead: async () => {
        calls += 1;
        if (calls === 1) throw new Error("Datenbank weg");
        return true;
      },
    });
    const a = await s.connect("tab1");
    s.send(s.event());
    await sleep(40);
    expect(received(a)).toBe(0);
    s.send(s.event());
    await sleep(40);
    expect(calls).toBe(2);
    expect(received(a)).toBe(1);
    a.ws.close();
  });
});
