/**
 * Arten öffentlicher Links — Adress-Segment und Bezeichnung für Seiten,
 * Listen und Rückfragen. Ohne Datenbank, im Browser nutzbar.
 */
import type { PublicShareKind } from "@/lib/generated/prisma/enums";
import { REFERENCE_LABEL, REFERENCE_SEGMENT, REFERENCE_TYPES, type ReferenceType } from "@/lib/content/reference-parse";

/** Einzelne Inhalte, die öffentlich sein können (Repos bewusst nicht). */
export const PUBLIC_ENTRY_TYPES = REFERENCE_TYPES;
export type PublicEntryType = ReferenceType;

export const SHARE_KINDS = [...PUBLIC_ENTRY_TYPES, "TOPIC"] as const satisfies readonly PublicShareKind[];

export const SHARE_SEGMENT: Record<PublicShareKind, string> = { ...REFERENCE_SEGMENT, TOPIC: "topic" };
export const SHARE_LABEL: Record<PublicShareKind, string> = { ...REFERENCE_LABEL, TOPIC: "Topic" };

/** Spalte mit der Ziel-Id je Art; ein Topic hat keine eigene, sein Ziel ist der Ort. */
export const SHARE_TARGET_COLUMN = { NOTE: "noteId", BOOKMARK: "bookmarkId", FILE: "fileId", DIAGRAM: "diagramId", TOPIC: "topicId" } as const satisfies Record<PublicShareKind, string>;

/** Art aus dem Adress-Segment (`/oeffentlich-teilen/<art>/<id>`) oder null. */
export function shareKindOfSegment(segment: string): PublicShareKind | null {
  return SHARE_KINDS.find((k) => SHARE_SEGMENT[k] === segment) ?? null;
}

/** Teilen-Seite eines Inhalts bzw. Topics in der App. */
export function sharePageHref(kind: PublicShareKind, id: string): string {
  return `/oeffentlich-teilen/${SHARE_SEGMENT[kind]}/${encodeURIComponent(id)}`;
}
