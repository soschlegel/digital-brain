/**
 * GET /api/export?projectId=…[&topicId=…] — Projekt (mit allen lesbaren
 * Topics) oder ein Topic als ZIP herunterladen (docs/komponenten/export.md).
 *
 * Nur mit Web-Sitzung (requireActor kennt keine API-Keys; der Dienst prüft
 * es zusätzlich über lib/access), Ratenbegrenzung `export` je Nutzer.
 * Das ZIP entsteht beim Senden (Stream, keine Länge vorab); trennt der
 * Client, bricht die Erzeugung über req.signal bzw. den abgebrochenen
 * Web-Stream sofort ab.
 */
import { Readable } from "node:stream";

import { requireActor } from "@/lib/auth/session";
import { contentDisposition } from "@/lib/content/names";
import { createExportArchive } from "@/lib/export/archive";
import { exportInputFromUrl } from "@/lib/export/http";
import { startExport } from "@/lib/export/service";
import { rejectCrossSite } from "@/lib/http/origin";
import { apiError } from "@/lib/http/response";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    rejectCrossSite(req);
    const actor = await requireActor();
    const limited = rateLimitResponse("export", actor.userId);
    if (limited) return limited;
    const url = new URL(req.url);
    const plan = await startExport(actor, exportInputFromUrl(url), { baseUrl: url.origin });
    const archive = createExportArchive(plan, { signal: req.signal });
    archive.done.catch((err: Error) => {
      if (err.name !== "ExportAbortedError") console.error("[export] Fehler beim Erzeugen:", err);
    });
    return new Response(Readable.toWeb(archive.stream) as ReadableStream<Uint8Array>, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": contentDisposition("attachment", plan.fileName),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        // Reverse-Proxys (nginx) nicht puffern lassen: das ZIP entsteht beim Senden.
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    return apiError(err);
  }
}
