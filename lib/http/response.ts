/** Fehlerantworten der Route-Handler: immer `{ error: "<Meldung>" }`, nie zwischengespeichert. */
import { ZodError } from "zod";

import { isAppError } from "@/lib/errors";

export function jsonError(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Fachliche Fehler (lib/errors) → ihr Status, zod → 400, alles andere → 500 (protokolliert, ohne Einzelheiten). */
export function apiError(err: unknown): Response {
  if (isAppError(err)) return jsonError(err.status, err.message);
  if (err instanceof ZodError) return jsonError(400, err.issues.map((i) => i.message).join(" "));
  console.error("[api]", err);
  return jsonError(500, "Interner Fehler.");
}
