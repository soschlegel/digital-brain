/**
 * WebSocket-Server des Echtzeitkanals (`/api/ws`).
 *
 * - Upgrade nur mit passendem Origin (403) und vollwertiger Sitzung aus dem
 *   Cookie (401; halbe MFA-Sitzung, gesperrt, abgelaufen zählen nicht).
 * - Verbindungen je Nutzer, höchstens `maxConnectionsPerUser` (429).
 * - Heartbeat: Ping im Takt, wer bis zum nächsten nicht antwortet, fliegt.
 * - Sitzungsprüfung im Takt: Ist die Sitzung ungültig geworden (Abmelden,
 *   Sperren, MFA zurückgesetzt, Ablauf), wird geschlossen (4401). Rolle
 *   geändert → Akteur aktualisiert, Rechte-Cache geleert.
 * - Eingehend nur `{"type":"ping"}` (klein, gedrosselt), sonst 1008.
 * - Ereignisse: EIN Abonnement (Postgres LISTEN) je Prozess; Empfänger
 *   bestimmt audience.ts, Leserechte prüft lib/access (kurzer Cache je
 *   Nutzer, für alle seine Verbindungen gemeinsam). Bricht LISTEN ab,
 *   bekommen alle „resync“.
 */
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

import { WebSocketServer, type RawData, type WebSocket } from "ws";

import { requireContentRole, type Actor } from "@/lib/access";
import { actorFromSessionToken, sessionTokenFromCookieHeader } from "@/lib/auth/session-token";
import { isAllowedOrigin } from "@/lib/http/origin";

import { audienceOf, type ContentScope } from "./audience";
import { subscribeEvents, type EventSubscription, type RealtimeEnvelope } from "./events";
import {
  CLOSE_POLICY,
  CLOSE_SESSION_INVALID,
  CLOSE_SHUTDOWN,
  CLOSE_UNSUPPORTED,
  MAX_CLIENT_MESSAGE_BYTES,
  parseClientMessage,
  type ServerMessage,
} from "./protocol";

export type RealtimeServerOptions = {
  /** Ping-Takt; ohne Pong bis zum nächsten Ping wird getrennt. Standard 30 s. */
  heartbeatMs?: number;
  /** Takt der Sitzungsprüfung. Standard 30 s. */
  sessionCheckMs?: number;
  /** Standard 10. */
  maxConnectionsPerUser?: number;
  /** Gültigkeit einer Rechte-Antwort (je Nutzer, Rolle und Ort). Standard 30 s. */
  accessCacheMs?: number;
  /** Eingehende Nachrichten je 10 s, danach 1008. Standard 30. */
  maxMessagesPer10s?: number;
  /** Akteur aus dem Sitzungs-Token (Standard: lib/auth/session-token). */
  authenticate?: (token: string | null) => Promise<Actor | null>;
  /** Leserecht an einem Ort (Standard: lib/access, VIEWER). */
  canRead?: (actor: Actor, scope: ContentScope) => Promise<boolean>;
  /** Ereignisquelle (Standard: subscribeEvents über DATABASE_URL). */
  subscribe?: (onReconnect: () => void) => EventSubscription;
  /** Öffentliche Adresse für die Origin-Prüfung (Standard: AUTH_URL). */
  authUrl?: () => string | undefined;
  log?: (msg: string) => void;
};

type Connection = {
  ws: WebSocket;
  token: string;
  actor: Actor;
  alive: boolean;
  windowStart: number;
  windowCount: number;
};

/** Gemerkte (auch noch laufende) Rechteprüfung; gilt bis `until`. */
type AccessEntry = { result: Promise<boolean>; until: number };

export type RealtimeServer = {
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void>;
  close(): Promise<void>;
  /** Für Tests und Betrieb: offene Verbindungen je Nutzer. */
  stats(): { connections: number; users: number };
  /** Sitzungsprüfung sofort (Tests). */
  checkSessions(): Promise<void>;
};

async function defaultCanRead(actor: Actor, scope: ContentScope): Promise<boolean> {
  try {
    await requireContentRole(actor, scope, "VIEWER");
    return true;
  } catch {
    return false;
  }
}

