/**
 * GET    /api/drops/<id>                      — ein eigener Eintrag
 * PATCH  /api/drops/<id>  { action: "extend" } — Ablauf neu ab jetzt
 * DELETE /api/drops/<id>                      — löschen
 */
import { requireActor } from "@/lib/auth/session";
import { toDropDto } from "@/lib/drops/http";
import { deleteDrop, extendDrop, getDrop } from "@/lib/drops/service";
import { ValidationError } from "@/lib/errors";
import { readJsonLimited } from "@/lib/http/body";
import { assertSameOrigin } from "@/lib/http/origin";
import { apiError } from "@/lib/http/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ dropId: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  try {
    const actor = await requireActor();
    const { dropId } = await params;
    return Response.json({ drop: toDropDto(await getDrop(actor, dropId)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiError(err);
  }
}

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const actor = await requireActor();
    const { dropId } = await params;
    const body = (await readJsonLimited(req, 10_000)) as { action?: unknown };
    if (body?.action !== "extend") throw new ValidationError("Unbekannte Aktion.");
    return Response.json({ drop: toDropDto(await extendDrop(actor, dropId)) });
  } catch (err) {
    return apiError(err);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    assertSameOrigin(req);
    const actor = await requireActor();
    const { dropId } = await params;
    await deleteDrop(actor, dropId);
    return new Response(null, { status: 204 });
  } catch (err) {
    return apiError(err);
  }
}
