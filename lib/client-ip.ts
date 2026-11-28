/**
 * Client-Adresse einer Anfrage — eine Regel für alle Begrenzungen (Git-HTTP,
 * Anmeldung, API).
 *
 * Ohne Reverse-Proxy ist es die Adresse der TCP-Verbindung. Der eigene
 * Server (server.ts) schreibt sie in die interne Kopfzeile REMOTE_ADDR_HEADER
 * (eine vom Client mitgeschickte wird dabei überschrieben), damit Route-
 * Handler sie kennen — Next.js gibt die Verbindung dort nicht heraus.
 *
 * Hinter einem Reverse-Proxy ist das die Adresse des Proxys; alle Clients
 * teilten sich dann einen Zähler. `TRUST_PROXY` sagt, wie vielen Proxys
 * vertraut wird:
 *   - leer/0: X-Forwarded-For wird ignoriert (Standard; sonst könnte jeder
 *     Client seine Adresse frei wählen),
 *   - 1 bzw. true: ein Proxy — es zählt der LETZTE Eintrag von
 *     X-Forwarded-For (den hängt der Proxy selbst an; weiter links steht,
 *     was der Client mitgeschickt hat),
 *   - N: N hintereinander geschaltete Proxys (N-ter Eintrag von rechts).
 * Das frühere `GIT_TRUST_PROXY=1` gilt weiter als `TRUST_PROXY=1`.
 */
import type { IncomingMessage } from "node:http";

export const REMOTE_ADDR_HEADER = "x-digitalbrain-remote-addr";

type Env = Record<string, string | undefined>;

/** Anzahl vertrauenswürdiger Proxys aus TRUST_PROXY (bzw. GIT_TRUST_PROXY). */
export function trustedProxyHops(env: Env = process.env): number {
  const v = (env.TRUST_PROXY ?? "").trim().toLowerCase();
  if (v === "true" || v === "yes") return 1;
  if (/^\d{1,2}$/.test(v)) return Number(v);
  if (v === "" && (env.GIT_TRUST_PROXY ?? "").trim() === "1") return 1;
  return 0;
}

export function pickClientIp(remote: string | null | undefined, forwardedFor: string | null | undefined, hops: number): string {
  if (hops > 0 && forwardedFor) {
    const list = forwardedFor
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.length > 0) return list[Math.max(0, list.length - hops)];
  }
  return remote?.trim() || "unbekannt";
}

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v.join(",") : v;
}

/** Für Node-Anfragen (Git-HTTP, WebSocket). */
export function clientIpFromIncoming(req: IncomingMessage, env: Env = process.env): string {
  return pickClientIp(req.socket?.remoteAddress, first(req.headers["x-forwarded-for"]), trustedProxyHops(env));
}

/** Für Route-Handler (Web-`Request`). */
export function clientIpFromRequest(req: { headers: Headers }, env: Env = process.env): string {
  return pickClientIp(req.headers.get(REMOTE_ADDR_HEADER), req.headers.get("x-forwarded-for"), trustedProxyHops(env));
}

/** Im eigenen Server vor Next aufrufen: Verbindungsadresse fest eintragen. */
export function stampRemoteAddress(req: IncomingMessage): void {
  req.headers[REMOTE_ADDR_HEADER] = req.socket?.remoteAddress ?? "";
}
