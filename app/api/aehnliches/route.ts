/**
 * „Ähnliches“ zu einer Quelle — für den Hinweis nach dem Sichern in der
 * Schnelleingabe („Ähnlich: … (+2)“).
 * GET /api/aehnliches?type=NOTE&id=… → { state, items: [{ type, id, title, href, place, archived, hidden }] }
 *
 * Nur Web-Sitzung (requireActor). Rechte ausschließlich in lib/rag/similar.ts
 * (Quelle: requireContentRole VIEWER; Nachbarn: readableScope im SQL).
 * Kein Modellaufruf — nur gespeicherte Vektoren. Ratenbegrenzung „lookup“
 * (der Browser fragt nach dem Sichern ein paar Mal, bis die Quelle indexiert ist).
 */
import { z } from "zod";

import { requireActor } from "@/lib/auth/session";
import { apiError } from "@/lib/http/response";
import { getStartPrefs } from "@/lib/preferences/service";
import { rateLimitResponse } from "@/lib/rate-limit";
import { findSimilar, SIMILAR_SOURCE_TYPES } from "@/lib/rag/similar";

export const dynamic = "force-dynamic";

const query = z.object({
  type: z.enum(SIMILAR_SOURCE_TYPES),
  id: z.string().trim().min(1).max(100),
});

export async function GET(req: Request) {
  try {
    const actor = await requireActor();
    const limited = rateLimitResponse("lookup", actor.userId);
    if (limited) return limited;
    const sp = new URL(req.url).searchParams;
    const input = query.parse({ type: sp.get("type") ?? undefined, id: sp.get("id") ?? undefined });
    // Persönlich abgeschaltet: „off“ ohne Suche (und ohne Auskunft über die Quelle) — der Hinweis bleibt still.
    if (!(await getStartPrefs(actor.userId)).similarShown) return Response.json({ state: "off", items: [] }, { headers: { "Cache-Control": "no-store" } });
    const res = await findSimilar(actor, input);
    return Response.json(
      {
        state: res.state,
        items: res.items.map((i) => ({ type: i.sourceType, id: i.sourceId, title: i.title, href: i.href, place: i.place, archived: i.archived, hidden: i.hidden })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return apiError(err);
  }
}
