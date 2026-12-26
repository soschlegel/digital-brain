/** Form der Transfer-Einträge für Browser und JSON-Antworten. */
import type { DropSummary } from "./service";

/** Form für Browser und JSON-Antworten (Zeitpunkte als ISO-Text). */
export type DropDto = Omit<DropSummary, "createdAt" | "expiresAt"> & { createdAt: string; expiresAt: string };

export function toDropDto(d: DropSummary): DropDto {
  return { ...d, createdAt: d.createdAt.toISOString(), expiresAt: d.expiresAt.toISOString() };
}
