/**
 * Besuch eines Orts merken (Punkt „Neues“ in der Seitenleiste,
 * docs/komponenten/oberflaeche.md). Der Browser meldet ihn beim Öffnen von
 * Projekt bzw. Topic. Bewusst ein Route-Handler statt einer Server Action:
 * Next.js arbeitet Server Actions eines Tabs nacheinander ab — die Meldung
 * soll keine Aktion der Person (Speichern, Importieren …) aufhalten.
 *
 * POST { projectId, topicId } → 204. Rechte: recordVisit (nur Sichtbares).
 */
import { z } from "zod";

import { requireActor } from "@/lib/auth/session";
import { readJsonLimited } from "@/lib/http/body";
import { assertSameOriginJson } from "@/lib/http/origin";
import { apiError } from "@/lib/http/response";
import { recordVisit } from "@/lib/navigation/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const id = z.string().min(1).max(64);
const bodySchema = z.object({ projectId: id, topicId: id.nullable() });

export async function POST(req: Request) {
  try {
    assertSameOriginJson(req);
    const actor = await requireActor();
    const body = bodySchema.parse(await readJsonLimited(req, 1024, "Zu groß."));
    await recordVisit(actor, body);
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiError(err);
  }
}
