/**
 * Schnellwechsler (Strg+K): Titeltreffer zu Notizen, Dateien, Links,
 * Grafiken und Repos.
 * GET /api/schnellwechsler?q=… → { items: [{ type, id, title, place, href, color, icon }] }
 *
 * Nur Web-Sitzung (requireActor; API-Keys bekommen nichts), nur Lesbares
 * (lib/navigation/quick-switch.ts → readableWhere). Ratenbegrenzung
 * „lookup“ — der Browser fragt beim Tippen (entprellt).
 */
import { requireActor } from "@/lib/auth/session";
import { apiError } from "@/lib/http/response";
import { quickSwitchSearch } from "@/lib/navigation/quick-switch";
import { rateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const actor = await requireActor();
    const limited = rateLimitResponse("lookup", actor.userId);
    if (limited) return limited;
    const items = await quickSwitchSearch(actor, { q: new URL(req.url).searchParams.get("q") ?? "" });
    return Response.json({ items }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiError(err);
  }
}
