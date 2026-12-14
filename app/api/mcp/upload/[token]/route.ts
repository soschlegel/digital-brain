import { handleTicketUpload, uploadMethodNotAllowed } from "@/mcp/upload";

/**
 * Upload-Adresse eines MCP-Upload-Tickets (`request_file_upload`):
 * `PUT /api/mcp/upload/<token>` mit dem Dateiinhalt als Rumpf. Ohne Sitzung
 * und ohne Bearer — das einmalige Token ist die Berechtigung. Einzelheiten in
 * mcp/upload.ts und docs/komponenten/mcp.md.
 *
 * /api/ läuft am Seitenschutz in proxy.ts vorbei (matcher); eine Ausnahme
 * dort braucht es deshalb nicht.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

type Ctx = { params: Promise<{ token: string }> };

export async function PUT(req: Request, { params }: Ctx): Promise<Response> {
  const { token } = await params;
  return handleTicketUpload(req, token);
}

export function GET(): Response {
  return uploadMethodNotAllowed();
}
export const POST = GET;
export const DELETE = GET;
export const PATCH = GET;
export const OPTIONS = GET;
