/**
 * Protokoll des Echtzeitkanals (`/api/ws`) — von Server und Browser
 * gemeinsam genutzt, daher ohne Server-Abhängigkeiten.
 *
 * Server → Browser (JSON, eine Nachricht je Frame):
 *   { type: "hello", userId, heartbeatMs }   nach dem Verbinden
 *   { type: "event", event: { type, data, at, changeId? } }  ein Ereignis (nur Kennungen)
 *   { type: "pong" }                         Antwort auf "ping"
 *   { type: "resync" }                       Ereignisse könnten verloren sein → neu laden
 *
 * Browser → Server: ausschließlich { type: "ping" } (Lebenszeichen, das
 * der Browser selbst prüfen kann). Alles andere schließt die Verbindung
 * (1008). Der Kanal ist bewusst einseitig: Änderungen laufen über die
 * normalen Route-Handler mit Rechteprüfung.
 */
import type { RealtimeEvents, RealtimeEventType } from "./events";

export type RealtimeEventMessage<T extends RealtimeEventType = RealtimeEventType> = {
  type: T;
  data: RealtimeEvents[T];
  at: string;
  /** Kennung der auslösenden Änderung (change-id.ts): Der Tab, von dem sie stammt, lädt nicht noch einmal. */
  changeId?: string;
};

export type ServerMessage =
  | { type: "hello"; userId: string; heartbeatMs: number }
  | { type: "event"; event: RealtimeEventMessage }
  | { type: "pong" }
  | { type: "resync" };

export type ClientMessage = { type: "ping" };

/** Größte eingehende Nachricht (Bytes) — "ping" braucht 15. */
export const MAX_CLIENT_MESSAGE_BYTES = 1024;

/** Schließcodes (4xxx = anwendungseigen). */
export const CLOSE_SHUTDOWN = 1001;
export const CLOSE_UNSUPPORTED = 1003;
export const CLOSE_POLICY = 1008;
/** Sitzung abgelaufen, abgemeldet, gesperrt oder MFA zurückgesetzt. */
export const CLOSE_SESSION_INVALID = 4401;

export function parseClientMessage(text: string): ClientMessage | null {
  if (text.length > MAX_CLIENT_MESSAGE_BYTES) return null;
  try {
    const v = JSON.parse(text) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v) && (v as { type?: unknown }).type === "ping" && Object.keys(v).length === 1) {
      return { type: "ping" };
    }
  } catch {
    // kein JSON
  }
  return null;
}
