/**
 * Fertiges Transkript einer Datei-Version lesen — ohne Rechteprüfung, nur
 * für Indexierung und Kurzfassung (Worker). Eigene kleine Datei, damit die
 * Datei-Quelle (lib/content/sources.ts) nicht den ganzen Dienst importiert.
 */
import { prisma, type Db } from "@/lib/prisma";

import type { TranscriptSegment } from "./format";
import { segmentsFromJson } from "./parse";

export async function currentTranscriptSegments(fileId: string, version: number, db: Db = prisma): Promise<TranscriptSegment[] | null> {
  const t = await db.transcript.findFirst({ where: { fileId, version, state: "DONE" }, select: { segments: true } });
  return t ? segmentsFromJson(t.segments) : null;
}
