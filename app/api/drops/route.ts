/**
 * Transfer-Ablage des angemeldeten Nutzers.
 *
 * GET    /api/drops            — eigene Einträge + Kontingent
 * POST   /api/drops            — Text ablegen, JSON { text }
 * PUT    /api/drops?name=…     — Datei ablegen, Rumpf = Inhalt (Datenstrom)
 * DELETE /api/drops            — alle eigenen Einträge löschen
 *
 * Ändernde Anfragen prüfen den Origin; das Herkunftsgerät wird grob aus dem
 * User-Agent abgeleitet.
 */
import { requireActor } from "@/lib/auth/session";
import { apiError, assertSameOrigin } from "@/lib/content/http";
import { UploadTooLargeError } from "@/lib/content/storage";
import { maxDropBytes } from "@/lib/drops/config";
import { deviceLabel } from "@/lib/drops/device";
import { readJsonLimited, toDropDto } from "@/lib/drops/http";
import { createFileDrop, createTextDrop, deleteAllDrops, getDropUsage, listDrops } from "@/lib/drops/service";
import { ValidationError } from "@/lib/errors";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireActor();
    const [drops, usage] = await Promise.all([listDrops(actor), getDropUsage(actor)]);
    return Response.json({ drops: drops.map(toDropDto), usage }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const actor = await requireActor();
    const limited = rateLimitResponse("upload", actor.userId);
    if (limited) return limited;
    const body = (await readJsonLimited(req, 1_000_000)) as { text?: unknown };
    const drop = await createTextDrop(actor, {
      text: typeof body?.text === "string" ? body.text : "",
      deviceLabel: deviceLabel(req.headers.get("user-agent")),
    });
    return Response.json({ drop: toDropDto(drop) }, { status: 201 });
  } catch (err) {
    return apiError(err);
  }
}

export async function PUT(req: Request) {
  try {
    assertSameOrigin(req);
    const actor = await requireActor();
    const limited = rateLimitResponse("upload", actor.userId);
    if (limited) return limited;
    const limit = maxDropBytes();
    const declared = Number(req.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > limit) throw new UploadTooLargeError(limit);
    if (!req.body) throw new ValidationError("Kein Inhalt.");
    const drop = await createFileDrop(actor, {
      name: new URL(req.url).searchParams.get("name") ?? "",
      mimeType: req.headers.get("content-type"),
      content: req.body,
      deviceLabel: deviceLabel(req.headers.get("user-agent")),
    });
    return Response.json({ drop: toDropDto(drop) }, { status: 201 });
  } catch (err) {
    if (err instanceof UploadTooLargeError) return Response.json({ error: err.message }, { status: 413 });
    return apiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
    const actor = await requireActor();
    const count = await deleteAllDrops(actor);
    return Response.json({ deleted: count });
  } catch (err) {
    return apiError(err);
  }
}
