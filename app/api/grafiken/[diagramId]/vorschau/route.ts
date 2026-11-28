/**
 * Vorschaubild einer Grafik (PNG, beim Speichern im Browser erzeugt und
 * serverseitig geprüft). Immer als image/png mit nosniff — nie als SVG/HTML.
 * Rechte: mindestens VIEWER (lib/diagrams/service.ts).
 */
import { requireActor } from "@/lib/auth/session";
import { errorResponse, jsonError } from "@/lib/diagrams/http";
import { getDiagramPreview } from "@/lib/diagrams/service";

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
    return errorResponse(err);
  }
}
