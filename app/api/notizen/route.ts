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
import { createNote, NOTE_SAVE_REQUEST_MAX_BYTES } from "@/lib/content/notes";
import { readJsonLimited } from "@/lib/http/body";
import { assertSameOriginJson } from "@/lib/http/origin";
import { apiError } from "@/lib/http/response";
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
  try {
    assertSameOriginJson(req);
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
