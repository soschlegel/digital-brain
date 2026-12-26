/**
 * GET /api/export/vorschau?projectId=…[&topicId=…] — Übersicht vor dem
 * Export: Zahl der Inhalte, ungefähre Größe, Grenzen (JSON). Gleiche
 * Rechteprüfung wie der Export selbst, ohne AuditLog.
 */
import { requireActor } from "@/lib/auth/session";
import { exportInputFromUrl } from "@/lib/export/http";
import { exportSummary } from "@/lib/export/service";
import { rejectCrossSite } from "@/lib/http/origin";
import { apiError } from "@/lib/http/response";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    rejectCrossSite(req);
    const actor = await requireActor();
    const limited = rateLimitResponse("lookup", actor.userId);
    if (limited) return limited;
    const url = new URL(req.url);
    const summary = await exportSummary(actor, exportInputFromUrl(url), { baseUrl: url.origin });
    return Response.json(summary, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiError(err);
  }
}
