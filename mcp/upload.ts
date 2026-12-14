/**
 * Einlösen eines Upload-Tickets: `PUT /api/mcp/upload/<token>`
 * (app/api/mcp/upload/[token]/route.ts). Gegenstück zum MCP-Werkzeug
 * `request_file_upload` (mcp/tools/files.ts).
 *
 * Der einzige Eingang dieser App, der OHNE Sitzung und OHNE Bearer-Key
 * schreibt — das Token in der Adresse ist die Berechtigung. Deshalb eng:
 * - nur PUT; Rumpf = Dateiinhalt als Datenstrom (kein Multipart, kein
 *   Puffern), Grenze `MAX_UPLOAD_BYTES` — derselbe Weg wie `PUT /api/files`;
 * - kein Cookie wird gelesen (kein CSRF-Ziel); ein mitgeschickter fremder
 *   `Origin` wird trotzdem abgelehnt (Browser haben hier nichts verloren);
 * - unbekannt, abgelaufen, benutzt: immer dieselbe 404, Fehlversuche je
 *   Absender begrenzt (`uploadTicketMiss`) — danach dieselbe Absage für jedes
 *   Token, damit Raten nichts bringt;
 * - der Akteur wird aus dem Key des Tickets NEU aufgebaut, die Dienste
 *   prüfen das Recht am Ziel erneut (lib/content/upload-tickets.ts);
 * - nie das Token in Logs oder Antworten.
 *
 * Bewusst ohne next/* — Tests rufen den Handler direkt auf.
 */
import { clientIpFromRequest } from "@/lib/client-ip";
import { fileHref } from "@/lib/content/links";
import { apiError, assertSameOrigin } from "@/lib/content/http";
import { maxUploadBytes, UploadTooLargeError } from "@/lib/content/storage";
import { redeemUploadTicket, UploadTicketUnavailableError } from "@/lib/content/upload-tickets";
import { ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { checkRate, rateExceeded } from "@/lib/rate-limit";

import { publicBaseUrl } from "./context";

const HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...HEADERS, "Content-Type": "application/json; charset=utf-8", ...extra } });
}

function withHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(HEADERS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

/** Andere Methoden: 405 (auch OPTIONS — keine CORS-Antwort). */
export function uploadMethodNotAllowed(): Response {
  return json(405, { error: "Nur PUT mit dem Dateiinhalt als Rumpf (z. B. curl -T datei \"<adresse>\")." }, { Allow: "PUT" });
}

async function fileLink(file: { id: string; projectId: string; topicId: string | null }, env: NodeJS.ProcessEnv): Promise<string | null> {
  const [project, topic] = await Promise.all([
    prisma.project.findUnique({ where: { id: file.projectId }, select: { slug: true } }),
    file.topicId ? prisma.topic.findUnique({ where: { id: file.topicId }, select: { slug: true } }) : null,
  ]);
  if (!project) return null;
  const href = fileHref({ projectSlug: project.slug, topicSlug: topic?.slug ?? null }, file.id);
  const base = publicBaseUrl(env);
  return base ? `${base}${href}` : href;
}

export async function handleTicketUpload(req: Request, token: string, opts: { env?: NodeJS.ProcessEnv } = {}): Promise<Response> {
  const env = opts.env ?? process.env;
  try {
    assertSameOrigin(req);
  } catch (err) {
    return withHeaders(apiError(err));
  }
  const client = clientIpFromRequest(req, env);
  // Wer schon oft daneben lag, bekommt dieselbe Absage — ohne Datenbank, ohne Unterschied.
  if (rateExceeded("uploadTicketMiss", client)) return json(404, { error: new UploadTicketUnavailableError().message });

  const limit = maxUploadBytes();
  const declared = Number(req.headers.get("content-length"));
  // Vor dem Einlösen: Ein zu großer Upload verbraucht das Ticket nicht.
  if (Number.isFinite(declared) && declared > limit) return json(413, { error: new UploadTooLargeError(limit).message });

  try {
    if (!req.body) throw new ValidationError("Kein Inhalt. Die Datei gehört in den Rumpf der Anfrage (curl -T datei …).");
    // Keine eigene Upload-Grenze je Nutzer: Jedes Ticket trägt genau einen
    // Upload, und das Ausstellen ist je Key begrenzt (`uploadTicket`).
    const { file, created } = await redeemUploadTicket(token, req.body, { mimeType: req.headers.get("content-type") });
    const url = await fileLink(file, env);
    return json(created ? 201 : 200, { id: file.id, name: file.name, folder: file.folder, size: file.size, mimeType: file.mimeType, version: file.version, url });
  } catch (err) {
    if (err instanceof UploadTicketUnavailableError) {
      checkRate("uploadTicketMiss", client);
      return json(404, { error: err.message });
    }
    if (err instanceof UploadTooLargeError) return json(413, { error: err.message });
    return withHeaders(apiError(err));
  }
}
