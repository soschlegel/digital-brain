/**
 * Notiz anlegen aus dem Editor — genutzt für „Meinen Stand als Kopie
 * sichern“ im Konfliktfall (Inhalt kann größer sein als das Rumpf-Limit von
 * Server Actions). Das normale Anlegen läuft über die Server Action.
 *
 * POST { projectId, topicId?, title, content } → 201 { id, version }
 * Rechte und Prüfung: lib/content/notes.ts (createNote, EDITOR am Ort).
 */
import { z } from "zod";

import { requireActor } from "@/lib/auth/session";
import { apiError } from "@/lib/content/http";
import { createNote, NOTE_SAVE_REQUEST_MAX_BYTES } from "@/lib/content/notes";
import { checkWriteRequest, readJsonLimited } from "@/lib/diagrams/http";
import { rateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  projectId: z.string(),
  topicId: z.string().nullish(),
  title: z.string(),
  content: z.string(),
});

export async function POST(req: Request) {
  const bad = checkWriteRequest(req);
  if (bad) return bad;
  try {
    const actor = await requireActor();
    const limited = rateLimitResponse("save", actor.userId);
    if (limited) return limited;
    const body = bodySchema.parse(await readJsonLimited(req, NOTE_SAVE_REQUEST_MAX_BYTES, "Die Notiz ist zu groß."));
    const note = await createNote(actor, body);
    return Response.json({ id: note.id, version: note.version }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiError(err);
  }
}
