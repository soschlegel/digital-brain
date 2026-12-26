/**
 * Auswahl „Verweis einfügen“ im Notiz-Editor.
 * GET /api/verweise/suche?q=…&projectId=…[&topicId=…][&noteId=…][&type=FILE…]
 * → { items: [{ type, id, title, place, rank, href, fileKind? }] }
 *
 * Sitzung nötig; nur lesbare Inhalte (lib/content/reference-search.ts →
 * readableWhere). Ratenbegrenzung „lookup“ (sucht beim Tippen).
 */
import { z } from "zod";

import { requireActor } from "@/lib/auth/session";
import { searchReferenceTargets } from "@/lib/content/reference-search";
import { apiError } from "@/lib/http/response";
import { rateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const types = z.array(z.enum(["NOTE", "FILE", "BOOKMARK", "DIAGRAM"])).max(4);

export async function GET(req: Request) {
  try {
    const actor = await requireActor();
    const limited = rateLimitResponse("lookup", actor.userId);
    if (limited) return limited;
    const p = new URL(req.url).searchParams;
    const t = types.parse(p.getAll("type"));
    const items = await searchReferenceTargets(actor, {
      query: p.get("q") ?? "",
      projectId: p.get("projectId") || null,
      topicId: p.get("topicId") || null,
      excludeNoteId: p.get("noteId") || null,
      ...(t.length ? { types: t } : {}),
    });
    return Response.json(
      { items: items.map(({ updatedAt: _u, ...i }) => i) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return apiError(err);
  }
}