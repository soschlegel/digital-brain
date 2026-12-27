/**
 * GET /api/drops/<id>/content[?download=1]
 *
 * Gleiche Regeln wie bei Dateien (app/api/files/[fileId]/content): inline
 * nur Rasterbilder, PDF und Text (Text immer als text/plain, auch HTML/SVG),
 * sonst `attachment` als application/octet-stream; immer `nosniff`, für
 * Inline-Antworten eine CSP, die nichts lädt und nichts ausführt. Text-
 * Einträge kommen als .txt-Datei. Wird auch für das Herausziehen aus der
 * Seite (DownloadURL) genutzt — dort immer mit download=1.
 */
import { Readable } from "node:stream";

import { requireActor } from "@/lib/auth/session";
import { setContentLength } from "@/lib/http/content-length";
import { inlineContentType } from "@/lib/content/mime";
import { contentDisposition } from "@/lib/content/names";
import { openDropContent } from "@/lib/drops/service";
import { apiError } from "@/lib/http/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ dropId: string }> }) {
  try {
    const actor = await requireActor();
    const { dropId } = await params;
    const { meta, stream } = await openDropContent(actor, dropId);
    const inlineType = new URL(req.url).searchParams.get("download") === "1" ? null : inlineContentType(meta.name, meta.mimeType);
    const headers = new Headers({
      "Content-Disposition": contentDisposition(inlineType ? "inline" : "attachment", meta.name),
      "Content-Type": inlineType ?? "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    });
    setContentLength(headers, meta.size);
    if (inlineType && inlineType !== "application/pdf") {
      headers.set("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    }
    if (inlineType === "application/pdf") {
      headers.set("X-Frame-Options", "SAMEORIGIN");
      headers.set("Content-Security-Policy", "frame-ancestors 'self'");
    }
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: 200, headers });
  } catch (err) {
    return apiError(err);
  }
}
