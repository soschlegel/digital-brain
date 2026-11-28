/**
 * ANDOCKSTELLE WebSocket (Bereich Transfer/Echtzeit).
 *
 * server.ts ruft `handleRealtimeUpgrade` für jeden HTTP-Upgrade auf
 * `/api/ws` auf. Die Standardimplementierung lehnt ab (503). Der
 * Echtzeit-Bereich ersetzt NUR diese Datei (bzw. die Implementierung hinter
 * `handleRealtimeUpgrade`), server.ts bleibt unverändert.
 *
 * Erwartung an die echte Implementierung:
 *  - Anmeldung über das Sitzungs-Cookie: `sessionTokenFromCookieHeader` +
 *    `actorFromSessionToken` (lib/auth/session-token.ts); Origin prüfen.
 *  - `ws` (WebSocketServer mit `noServer: true`) übernimmt den Socket.
 *  - Ereignisse aus `subscribeEvents` (lib/realtime/events.ts), jeder Kanal
 *    gegen lib/access geprüft.
 */
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

export type UpgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => void | Promise<void>;

/** Pfad, unter dem server.ts Upgrades hierher leitet. */
export const REALTIME_PATH = "/api/ws";

export const handleRealtimeUpgrade: UpgradeHandler = (_req, socket) => {
  socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
  socket.destroy();
};

/** Wird beim Beenden des Servers aufgerufen (offene Verbindungen schließen). */
export async function closeRealtime(): Promise<void> {}
