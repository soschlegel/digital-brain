/**
 * GET /api/files/<id>/vorschau[?version=N] — HTML-Datei zum Ausführen im
 * abgeschotteten Rahmen der Dateiseite. Rechte wie
 * /api/files/<id>/content; dort bleibt HTML immer Text oder Download. Die
 * Kopfzeilen (Sandbox, kein Netz) stehen in lib/csp.ts und gelten auch, wenn
 * jemand diese Adresse direkt öffnet.
 */
import { requireActor } from "@/lib/auth/session";
import { readFileContent } from "@/lib/content/files";
import { HTML_PREVIEW_MAX_BYTES, htmlPreviewResponse } from "@/lib/content/html-preview";
import { isHtmlFile } from "@/lib/content/mime";
import { NotFoundError, PayloadTooLargeError, UnsupportedMediaTypeError } from "@/lib/errors";
import { intParam } from "@/lib/http/params";
import { apiError, jsonError } from "@/lib/http/response";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  try {
    const actor = await requireActor();
    const { fileId } = await params;
    const version = intParam(new URL(req.url).searchParams.get("version"));
    const { meta, content, truncated } = await readFileContent(actor, fileId, { version, maxBytes: HTML_PREVIEW_MAX_BYTES });
    if (!isHtmlFile(meta.name)) throw new UnsupportedMediaTypeError("Diese Vorschau gibt es nur für HTML-Dateien.");
    if (truncated) throw new PayloadTooLargeError("Die Datei ist zu groß für die Vorschau.");
    return htmlPreviewResponse(content);
  } catch (err) {
    // Einheitlich: Der Wortlaut soll „gibt es nicht“ und „kein Leserecht“ nicht unterscheiden.
    if (err instanceof NotFoundError) return jsonError(404, "Nicht gefunden.");
    return apiError(err);
  }
}
