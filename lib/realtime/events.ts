/**
 * Ereignisbus zwischen Worker, Server und (über WebSocket) Browsern:
 * Postgres NOTIFY/LISTEN auf EINEM Kanal, Nutzlast als JSON-Umschlag
 * `{ type, data, at, changeId? }`.
 *
 * Ereignistypen sind erweiterbar per Declaration Merging — jeder Bereich in
 * SEINER Datei:
 *
 *   declare module "@/lib/realtime/events" {
 *     interface RealtimeEvents {
 *       "drop.created": { userId: string; dropId: string };
 *     }
 *   }
 *
 * Wichtig: Ereignisse tragen nur Kennungen, keine Inhalte — der Empfänger
 * lädt nach und prüft dabei die Rechte (lib/access). NOTIFY-Nutzlasten sind
 * auf knapp 8000 Bytes begrenzt.
 */
import pg from "pg";

import { prisma, type Db } from "@/lib/prisma";

import { currentChangeId } from "./change-id";

export interface RealtimeEvents {
  /** Ein Job wurde eingestellt (weckt den Worker). */
  "job.enqueued": { jobType: string };
}

export type RealtimeEventType = keyof RealtimeEvents;

export type RealtimeEnvelope<T extends RealtimeEventType = RealtimeEventType> = {
  type: T;
  data: RealtimeEvents[T];
  /** ISO-Zeitpunkt des Versands. */
  at: string;
  /** Kennung der auslösenden Änderung im Browser (change-id.ts), falls er eine mitgab. */
  changeId?: string;
};

export const EVENT_CHANNEL = "digitalbrain_events";
export const MAX_PAYLOAD_BYTES = 7900;

export function encodeEvent<T extends RealtimeEventType>(type: T, data: RealtimeEvents[T], now = new Date()): string {
  const changeId = currentChangeId();
  const text = JSON.stringify({ type, data, at: now.toISOString(), ...(changeId ? { changeId } : {}) } satisfies RealtimeEnvelope<T>);
  if (Buffer.byteLength(text, "utf8") > MAX_PAYLOAD_BYTES) {
    throw new Error(`Ereignis ${type} zu groß für NOTIFY — nur Kennungen verschicken.`);
  }
  return text;
}

/** Robust gegen fremde/kaputte Nutzlasten: null statt Ausnahme. */
export function decodeEvent(payload: string | undefined | null): RealtimeEnvelope | null {
  if (!payload) return null;
  try {
    const v = JSON.parse(payload) as Partial<RealtimeEnvelope>;
    if (!v || typeof v.type !== "string" || typeof v.at !== "string" || typeof v.data !== "object" || v.data === null) return null;
    return v as RealtimeEnvelope;
  } catch {
    return null;
  }
}

/** Veröffentlicht ein Ereignis. In einer Transaktion (`db`) erst mit COMMIT sichtbar. */
export async function publish<T extends RealtimeEventType>(type: T, data: RealtimeEvents[T], db: Db = prisma): Promise<void> {
  const payload = encodeEvent(type, data);
  await db.$executeRaw`SELECT pg_notify(${EVENT_CHANNEL}, ${payload})`;
}

export type EventHandler = (event: RealtimeEnvelope) => void | Promise<void>;

export type EventSubscription = {
  /** Handler für einen Typ (oder "*" für alle); liefert eine Abmeldefunktion. */
  on<T extends RealtimeEventType>(type: T | "*", handler: (event: RealtimeEnvelope<T>) => void | Promise<void>): () => void;
  /**
   * Erfüllt, sobald LISTEN zum ersten Mal steht — ab dann kommen Ereignisse
   * an. Scheitert das Verbinden, bleibt es offen, bis ein Wiederverbinden
   * gelingt; abgelehnt nur, wenn `close()` vorher kommt. Wer nicht wartet,
   * bekommt auch keine unbehandelte Ablehnung.
   */
  ready: Promise<void>;
  close(): Promise<void>;
};

/**
 * Abonniert den Ereigniskanal über eine EIGENE pg-Verbindung (LISTEN hält
 * die Verbindung fest; Prismas Pool taugt dafür nicht). Bricht sie ab, wird
 * mit wachsender Pause neu verbunden. Ereignisse während der Lücke gehen
 * verloren — Empfänger müssen nach einem Wiederverbinden ggf. neu laden
 * (`onReconnect`).
 */
export function subscribeEvents(
  opts: { connectionString?: string; onReconnect?: () => void; log?: (msg: string) => void } = {},
): EventSubscription {
  const connectionString = opts.connectionString ?? process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL fehlt.");
  const log = opts.log ?? ((m: string) => console.warn(`[events] ${m}`));
  const handlers = new Map<string, Set<EventHandler>>();
  let client: pg.Client | null = null;
  let closed = false;
  let retry = 0;
  let timer: NodeJS.Timeout | null = null;
  let markReady!: () => void;
  let failReady!: (err: Error) => void;
  let isReady = false;
  const ready = new Promise<void>((resolve, reject) => {
    markReady = () => {
      isReady = true;
      resolve();
    };
    failReady = reject;
  });
  // Produktive Aufrufer warten nicht auf `ready`; ohne diesen Fänger würde
  // ein close() vor dem ersten LISTEN als unbehandelte Ablehnung enden.
  ready.catch(() => undefined);

  const dispatch = (event: RealtimeEnvelope) => {
    for (const key of [event.type, "*"]) {
      for (const h of handlers.get(key) ?? []) {
        Promise.resolve()
          .then(() => h(event))
          .catch((err) => log(`Handler für ${event.type} fehlgeschlagen: ${String(err)}`));
      }
    }
  };

  const connect = async () => {
    if (closed) return;
    const c = new pg.Client({ connectionString });
    client = c;
    c.on("notification", (msg) => {
      if (msg.channel !== EVENT_CHANNEL) return;
      const event = decodeEvent(msg.payload);
      if (event) dispatch(event);
    });
    c.on("error", (err) => {
      log(`Verbindung gestört: ${err.message}`);
      scheduleReconnect();
    });
    c.on("end", () => scheduleReconnect());
    try {
      await c.connect();
      await c.query(`LISTEN ${EVENT_CHANNEL}`);
      // close() während des Verbindens: Verbindung ist schon beendet, nicht als bereit melden.
      if (closed || client !== c) return;
      if (retry > 0) opts.onReconnect?.();
      retry = 0;
      if (!isReady) markReady();
    } catch (err) {
      if (closed) return;
      log(`Verbinden fehlgeschlagen: ${String(err)}`);
      scheduleReconnect();
    }
  };

  const scheduleReconnect = () => {
    if (closed || timer) return;
    const old = client;
    client = null;
    old?.removeAllListeners();
    old?.end().catch(() => undefined);
    retry += 1;
    const delay = Math.min(30_000, 500 * 2 ** Math.min(retry, 6));
    timer = setTimeout(() => {
      timer = null;
      void connect();
    }, delay);
  };

  void connect();

  return {
    on(type, handler) {
      const set = handlers.get(type) ?? new Set<EventHandler>();
      set.add(handler as EventHandler);
      handlers.set(type, set);
      return () => set.delete(handler as EventHandler);
    },
    ready,
    async close() {
      closed = true;
      if (!isReady) failReady(new Error("Abo geschlossen, bevor LISTEN stand."));
      if (timer) clearTimeout(timer);
      const c = client;
      client = null;
      c?.removeAllListeners();
      await c?.end().catch(() => undefined);
    },
  };
}
