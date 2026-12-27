/**
 * Vorschläge für „+ Stichwort“ (components/tags/tag-editor.tsx).
 * GET /api/stichworte?q=… → { items: [{ key, name, count }] }
 *
 * Nur Web-Sitzung, nur Stichworte an Quellen, die der Nutzer lesen darf
 * (lib/tags/service.ts → Lesefilter aus lib/access). Ohne `q` die häufigsten.
 * Ratenbegrenzung „lookup“ — der Browser fragt beim Tippen (entprellt).
 */
import { requireActor } from "@/lib/auth/session";
import { AccessDeniedError } from "@/lib/errors";
import { apiError } from "@/lib/http/response";
import { rateLimitResponse } from "@/lib/rate-limit";
import { listVisibleTags } from "@/lib/tags/service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const actor = await requireActor();
    if (actor.kind !== "session") throw new AccessDeniedError();
    const limited = rateLimitResponse("lookup", actor.userId);
    if (limited) return limited;
    const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 100);
    const items = await listVisibleTags(actor, { query: q, limit: 12 });
    return Response.json({ items }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiError(err);
  }
}
