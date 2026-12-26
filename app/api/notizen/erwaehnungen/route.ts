/**
 * Vorschlagsliste für `@Name` im Notiz-Editor.
 * GET /api/notizen/erwaehnungen?projectId=…[&topicId=…]
 * → { items: [{ label, token }] }
 *
 * Sitzung nötig und `EDITOR` am Ort (nur wer dort Notizen schreibt, braucht
 * die Liste) — geprüft über lib/access. Geliefert werden nur die Mitglieder
 * des Ortes (`listPlaceMembers`, dieselben, denen der Aufgaben-Parser `@Name`
 * zuordnet) mit Anzeigename und einzufügendem Wort; keine E-Mail-Adressen,
 * keine Ids. Ratenbegrenzung „lookup“.
 */
import { z } from "zod";

import { listPlaceMembers, requireContentRole } from "@/lib/access";
import { requireActor } from "@/lib/auth/session";
import { apiError } from "@/lib/http/response";
import { rateLimitResponse } from "@/lib/rate-limit";
import { mentionSuggestions } from "@/lib/tasks/mention-suggest";

export const dynamic = "force-dynamic";

const query = z.object({
  projectId: z.string().min(1).max(64),
  topicId: z.string().min(1).max(64).nullable(),
});

export async function GET(req: Request) {
  try {
    const actor = await requireActor();
    const limited = rateLimitResponse("lookup", actor.userId);
    if (limited) return limited;
    const p = new URL(req.url).searchParams;
    const place = query.parse({ projectId: p.get("projectId") ?? "", topicId: p.get("topicId") || null });
    await requireContentRole(actor, place, "EDITOR");
    const items = mentionSuggestions(await listPlaceMembers(place)).map(({ label, token }) => ({ label, token }));
    return Response.json({ items }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiError(err);
  }
}
