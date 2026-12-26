/**
 * Vorschaubild einer Excalidraw-Grafik (PNG, im Browser erzeugt und
 * serverseitig geprüft). Immer als image/png mit nosniff — nie als SVG/HTML.
 *
 * GET → PNG (mindestens VIEWER).
 * PUT { version, preview: "data:image/png;base64,…" } → 200 { stored }
 *   Nachholen einer fehlenden Vorschau (nach Änderung über MCP oder
 *   Wiederherstellen) durch den Browser des nächsten Betrachters mit
 *   Schreibrecht. Gespeichert wird nur, wenn die Grafik noch genau diese
 *   Version hat und noch keine Vorschau besitzt — keine neue Version, kein
 *   Ereignis, kein Überschreiben (lib/diagrams/service.ts, setDiagramPreview).
 */
import { z } from "zod";

import { requireActor } from "@/lib/auth/session";
import { PREVIEW_MAX_BYTES, previewFromDataUrl } from "@/lib/diagrams/content";
import { getDiagramPreview, setDiagramPreview } from "@/lib/diagrams/service";
import { readJsonLimited } from "@/lib/http/body";
import { assertSameOriginJson } from "@/lib/http/origin";
import { apiError, jsonError } from "@/lib/http/response";
import { rateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ diagramId: string }> }) {
  try {
    const actor = await requireActor();
    const { diagramId } = await params;
    const png = await getDiagramPreview(actor, diagramId);
    if (!png) return jsonError(404, "Keine Vorschau.");
    return new Response(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        // Die Adresse enthält die Version (?v=…); privat, weil rechtegeprüft.
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (err) {
    return apiError(err);
  }
}

const putSchema = z.object({
  version: z.number().int().min(1),
  preview: z.string().min(1),
});

/** Data-URL eines PNG ≤ PREVIEW_MAX_BYTES plus JSON-Hülle. */
const PUT_MAX_BYTES = Math.ceil((PREVIEW_MAX_BYTES * 4) / 3) + 4096;

export async function PUT(req: Request, { params }: { params: Promise<{ diagramId: string }> }) {
  try {
    assertSameOriginJson(req);
    const actor = await requireActor();
    const limited = rateLimitResponse("save", actor.userId);
    if (limited) return limited;
    const { diagramId } = await params;
    const body = putSchema.parse(await readJsonLimited(req, PUT_MAX_BYTES, "Vorschaubild ist zu groß."));
    const png = previewFromDataUrl(body.preview);
    const stored = await setDiagramPreview(actor, diagramId, png, { forVersion: body.version, onlyIfMissing: true });
    return Response.json({ stored }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiError(err);
  }
}
