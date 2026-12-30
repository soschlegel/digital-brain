/**
 * GET /s/vorschau/<ticket> — HTML-Datei eines Teilen-Links zum Ausführen im
 * abgeschotteten Rahmen. Das Ticket stellt /s/<token>/vorschau/<id> aus; es gilt
 * eine Minute und nur für diese Datei. Ob die Freigabe sie noch zeigt, prüft
 * `resolvePublicPreview` erneut. Kopfzeilen: lib/csp.ts. („vorschau“ kann kein
 * Token sein, die sind 43 Zeichen lang.)
 */
import { clientIpFromRequest } from "@/lib/client-ip";
import { htmlPreviewResponse } from "@/lib/content/html-preview";
import { publicPlainNotFound } from "@/lib/shares/http";
import { resolvePublicPreview } from "@/lib/shares/public";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ ticket: string }> }) {
  try {
    const { ticket } = await params;
    const content = await resolvePublicPreview(ticket, clientIpFromRequest(req));
    if (!content) return publicPlainNotFound();
    const res = htmlPreviewResponse(content);
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  } catch {
    return publicPlainNotFound();
  }
}
