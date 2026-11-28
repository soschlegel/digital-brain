/**
 * Hilfen für die Route-Handler der Transfer-Ablage.
 */
import { AppError, ValidationError } from "@/lib/errors";

import type { DropSummary } from "./service";

export class PayloadTooLargeError extends AppError {
  constructor(message = "Anfrage ist zu groß.") {
    super(message, 413);
  }
}

/** JSON-Rumpf mit hartem Größenlimit lesen (auch ohne Content-Length). */
export async function readJsonLimited(req: Request, maxBytes: number): Promise<unknown> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new PayloadTooLargeError();
  if (!req.body) throw new ValidationError("Kein Inhalt.");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new PayloadTooLargeError();
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new ValidationError("Ungültiges JSON.");
  }
}

/** Form für Browser und JSON-Antworten (Zeitpunkte als ISO-Text). */
export type DropDto = Omit<DropSummary, "createdAt" | "expiresAt"> & { createdAt: string; expiresAt: string };

export function toDropDto(d: DropSummary): DropDto {
  return { ...d, createdAt: d.createdAt.toISOString(), expiresAt: d.expiresAt.toISOString() };
}
