/** Rumpf einer Anfrage mit harter Größengrenze lesen. */
import { PayloadTooLargeError, ValidationError } from "@/lib/errors";

/**
 * Kündigt die Anfrage mehr als `max` Bytes an? Nur eine frühe Absage — die
 * Angabe kann fehlen oder falsch sein, die Grenze gilt beim Lesen.
 */
export function declaresMoreThan(req: Request, max: number): boolean {
  const declared = Number(req.headers.get("content-length"));
  return Number.isFinite(declared) && declared > max;
}

/** Ganzer Rumpf, höchstens `max` Bytes (auch ohne Content-Length), sonst 413 mit `tooLarge`. */
export async function readBodyLimited(req: Request, max: number, tooLarge?: string): Promise<Buffer> {
  if (declaresMoreThan(req, max)) throw new PayloadTooLargeError(tooLarge);
  if (!req.body) throw new ValidationError("Kein Inhalt.");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw new PayloadTooLargeError(tooLarge);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** JSON-Rumpf, höchstens `max` Bytes. Die Form prüft der Aufrufer mit zod. */
export async function readJsonLimited(req: Request, max: number, tooLarge?: string): Promise<unknown> {
  const body = await readBodyLimited(req, max, tooLarge);
  try {
    // TextDecoder statt toString: verwirft eine führende BOM, an der JSON.parse scheitert.
    return JSON.parse(new TextDecoder().decode(body)) as unknown;
  } catch {
    throw new ValidationError("Ungültiges JSON.");
  }
}
