/**
 * Speichern einer Notiz aus dem Editor (explizit und automatisch).
 * Route-Handler statt Server Action: Das automatische Speichern läuft im
 * Hintergrund (auch beim Verlassen der Seite mit `keepalive`), und Notizen
 * dürfen größer sein als das Rumpf-Limit von Server Actions (1 MB).
 *
 * PUT { title?, content?, baseVersion, autosave? }
 *   → 200 { version, changed, coalesced } | 400/401/403/404/409/413/415/429
 * Rechte und Prüfung: lib/content/notes.ts (saveNote).
 */
import { z } from "zod";

import { requireActor } from "@/lib/auth/session";
import { NOTE_SAVE_REQUEST_MAX_BYTES, saveNote } from "@/lib/content/notes";
import { readJsonLimited } from "@/lib/http/body";
import { assertSameOriginJson } from "@/lib/http/origin";
import { apiError } from "@/lib/http/response";
import { rateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  title: z.string().optional(),
  content: z.string().optional(),
  baseVersion: z.number().int().min(1),
  autosave: z.boolean().optional(),
});

export async function PUT(req: Request, { params }: { params: Promise<{ noteId: string }> }) {
  try {
    assertSameOriginJson(req);
    const actor = await requireActor();
    const limited = rateLimitResponse("save", actor.userId);
    if (limited) return limited;
    const { noteId } = await params;
    const body = bodySchema.parse(await readJsonLimited(req, NOTE_SAVE_REQUEST_MAX_BYTES, "Die Notiz ist zu groß."));
    const res = await saveNote(actor, noteId, body);
    return Response.json(
      { version: res.note.version, changed: res.changed, coalesced: res.coalesced },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return apiError(err);
  }
}
