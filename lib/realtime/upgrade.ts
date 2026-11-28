/**
 * ANDOCKSTELLE WebSocket: server.ts ruft `handleRealtimeUpgrade` für jeden
 * HTTP-Upgrade auf `/api/ws` auf und beim Beenden `closeRealtime()`.
 * Die Umsetzung steckt in ./hub.ts (eine Instanz je Prozess, erst beim
 * ersten Upgrade angelegt — erst dann entsteht auch die LISTEN-Verbindung).
 */
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

import { createRealtimeServer, type RealtimeServer } from "./hub";

export type UpgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => void | Promise<void>;

/** Pfad, unter dem server.ts Upgrades hierher leitet. */
export const REALTIME_PATH = "/api/ws";

let instance: RealtimeServer | null = null;

export const handleRealtimeUpgrade: UpgradeHandler = (req, socket, head) => {
  instance ??= createRealtimeServer();
  return instance.handleUpgrade(req, socket, head);
};

/** Wird beim Beenden des Servers aufgerufen (offene Verbindungen schließen). */
export async function closeRealtime(): Promise<void> {
  const s = instance;
  instance = null;
  await s?.close();
}
