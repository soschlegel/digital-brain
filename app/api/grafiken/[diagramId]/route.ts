/**
 * Speichern einer Grafik aus dem Editor (Mermaid und Excalidraw).
 * Route-Handler statt Server Action, weil Excalidraw-Szenen mit Bildern das
 * Rumpf-Limit von Server Actions (1 MB) übersteigen.
 *
 * PUT { content, baseVersion?, preview? (data:image/png;base64,…), autosave? }
 *   → 200 { version, changed, coalesced } | 400/401/403/404/409/413
 * GET → 200 { kind, version, hasPreview, content } — aktueller Stand, z. B.
 *   damit der Browser eine fehlende Excalidraw-Vorschau selbst zeichnen kann.
 * Rechte und Prüfung: lib/diagrams/service.ts (updateDiagramContent, getDiagram).
 */
import { z } from "zod";

import { requireActor } from "@/lib/auth/session";
import { SAVE_REQUEST_MAX_BYTES, previewFromDataUrl } from "@/lib/diagrams/content";
import { getDiagram, updateDiagramContent } from "@/lib/diagrams/service";
import { readJsonLimited } from "@/lib/http/body";
import { assertSameOriginJson } from "@/lib/http/origin";
import { apiError } from "@/lib/http/response";
import { rateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  content: z.string(),
  baseVersion: z.number().int().min(1).optional(),
  preview: z.string().nullish(),
  /** Automatisches Speichern (Zeichenpause): darf die letzte automatische Version ersetzen. */
  autosave: z.boolean().optional(),
});

export async function PUT(req: Request, { params }: { params: Promise<{ diagramId: string }> }) {
  try {
    assertSameOriginJson(req);
    const actor = await requireActor();
    const limited = rateLimitResponse("save", actor.userId);
    if (limited) return limited;
    const { diagramId } = await params;
    const body = bodySchema.parse(await readJsonLimited(req, SAVE_REQUEST_MAX_BYTES, "Die Grafik ist zu groß."));
    const previewPng = body.preview ? previewFromDataUrl(body.preview) : null;
    const res = await updateDiagramContent(actor, diagramId, { content: body.content, baseVersion: body.baseVersion, previewPng, autosave: body.autosave });
    return Response.json(res, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiError(err);
  }
}

export async function GET(_req: Request, { params }: { params: Promise<{ diagramId: string }> }) {
  try {
    const actor = await requireActor();
    const { diagramId } = await params;
    const d = await getDiagram(actor, diagramId);
    return Response.json(
      { kind: d.kind, version: d.version, hasPreview: d.hasPreview, content: d.content },
      { headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } },
    );
  } catch (err) {
    return apiError(err);
  }
}
