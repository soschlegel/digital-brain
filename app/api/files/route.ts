/**
 * Datei hochladen: PUT /api/files?projectId=…&topicId=…&folder=…&name=…
 * Rumpf = Dateiinhalt (Datenstrom, kein Multipart), Content-Type als
 * Hinweis. Rechte prüft createFile VOR dem Lesen des Rumpfs.
 */
import { requireActor } from "@/lib/auth/session";
import { createFile } from "@/lib/content/files";
import { maxUploadBytes, UploadTooLargeError } from "@/lib/content/storage";
import { ValidationError } from "@/lib/errors";
import { declaresMoreThan } from "@/lib/http/body";
import { assertSameOrigin } from "@/lib/http/origin";
import { apiError } from "@/lib/http/response";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function PUT(req: Request) {
  try {
    assertSameOrigin(req);
    const actor = await requireActor();
    const limited = rateLimitResponse("upload", actor.userId);
    if (limited) return limited;
    const url = new URL(req.url);
    const limit = maxUploadBytes();
    if (declaresMoreThan(req, limit)) throw new UploadTooLargeError(limit);
    if (!req.body) throw new ValidationError("Kein Inhalt.");
    const file = await createFile(actor, {
      projectId: url.searchParams.get("projectId") ?? "",
      topicId: url.searchParams.get("topicId") || null,
      folder: url.searchParams.get("folder") ?? "",
      name: url.searchParams.get("name") ?? "",
      mimeType: req.headers.get("content-type"),
      content: req.body,
    });
    return Response.json({ id: file.id, name: file.name, folder: file.folder, size: file.size, version: file.version }, { status: 201 });
  } catch (err) {
    return apiError(err);
  }
}
