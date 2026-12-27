/**
 * GET /api/search?q=…[&projectId=…][&topicId=…][&type=NOTE&type=FILE][&tag=beikost][&limit=10]
 * Anmeldung über die Web-Sitzung; Rechte filtert `search` (lib/rag/search.ts)
 * direkt im SQL. Antwort: `{ hits, textOnly }` — `textOnly` = nur Wortsuche.
 */
import { requireActor } from "@/lib/auth/session";
import { intParam } from "@/lib/http/params";
import { apiError } from "@/lib/http/response";
import { search, SOURCE_TYPES } from "@/lib/rag/search";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const actor = await requireActor();
    const limited = rateLimitResponse("search", actor.userId);
    if (limited) return limited;
    const p = new URL(req.url).searchParams;
    const types = p
      .getAll("type")
      .flatMap((t) => t.split(","))
      .map((t) => t.trim().toUpperCase())
      .filter((t): t is (typeof SOURCE_TYPES)[number] => (SOURCE_TYPES as readonly string[]).includes(t));
    const { hits, textOnly } = await search(actor, {
      query: p.get("q") ?? "",
      projectId: p.get("projectId") || undefined,
      topicId: p.get("topicId") || undefined,
      sourceTypes: types.length ? types : undefined,
      tags: p.getAll("tag").length ? p.getAll("tag").slice(0, 10) : undefined,
      limit: Math.min(intParam(p.get("limit")) ?? 10, 50),
    });
    return Response.json({ hits, textOnly });
  } catch (err) {
    return apiError(err);
  }
}
