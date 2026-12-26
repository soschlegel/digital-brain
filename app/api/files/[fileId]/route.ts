/**
 * PUT    /api/files/<id>?name=…  — neue Version (Rumpf = Inhalt); `name`
 *        optional, Standard: Name bleibt.
 * DELETE /api/files/<id>         — Datei samt Versionen löschen.
 */
import { requireActor } from "@/lib/auth/session";
import { deleteFile, replaceFile } from "@/lib/content/files";
import { maxUploadBytes, UploadTooLargeError } from "@/lib/content/storage";
import { ValidationError } from "@/lib/errors";
import { declaresMoreThan } from "@/lib/http/body";
import { assertSameOrigin } from "@/lib/http/origin";
import { apiError } from "@/lib/http/response";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ fileId: string }> };

export async function PUT(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const actor = await requireActor();
    const limited = rateLimitResponse("upload", actor.userId);
    if (limited) return limited;
    const { fileId } = await params;
    const url = new URL(req.url);
    const limit = maxUploadBytes();
    if (declaresMoreThan(req, limit)) throw new UploadTooLargeError(limit);
    if (!req.body) throw new ValidationError("Kein Inhalt.");
    // Standard: Name bleibt; nur mit keepName=0 übernimmt die neue Fassung ihren eigenen Namen.
    const name = url.searchParams.get("keepName") === "0" ? (url.searchParams.get("name") ?? undefined) : undefined;
    const file = await replaceFile(actor, fileId, { content: req.body, name, mimeType: req.headers.get("content-type") });
    return Response.json({ id: file.id, name: file.name, size: file.size, version: file.version });
  } catch (err) {
    return apiError(err);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const actor = await requireActor();
    const { fileId } = await params;
    await deleteFile(actor, fileId);
    return new Response(null, { status: 204 });
  } catch (err) {
    return apiError(err);
  }
}
