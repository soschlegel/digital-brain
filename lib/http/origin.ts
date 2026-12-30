/**
 * Herkunftsregeln der HTTP-Eingänge (docs/komponenten/http.md).
 *
 * Grundregel: Eine Anfrage, die mit dem Sitzungs-Cookie etwas ändert,
 * braucht einen `Origin` der eigenen Adresse — fremd, `null` oder fehlend
 * wird abgelehnt. Browser schicken ihn bei fetch/XHR mit POST, PUT, PATCH
 * und DELETE immer mit. Das ergänzt SameSite=Lax (das Subdomains derselben
 * Site nicht abhält). Wege ohne Sitzungs-Cookie haben eigene, hier benannte
 * Regeln; jede Ausnahme steht mit Grund in tests/misc/route-guards.test.ts.
 *
 * Ohne next/*, damit auch der Server-Teil (lib/realtime/hub.ts) sie nutzt.
 */
import type { IncomingHttpHeaders } from "node:http";

import { AccessDeniedError, UnsupportedMediaTypeError } from "@/lib/errors";

export type OriginContext = {
  host?: string | null;
  forwardedHost?: string | null;
  /** Öffentliche Adresse der App (AUTH_URL). */
  authUrl?: string | null;
};

function hostOf(protocol: string, host: string): string | null {
  try {
    // Über URL normalisieren: Kleinschreibung, Standardport entfällt.
    return new URL(`${protocol}//${host}`).host;
  } catch {
    return null;
  }
}

/**
 * Gehört `origin` zur eigenen Adresse? Maßgeblich ist der angefragte Host
 * (erster Eintrag von X-Forwarded-Host vor Host, wie bei den Server Actions
 * von Next.js), dazu `authUrl`, wenn angegeben (WebSocket). Das Protokoll
 * zählt beim Host nicht: Hinter dem Reverse-Proxy kommt die Anfrage als http an.
 */
export function isAllowedOrigin(origin: string | null | undefined, ctx: OriginContext): boolean {
  if (!origin) return false;
  let o: URL;
  try {
    o = new URL(origin);
  } catch {
    return false; // auch "null" (Sandbox, file://)
  }
  if (o.protocol !== "http:" && o.protocol !== "https:") return false;
  if (ctx.authUrl) {
    try {
      if (new URL(ctx.authUrl).origin === o.origin) return true;
    } catch {
      // ungültige AUTH_URL: nur der Host zählt
    }
  }
  const raw = ctx.forwardedHost?.split(",")[0]?.trim() || ctx.host?.trim();
  if (!raw) return false;
  return hostOf(o.protocol, raw) === o.host;
}

function hasOwnOrigin(req: Request): boolean {
  return isAllowedOrigin(req.headers.get("origin"), { host: req.headers.get("host"), forwardedHost: req.headers.get("x-forwarded-host") });
}

function foreignOrigin(): AccessDeniedError {
  return new AccessDeniedError("Anfrage von fremder Herkunft abgelehnt.");
}

/** Grundregel für ändernde Anfragen mit Sitzungs-Cookie: eigener `Origin` ist Pflicht (sonst 403). */
export function assertSameOrigin(req: Request): void {
  if (!hasOwnOrigin(req)) throw foreignOrigin();
}

/**
 * Grundregel plus JSON-Rumpf (sonst 415). Der Inhaltstyp ist eine zweite
 * Schicht: Fremde Seiten bräuchten dafür einen CORS-Preflight, den die App
 * nicht beantwortet.
 */
export function assertSameOriginJson(req: Request): void {
  assertSameOrigin(req);
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    throw new UnsupportedMediaTypeError("Erwartet application/json.");
  }
}

/**
 * Ausnahme für Wege, die KEIN Sitzungs-Cookie lesen und deren Client kein
 * Browser ist (Upload-Ticket per curl): Fehlender `Origin` ist normal, ein
 * mitgeschickter fremder wird trotzdem abgelehnt.
 */
export function assertNoForeignOrigin(req: Request): void {
  if (req.headers.get("origin") !== null && !hasOwnOrigin(req)) throw foreignOrigin();
}

/**
 * Ausnahme für das Passwortformular öffentlicher Links (kein
 * Sitzungs-Cookie, `Referrer-Policy: no-referrer`): Der Browser schickt dort
 * auch von der eigenen Seite `Origin: null` — dann entscheidet
 * `Sec-Fetch-Site`, das eine Seite nicht fälschen kann.
 */
export function assertPublicFormOrigin(req: Request): void {
  if (req.headers.get("origin") === "null") {
    if (req.headers.get("sec-fetch-site") !== "same-origin") throw foreignOrigin();
    return;
  }
  assertNoForeignOrigin(req);
}

/**
 * Für teure GET-Anfragen (ZIP-Export, steht im AuditLog): Fremde Seiten
 * sollen sie nicht per Link oder eingebettetem Aufruf auslösen. GET trägt
 * keinen `Origin`; Browser senden `Sec-Fetch-Site`. Fehlt es (ältere
 * Clients), gilt die Anfrage als gleiche Herkunft.
 */
export function rejectCrossSite(req: Request): void {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw new AccessDeniedError("Export nur aus der App heraus.");
}

const FRAME_DESTS = new Set(["iframe", "frame", "embed", "object"]);

/**
 * Zieht `SameSite=Lax` für Rahmen nach (server.ts, vor allen Wegen): WebKit
 * schickt die Cookies auch dann mit, wenn abgeschottetes HTML (Herkunft `null`,
 * HTML-Vorschau) seinen Rahmen auf eine App-Adresse lenkt. Ohne sie antwortet
 * die App dort wie in Chromium und Firefox: nicht angemeldet. Die App selbst
 * bettet nur Eigenes ein (`same-origin`), ihr geht nichts verloren.
 */
export function dropCookiesInForeignFrame(headers: IncomingHttpHeaders): void {
  if (headers["sec-fetch-site"] === "cross-site" && FRAME_DESTS.has(String(headers["sec-fetch-dest"]))) delete headers.cookie;
}
