/**
 * Syntaxhervorhebung für die Live-Vorschau des Notiz-Editors (der Browser
 * lädt kein shiki). Liest keine gespeicherten Inhalte — nur angemeldete
 * Nutzer (volle Sitzung), Herkunft und Größe geprüft.
 *
 * POST { blocks: [{ code, lang }] } (höchstens 30 Blöcke, zusammen ≤ 512 KB)
 *   → { blocks: [{ lines, highlighted }] }
 */
import { z } from "zod";

import { HIGHLIGHT_MAX_BYTES, highlightCode } from "@/components/git/highlight";
import { requireActor } from "@/lib/auth/session";
import { apiError } from "@/lib/content/http";
import { checkWriteRequest, readJsonLimited } from "@/lib/diagrams/http";
import { rateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const REQUEST_MAX_BYTES = 512 * 1024;

const bodySchema = z.object({
  blocks: z
    .array(z.object({ code: z.string().max(HIGHLIGHT_MAX_BYTES), lang: z.string().max(40).nullish() }))
    .max(30),
});

export async function POST(req: Request) {
  const bad = checkWriteRequest(req);
  if (bad) return bad;
  try {
    const actor = await requireActor();
    // Gleicher Topf wie das Speichern: Die Vorschau fragt nur bei geänderten Blöcken (entprellt, zwischengespeichert).
    const limited = rateLimitResponse("save", actor.userId);
    if (limited) return limited;
    const body = bodySchema.parse(await readJsonLimited(req, REQUEST_MAX_BYTES, "Zu viel Code auf einmal."));
    const blocks = await Promise.all(body.blocks.map((b) => highlightCode(b.code, b.lang)));
    return Response.json({ blocks }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiError(err);
  }
}
