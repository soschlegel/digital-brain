/**
 * GET /s/<token>/vorschau/<id> — Start der HTML-Vorschau über einen
 * Teilen-Link. Prüft wie /s/<token>/datei/<id> (gültig, entsperrt, Datei wird
 * gezeigt) und leitet dann auf /s/vorschau/<ticket> weiter: Das HTML kann seine
 * eigene Adresse lesen, und darin darf das Token nicht stehen. Alles andere,
 * auch Nicht-HTML und zu große Dateien: dieselbe schlichte 404.
 */
import { cookies } from "next/headers";

import { clientIpFromRequest } from "@/lib/client-ip";
import { publicPlainNotFound, PUBLIC_ROUTE_HEADERS } from "@/lib/shares/http";
import { publicPreviewTicket } from "@/lib/shares/public";
import { SHARE_ACCESS_COOKIE } from "@/lib/shares/token";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ token: string; fileId: string }> }) {
  try {
    const { token, fileId } = await params;
    const cookie = (await cookies()).get(SHARE_ACCESS_COOKIE)?.value;
    const ticket = await publicPreviewTicket(token, cookie, fileId, clientIpFromRequest(req));
    if (!ticket) return publicPlainNotFound();
    // Relativ: hinter dem Reverse-Proxy löst der Browser gegen seine eigene Adresse auf.
    return new Response(null, { status: 303, headers: { ...PUBLIC_ROUTE_HEADERS, Location: `/s/vorschau/${ticket}` } });
  } catch {
    return publicPlainNotFound();
  }
}
