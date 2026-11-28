/**
 * GET /api/files/<id>/content[?version=N][&download=1]
 *
 * Sichere Auslieferung: Inline nur für eine enge Liste harmloser Typen
 * (Rasterbilder ohne SVG, PDF, reiner Text — Text immer als text/plain),
 * sonst `attachment` mit application/octet-stream. Immer `nosniff`; für
 * Inline-Antworten (außer PDF, dessen Betrachter Skripte braucht) zusätzlich
 * eine CSP, die nichts nachlädt und nichts ausführt.
 */
import { Readable } from "node:stream";

import { requireActor } from "@/lib/auth/session";
import { openFileContent } from "@/lib/content/files";
import { apiError, intParam } from "@/lib/content/http";
import { inlineContentType } from "@/lib/content/mime";
import { contentDisposition } from "@/lib/content/names";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  try {
    const actor = await requireActor();
    const { fileId } = await params;
    const url = new URL(req.url);
    const { meta, stream } = await openFileContent(actor, fileId, { version: intParam(url.searchParams.get("version")) });
    const inlineType = url.searchParams.get("download") === "1" ? null : inlineContentType(meta.name, meta.mimeType);
    const headers = new Headers({
      "Content-Length": String(meta.size),
      "Content-Disposition": contentDisposition(inlineType ? "inline" : "attachment", meta.name),
      "Content-Type": inlineType ?? "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-cache",
      ETag: `"${meta.sha256}"`,
    });
    if (inlineType && inlineType !== "application/pdf") {
      headers.set("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    }
    if (inlineType === "application/pdf") {
      // Eingebettete PDF-Vorschau auf der Dateiseite (gleiche Herkunft).
      headers.set("X-Frame-Options", "SAMEORIGIN");
      headers.set("Content-Security-Policy", "frame-ancestors 'self'");
    }
    if (req.headers.get("if-none-match") === `"${meta.sha256}"`) {
      stream.destroy();
      return new Response(null, { status: 304, headers });
    }
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: 200, headers });
  } catch (err) {
    return apiError(err);
  }
}
