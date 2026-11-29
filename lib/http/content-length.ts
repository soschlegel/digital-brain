/**
 * Content-Length für Downloads aus Route-Handlern wiederherstellen.
 *
 * Next.js 16 übernimmt `Content-Length` aus der Response eines
 * Route-Handlers nicht (next/dist/server/send-response.js verwirft
 * content-length, content-encoding und transfer-encoding) und schickt
 * gestreamte Antworten „chunked“. Folge: Browser kennen beim Herunterladen
 * die Größe nicht (kein Fortschritt, „unbekannte Größe“ am Handy), und
 * pdf.js erkennt Range-Unterstützung nicht.
 *
 * Ausweg: Auslieferungsrouten setzen zusätzlich die interne Kopfzeile
 * `X-Db-Content-Length` (contentLengthHeaders). Der eigene Server
 * (server.ts) macht daraus kurz vor dem Senden der Kopfzeilen wieder
 * `Content-Length` — nur, wenn die Antwort nicht komprimiert wird und einen
 * Rumpf hat. Die interne Kopfzeile verlässt den Server nie.
 */
import type { ServerResponse } from "node:http";

export const INTERNAL_LENGTH_HEADER = "x-db-content-length";

/** Für Route-Handler: Länge in beiden Kopfzeilen (Content-Length allein verwirft Next). */
export function setContentLength(headers: Headers, length: number): void {
  headers.set("Content-Length", String(length));
  headers.set(INTERNAL_LENGTH_HEADER, String(length));
}

/** Für server.ts: vor jedem Senden der Kopfzeilen die interne Länge übernehmen. */
export function restoreContentLength(res: ServerResponse): void {
  const original = res.writeHead;
  res.writeHead = function (this: ServerResponse, ...args: unknown[]) {
    const value = this.getHeader(INTERNAL_LENGTH_HEADER);
    if (value !== undefined) {
      this.removeHeader(INTERNAL_LENGTH_HEADER);
      const status = typeof args[0] === "number" ? args[0] : this.statusCode;
      const length = Number(value);
      const bodyless = status === 204 || status === 304 || (status >= 100 && status < 200);
      if (!bodyless && Number.isSafeInteger(length) && length >= 0 && !this.getHeader("content-encoding") && !this.headersSent) {
        this.removeHeader("transfer-encoding");
        this.setHeader("Content-Length", String(length));
      }
    }
    return (original as (...a: unknown[]) => ServerResponse).apply(this, args);
  } as ServerResponse["writeHead"];
}