const STATUS_TEXT: Record<number, string> = {
  401: "Unauthorized",
  403: "Forbidden",
  429: "Too Many Requests",
  503: "Service Unavailable",
};

/** Lehnt einen Upgrade mit einfacher HTTP-Antwort ab. */
function rejectUpgrade(socket: Duplex, status: number, message: string) {
  const body = Buffer.from(message, "utf8");
  socket.end(
    `HTTP/1.1 ${status} ${STATUS_TEXT[status] ?? "Error"}\r\n` +
      "Connection: close\r\n" +
      "Content-Type: text/plain; charset=utf-8\r\n" +
      `Content-Length: ${body.length}\r\n\r\n` +
      message,
  );
}

function sameActor(a: Actor, b: Actor): boolean {
  return a.userId === b.userId && a.userRole === b.userRole && a.kind === b.kind;
}

export function createRealtimeServer(opts: RealtimeServerOptions = {}): RealtimeServer {
  const heartbeatMs = opts.heartbeatMs ?? 30_000;
  const sessionCheckMs = opts.sessionCheckMs ?? 30_000;
  const maxPerUser = opts.maxConnectionsPerUser ?? 10;
  const accessCacheMs = opts.accessCacheMs ?? 30_000;
  const maxMessages = opts.maxMessagesPer10s ?? 30;
  const authenticate = opts.authenticate ?? actorFromSessionToken;
  const canRead = opts.canRead ?? defaultCanRead;
  const authUrl = opts.authUrl ?? (() => process.env.AUTH_URL);
  const log = opts.log ?? ((m: string) => console.warn(`[ws] ${m}`));

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_CLIENT_MESSAGE_BYTES, perMessageDeflate: false, clientTracking: false });
  const byUser = new Map<string, Set<Connection>>();
  let subscription: EventSubscription | null = null;
  let heartbeat: NodeJS.Timeout | null = null;
  let sessionTimer: NodeJS.Timeout | null = null;
  let closed = false;
  /** Upgrades zwischen Prüfung und Registrierung zählen schon mit (Limit ohne Wettlauf). */
  const pending = new Map<string, number>();
  /** Rechte-Antworten je Nutzer (siehe mayRead). */
  const accessByUser = new Map<string, Map<string, AccessEntry>>();

  const all = function* () {
    for (const set of byUser.values()) yield* set;
  };

  const send = (conn: Connection, msg: ServerMessage) => {
    if (conn.ws.readyState === conn.ws.OPEN) conn.ws.send(JSON.stringify(msg));
  };

  const remove = (conn: Connection) => {
    const set = byUser.get(conn.actor.userId);
    if (!set) return;
    set.delete(conn);
    if (set.size === 0) {
      byUser.delete(conn.actor.userId);
      accessByUser.delete(conn.actor.userId);
    }
  };

  /**
   * Rechte-Antwort für alle Verbindungen eines Nutzers gemeinsam: Hat ein
   * Nutzer mehrere Tabs offen, prüft ein Ereignis sein Leserecht nur einmal
   * — auch gleichzeitig laufende Prüfungen teilen sich ein Promise. Der
   * Schlüssel enthält Art und Rolle des Akteurs (bewertet wird genau dieser
   * Akteur). Gültig wie bisher höchstens `accessCacheMs` ab Beginn der
   * Prüfung; Rollenwechsel (`checkSessions`) und das Ende der letzten
   * Verbindung leeren den Eintrag des Nutzers. Fehlschläge werden nicht
   * gemerkt.
   */
  const mayRead = (conn: Connection, scope: ContentScope): Promise<boolean> => {
    const actor = conn.actor;
    const key = `${actor.kind}|${actor.userRole}|${scope.projectId}:${scope.topicId ?? ""}`;
    let byKey = accessByUser.get(actor.userId);
    if (!byKey) accessByUser.set(actor.userId, (byKey = new Map()));
    const now = Date.now();
    const hit = byKey.get(key);
    if (hit && hit.until > now) return hit.result;
    if (byKey.size >= 500) byKey.clear(); // Obergrenze, kein Wachstum ohne Ende
    const entry: AccessEntry = { result: canRead(actor, scope), until: now + accessCacheMs };
    const own = byKey;
    own.set(key, entry);
    entry.result.catch(() => {
      if (own.get(key) === entry) own.delete(key);
    });
    return entry.result;
  };

  /** Empfänger eines Ereignisses bestimmen (Ort auflösen, Leserechte prüfen). */
  const prepare = async (event: RealtimeEnvelope): Promise<{ targets: Connection[]; message: ServerMessage } | null> => {
    if (byUser.size === 0) return null;
    const audience = await audienceOf(event);
    if (!audience) return null;
    const candidates = audience.userId ? [...(byUser.get(audience.userId) ?? [])] : [...all()];
    // Bei zwei Orten müssen beide lesbar sein (audience.ts).
    const scopes = [audience.scope, audience.alsoScope].filter((s) => s !== undefined);
    const allowed = await Promise.all(candidates.map(async (conn) => (await Promise.all(scopes.map((s) => mayRead(conn, s)))).every(Boolean)));
    const message: ServerMessage = { type: "event", event: { type: event.type, data: event.data, at: event.at, ...(event.changeId ? { changeId: event.changeId } : {}) } };
    return { targets: candidates.filter((_, i) => allowed[i]), message };
  };

  // Zustellung in der Reihenfolge, in der Postgres die Ereignisse meldet.
  // Empfänger und Rechte werden je Ereignis sofort (parallel) bestimmt, die
  // Prüfungen dauern aber unterschiedlich lange (Ort über die RAG-Registry,
  // Cache-Treffer oder Datenbank). Ohne diese Kette überholte ein schnell
  // geprüftes Ereignis ein langsames — z. B. „gelöscht“ vor „geändert“.
  // Sichtbar wurde das mit dem pg-Pool von Prisma 7 (Issue #55), möglich war
  // es schon vorher (tests/db/realtime-order.db.test.ts).
  let delivery: Promise<void> = Promise.resolve();
  const dispatch = (event: RealtimeEnvelope) => {
    const prepared = prepare(event).catch((err: unknown) => {
      log(`Empfänger für ${event.type} nicht bestimmbar: ${String(err)}`);
      return null;
    });
    delivery = delivery
      .then(async () => {
        const ready = await prepared;
        if (!ready) return;
        for (const conn of ready.targets) send(conn, ready.message);
      })
      // Ein Fehler darf die Kette nicht für alle späteren Ereignisse anhalten.
      .catch((err: unknown) => log(`Zustellung von ${event.type} fehlgeschlagen: ${String(err)}`));
  };

  const checkSessions = async () => {
    const byToken = new Map<string, Connection[]>();
    for (const conn of all()) byToken.set(conn.token, [...(byToken.get(conn.token) ?? []), conn]);
    for (const [token, conns] of byToken) {
      let actor: Actor | null;
      try {
        actor = await authenticate(token);
      } catch (err) {
        // Datenbank kurz weg: nicht alle rauswerfen, beim nächsten Takt wieder.
        log(`Sitzungsprüfung fehlgeschlagen: ${String(err)}`);
        continue;
      }
      for (const conn of conns) {
        if (!actor || actor.userId !== conn.actor.userId) {
          conn.ws.close(CLOSE_SESSION_INVALID, "Sitzung ungültig");
          remove(conn);
        } else if (!sameActor(actor, conn.actor)) {
          conn.actor = actor;
          accessByUser.delete(actor.userId);
        }
      }
    }
  };

  const start = () => {
    if (!subscription) {
      const onReconnect = () => {
        for (const conn of all()) send(conn, { type: "resync" });
      };
      subscription = opts.subscribe ? opts.subscribe(onReconnect) : subscribeEvents({ onReconnect, log });
      subscription.on("*", (event) => {
        dispatch(event as RealtimeEnvelope);
      });
    }
    if (!heartbeat) {
      heartbeat = setInterval(() => {
        for (const conn of all()) {
          if (!conn.alive) {
            conn.ws.terminate();
            remove(conn);
            continue;
          }
          conn.alive = false;
          try {
            conn.ws.ping();
          } catch {
            // Verbindung schon weg — close-Handler räumt auf
          }
        }
      }, heartbeatMs);
      heartbeat.unref();
    }
    if (!sessionTimer) {
      sessionTimer = setInterval(() => void checkSessions(), sessionCheckMs);
      sessionTimer.unref();
    }
  };

  const onMessage = (conn: Connection, data: RawData, isBinary: boolean) => {
    const now = Date.now();
    if (now - conn.windowStart > 10_000) {
      conn.windowStart = now;
      conn.windowCount = 0;
    }
    conn.windowCount += 1;
    if (conn.windowCount > maxMessages) {
      conn.ws.close(CLOSE_POLICY, "Zu viele Nachrichten");
      return;
    }
    if (isBinary) {
      conn.ws.close(CLOSE_UNSUPPORTED, "Nur Text");
      return;
    }
    const text = Array.isArray(data) ? Buffer.concat(data).toString("utf8") : Buffer.from(data as ArrayBuffer).toString("utf8");
    const msg = parseClientMessage(text);
    if (!msg) {
      conn.ws.close(CLOSE_POLICY, "Unbekannte Nachricht");
      return;
    }
    conn.alive = true;
    send(conn, { type: "pong" });
  };

  return {
    async handleUpgrade(req, socket, head) {
      socket.on("error", () => undefined);
      if (closed) return rejectUpgrade(socket, 503, "Server wird beendet.");
      const ok = isAllowedOrigin(req.headers.origin, {
        host: req.headers.host,
        forwardedHost: typeof req.headers["x-forwarded-host"] === "string" ? req.headers["x-forwarded-host"] : null,
        authUrl: authUrl(),
      });
      if (!ok) return rejectUpgrade(socket, 403, "Fremde Herkunft.");
      const token = sessionTokenFromCookieHeader(req.headers.cookie);
      const actor = token ? await authenticate(token).catch(() => null) : null;
      if (!actor || !token) return rejectUpgrade(socket, 401, "Nicht angemeldet.");
      const userId = actor.userId;
      const open = (byUser.get(userId)?.size ?? 0) + (pending.get(userId) ?? 0);
      if (open >= maxPerUser) return rejectUpgrade(socket, 429, "Zu viele Verbindungen.");
      if (closed || socket.destroyed) return rejectUpgrade(socket, 503, "Server wird beendet.");

      start();
      pending.set(userId, (pending.get(userId) ?? 0) + 1);
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        const n = (pending.get(userId) ?? 1) - 1;
        if (n <= 0) pending.delete(userId);
        else pending.set(userId, n);
      };
      // Scheitert der Handshake (ws ruft den Callback dann nie), zählt er nicht weiter mit.
      socket.once("close", settle);
      wss.handleUpgrade(req, socket, head, (ws) => {
        settle();
        if (closed) {
          ws.close(CLOSE_SHUTDOWN, "Server wird beendet");
          return;
        }
        const conn: Connection = { ws, token, actor, alive: true, windowStart: Date.now(), windowCount: 0 };
        const set = byUser.get(userId) ?? new Set<Connection>();
        set.add(conn);
        byUser.set(userId, set);
        ws.on("pong", () => {
          conn.alive = true;
        });
        ws.on("message", (data, isBinary) => onMessage(conn, data, isBinary));
        ws.on("close", () => remove(conn));
        ws.on("error", () => {
          ws.terminate();
          remove(conn);
        });
        send(conn, { type: "hello", userId, heartbeatMs });
      });
    },

    async close() {
      closed = true;
      if (heartbeat) clearInterval(heartbeat);
      if (sessionTimer) clearInterval(sessionTimer);
      heartbeat = sessionTimer = null;
      const conns = [...all()];
      for (const conn of conns) conn.ws.close(CLOSE_SHUTDOWN, "Server wird beendet");
      // Höflich schließen, aber nicht ewig warten.
      await new Promise((r) => setTimeout(r, conns.length > 0 ? 300 : 0));
      for (const conn of conns) conn.ws.terminate();
      byUser.clear();
      accessByUser.clear();
      wss.close();
      await subscription?.close();
      subscription = null;
    },

    stats() {
      let connections = 0;
      for (const set of byUser.values()) connections += set.size;
      return { connections, users: byUser.size };
    },

    checkSessions,
  };
}
