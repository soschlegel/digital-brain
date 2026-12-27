/**
 * GET /api/files/<id>/content[?version=N][&download=1]
 *
 * Sichere Auslieferung: Inline nur für eine enge Liste harmloser Typen
 * (Rasterbilder ohne SVG, PDF, reiner Text — Text immer als text/plain),
 * sonst `attachment` mit application/octet-stream. Immer `nosniff`; für
 * Inline-Antworten (außer PDF, dessen Browser-Betrachter Skripte braucht)
 * zusätzlich eine CSP, die nichts nachlädt und nichts ausführt.
 *
 * Range-Anfragen (`Range: bytes=a-b`, ein Bereich) beantwortet die Route mit
 * 206 — der PDF-Betrachter der App (pdf.js) lädt große Dateien so in
 * Stücken. Die Rechteprüfung läuft wie immer vorher (openFileContent).
 */
import { Readable } from "node:stream";

import { requireActor } from "@/lib/auth/session";
import { openFileContent } from "@/lib/content/files";
import { inlineContentType } from "@/lib/content/mime";
import { setContentLength } from "@/lib/http/content-length";
import { contentDisposition } from "@/lib/content/names";
import { intParam, parseByteRange } from "@/lib/http/params";
import { apiError } from "@/lib/http/response";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ fileId: string }> }) {
  try {
    const actor = await requireActor();
    const { fileId } = await params;
    const url = new URL(req.url);
    const rangeHeader = req.headers.get("range");
    const ifRange = req.headers.get("if-range");
    let unsatisfiable = false;
    const { meta, stream, range } = await openFileContent(actor, fileId, {
      version: intParam(url.searchParams.get("version")),
      range: (size) => {
        const r = parseByteRange(rangeHeader, size);
        if (r === "unsatisfiable") {
          unsatisfiable = true;
          return null;
        }
        return r;
      },
    });
    const etag = `"${meta.sha256}"`;
    const inlineType = url.searchParams.get("download") === "1" ? null : inlineContentType(meta.name, meta.mimeType);
    const headers = new Headers({
      "Content-Disposition": contentDisposition(inlineType ? "inline" : "attachment", meta.name),
      "Content-Type": inlineType ?? "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-cache",
      "Accept-Ranges": "bytes",
      ETag: etag,
    });
    setContentLength(headers, meta.size);
    if (inlineType && inlineType !== "application/pdf") {
      headers.set("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    }
    if (inlineType === "application/pdf") {
      // „Im Browser öffnen“ zeigt das PDF im Betrachter des Browsers (eigener
      // Tab). Einbetten nur von der eigenen Seite (frame-ancestors hat Vorrang
      // vor dem globalen X-Frame-Options: DENY aus next.config.mjs).
      headers.set("X-Frame-Options", "SAMEORIGIN");
      headers.set("Content-Security-Policy", "frame-ancestors 'self'");
    }
    if (req.headers.get("if-none-match") === etag) {
      stream.destroy();
      return new Response(null, { status: 304, headers });
    }
    // If-Range mit anderem Stand: ganze Datei statt eines Stücks einer anderen Fassung.
    const rangeApplies = !ifRange || ifRange === etag;
    if (unsatisfiable && rangeApplies) {
      stream.destroy();
      headers.set("Content-Range", `bytes */${meta.size}`);
      setContentLength(headers, 0);
      return new Response(null, { status: 416, headers });
    }
    if (range && rangeApplies) {
      headers.set("Content-Range", `bytes ${range.start}-${range.end}/${meta.size}`);
      setContentLength(headers, range.end - range.start + 1);
      return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: 206, headers });
    }
    if (range) {
      // Bereich galt einem anderen Stand: Stream neu ohne Bereich öffnen.
      stream.destroy();
      const full = await openFileContent(actor, fileId, { version: meta.version });
      return new Response(Readable.toWeb(full.stream) as ReadableStream<Uint8Array>, { status: 200, headers });
    }
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: 200, headers });
  } catch (err) {
    return apiError(err);
  }
}
