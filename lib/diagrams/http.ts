/**
 * Hilfen für die Route-Handler der Grafiken (app/api/grafiken/…): Fehler in
 * HTTP-Antworten übersetzen, Herkunft prüfen, Rumpf begrenzt lesen.
 */
import { ZodError } from "zod";

import { AppError, isAppError, ValidationError } from "@/lib/errors";

export function jsonError(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Fachliche Fehler → Status mit Meldung; alles andere → 500 (protokolliert). */
export function errorResponse(err: unknown): Response {
  if (isAppError(err)) return jsonError(err.status, err.message);
  if (err instanceof ZodError) return jsonError(400, err.issues.map((i) => i.message).join(" "));
  console.error("[grafiken] Unerwarteter Fehler:", err);
  return jsonError(500, "Interner Fehler.");
}

/**
 * Schutz vor Cross-Site-Anfragen mit dem Sitzungs-Cookie (zusätzlich zu
 * SameSite=Lax): schreibende Anfragen müssen ein Origin haben, das zum Host
 * passt (wie bei Server Actions), und JSON schicken (erzwingt bei fremden
 * Seiten einen CORS-Preflight, den wir nicht beantworten).
 */
export function checkWriteRequest(req: Request): Response | null {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost: string | null = null;
  try {
    originHost = origin ? new URL(origin).host : null;
  } catch {
    originHost = null;
  }
  if (!originHost || !host || originHost !== host) return jsonError(403, "Ungültige Herkunft der Anfrage.");
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return jsonError(415, "Erwartet application/json.");
  }
  return null;
}

/** JSON-Rumpf lesen, höchstens `max` Bytes (auch ohne Content-Length). */
export async function readJsonLimited(req: Request, max: number, tooLarge = "Die Grafik ist zu groß."): Promise<unknown> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > max) throw new PayloadTooLargeError(tooLarge);
  if (!req.body) throw new ValidationError("Leere Anfrage.");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new PayloadTooLargeError(tooLarge);
    }
    chunks.push(value);
  }
  const text = new TextDecoder().decode(Buffer.concat(chunks));
  try {
    return JSON.parse(text);
  } catch {
    throw new ValidationError("Ungültiges JSON.");
  }
}

class PayloadTooLargeError extends AppError {
  constructor(message: string) {
    super(message, 413);
  }
}
