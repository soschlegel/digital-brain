/**
 * Hilfen für die Route-Handler der Inhalte und der Suche (JSON-Fehler,
 * Herkunftsprüfung bei ändernden Anfragen mit Sitzungs-Cookie).
 */
import { ZodError } from "zod";

import { AccessDeniedError, isAppError } from "@/lib/errors";

/** Fachliche Fehler → JSON mit passendem Status; alles andere → 500 (protokolliert). */
export function apiError(err: unknown): Response {
  if (isAppError(err)) return Response.json({ error: err.message }, { status: err.status });
  if (err instanceof ZodError) return Response.json({ error: err.issues.map((i) => i.message).join(" ") }, { status: 400 });
  console.error("[api]", err);
  return Response.json({ error: "Interner Fehler." }, { status: 500 });
}

/**
 * Schutz vor Cross-Site-Anfragen auf ändernde Endpunkte: Kommt ein
 * Origin-Header mit, muss er zum Host der Anfrage passen. (Browser senden
 * ihn bei fetch/XHR mit PUT/DELETE immer.)
 */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new AccessDeniedError("Ungültige Herkunft.");
  }
  if (!host || originHost !== host) throw new AccessDeniedError("Anfrage von fremder Herkunft abgelehnt.");
}

/** Ganzzahliger, positiver Query-Parameter oder undefined. */
export function intParam(v: string | null): number | undefined {
  if (v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}
