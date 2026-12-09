/**
 * Reihenfolge der Echtzeit-Ereignisse unter Last: Viele schnell
 * aufeinanderfolgende Ereignisse (gemischt: Ort über die RAG-Registry,
 * Ort direkt im Ereignis, nutzerbezogen) müssen beim Browser in derselben
 * Reihenfolge ankommen, in der Postgres sie gemeldet hat — auch wenn die
 * Rechteprüfungen je Ereignis unterschiedlich lange dauern.
 *
 * Hintergrund (Issue #55): Mit dem Treiber-Adapter von Prisma 7 (Pool von
 * `pg`) kamen Ereignisse vertauscht an, weil der Hub jedes Ereignis für sich
 * asynchron prüfte und zustellte. Der Rechte-Cache ist hier abgeschaltet
 * (`accessCacheMs: 0`), damit jedes Ereignis wirklich die Datenbank fragt.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";

import { createDbSession } from "@/lib/auth/session-token";
import { createNote } from "@/lib/content/notes";
import { prisma } from "@/lib/prisma";
import { setProjectMember } from "@/lib/projects/service";
import { publish } from "@/lib/realtime/events";
import { createRealtimeServer, type RealtimeServer } from "@/lib/realtime/hub";
import type { ServerMessage } from "@/lib/realtime/protocol";

import { hasTestDb, makeProject, makeUser } from "./helpers";

type Received = { type: string; seq: number };
type Client = { ws: WebSocket; received: Received[] };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let server: Server;
let rt: RealtimeServer;
let origin: string;
let url: string;

function connect(token: string): Promise<Client> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { Cookie: `authjs.session-token=${token}`, Origin: origin } });
    const received: Received[] = [];
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString()) as ServerMessage;
      if (msg.type === "hello") resolve({ ws, received });
      if (msg.type === "event") {
        const seq = (msg.event.data as { seq?: unknown }).seq;
        if (typeof seq === "number") received.push({ type: msg.event.type, seq });
      }
    });
    ws.on("error", reject);
  });
}

/** LISTEN des Servers ist asynchron — warten, bis ein Probe-Ereignis durchkommt. */
async function waitForListen(c: Client, userId: string) {
  for (let i = 0; i < 50; i++) {
    await publish("drop.created", { userId, dropId: "probe", seq: -1 } as never);
    await sleep(100);
    if (c.received.some((e) => e.seq === -1)) {
      c.received.length = 0;
      return;
    }
  }
  throw new Error("LISTEN kam nicht zustande");
}

function isSorted(list: Received[]): boolean {
  return list.every((e, i) => i === 0 || list[i - 1].seq < e.seq);
}

describe.skipIf(!hasTestDb)("Echtzeit: Reihenfolge unter Last", () => {
  beforeAll(async () => {
    rt = createRealtimeServer({ heartbeatMs: 60_000, sessionCheckMs: 60_000, accessCacheMs: 0, log: () => undefined, authUrl: () => undefined });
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

  it("viele schnelle, gemischte Ereignisse kommen in Meldereihenfolge an", async () => {
    const owner = await makeUser();
    const viewer = await makeUser();
    const project = await makeProject(owner.user.id, ["thema"]);
    await setProjectMember(owner.actor, project.id, viewer.user.id, "VIEWER");
    const topicId = project.topics[0].id;
    const notes = await Promise.all(
      Array.from({ length: 5 }, (_, i) => createNote(owner.actor, { projectId: project.id, topicId: i % 2 ? topicId : null, title: `N${i}`, content: "x" })),
    );

    const o = await connect((await createDbSession(owner.user.id)).token);
    const o2 = await connect((await createDbSession(owner.user.id)).token);
    const v = await connect((await createDbSession(viewer.user.id)).token);
    await waitForListen(o, owner.user.id);
    o2.received.length = 0;
    v.received.length = 0;

    // Gemischte Ereignisse: unterschiedlich teure Empfängerbestimmung.
    const N = 300;
    const kinds = ["rag.indexed", "note.updated", "drop.created"] as const;
    const emit = (seq: number, db?: Parameters<typeof publish>[2]) => {
      const kind = kinds[seq % kinds.length];
      const note = notes[seq % notes.length];
      if (kind === "rag.indexed") return publish("rag.indexed", { sourceType: "NOTE", sourceId: note.id, state: "INDEXED", seq } as never, db);
      if (kind === "note.updated") return publish("note.updated", { noteId: note.id, projectId: project.id, topicId: note.topicId, version: seq, seq } as never, db);
      return publish("drop.created", { userId: owner.user.id, dropId: `d${seq}`, seq } as never, db);
    };

    // 1) Einzeln, so schnell wie möglich hintereinander (je eigene Anweisung).
    for (let seq = 0; seq < N; seq++) await emit(seq);
    // 2) Ein Schwung in EINER Transaktion (Postgres liefert ihn beim COMMIT am Stück).
    await prisma.$transaction(async (tx) => {
      for (let seq = N; seq < 2 * N; seq++) await emit(seq, tx);
    });
    // 3) Parallel abgeschickt: Die Meldereihenfolge legt erst Postgres fest —
    //    geprüft wird hier nur Vollständigkeit, die Ordnung der übrigen bleibt.
    await Promise.all(Array.from({ length: 30 }, (_, i) => emit(2 * N + i)));

    const total = 2 * N + 30;
    const expectedViewer = Array.from({ length: total }, (_, s) => s).filter((s) => kinds[s % kinds.length] !== "drop.created").length;
    await expect.poll(() => o.received.length, { timeout: 30_000 }).toBe(total);
    await expect.poll(() => o2.received.length, { timeout: 30_000 }).toBe(total);
    await expect.poll(() => v.received.length, { timeout: 30_000 }).toBe(expectedViewer);

    for (const c of [o, o2, v]) {
      const ordered = c.received.filter((e) => e.seq < 2 * N);
      const firstWrong = ordered.findIndex((e, i) => i > 0 && ordered[i - 1].seq > e.seq);
      expect(firstWrong, `vertauscht ab Position ${firstWrong}: ${JSON.stringify(ordered.slice(Math.max(0, firstWrong - 2), firstWrong + 2))}`).toBe(-1);
      expect(isSorted(ordered)).toBe(true);
    }
    // Alle drei Verbindungen sehen die parallel abgeschickten in DERSELBEN Reihenfolge.
    const tail = (c: Client) => c.received.filter((e) => e.seq >= 2 * N && e.type !== "drop.created").map((e) => e.seq);
    expect(tail(o)).toEqual(tail(v));
    expect(o.received.map((e) => e.seq)).toEqual(o2.received.map((e) => e.seq));

    for (const c of [o, o2, v]) c.ws.close();
  });
});
