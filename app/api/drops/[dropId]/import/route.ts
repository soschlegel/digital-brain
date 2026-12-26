/**
 * POST /api/drops/<id>/import
 *   { projectId, topicId?, folder?, as?: "note" | "file", name?, title?, deleteAfter? }
 *
 * Übernimmt einen eigenen Eintrag in ein Projekt/Topic. Rechte (EDITOR am
 * Ziel) prüfen die Inhaltsdienste über lib/access.
 */
import { requireActor } from "@/lib/auth/session";
import { fileHref, noteHref } from "@/lib/content/links";
import { importDrop, type ImportDropInput } from "@/lib/drops/service";
import { readJsonLimited } from "@/lib/http/body";
import { assertSameOrigin } from "@/lib/http/origin";
import { apiError } from "@/lib/http/response";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ dropId: string }> }) {
  try {
    assertSameOrigin(req);
    const actor = await requireActor();
    const { dropId } = await params;
    const body = (await readJsonLimited(req, 10_000)) as ImportDropInput;
    const result = await importDrop(actor, dropId, body);
    return Response.json({ result, href: await hrefOf(result) }, { status: 201 });
  } catch (err) {
    return apiError(err);
  }
}

async function hrefOf(r: { kind: "note" | "file"; id: string }): Promise<string | null> {
  try {
    if (r.kind === "note") {
      const n = await prisma.note.findUnique({ where: { id: r.id }, select: { id: true, project: { select: { slug: true } }, topic: { select: { slug: true } } } });
      return n ? noteHref({ projectSlug: n.project.slug, topicSlug: n.topic?.slug }, n.id) : null;
    }
    const f = await prisma.fileEntry.findUnique({ where: { id: r.id }, select: { id: true, project: { select: { slug: true } }, topic: { select: { slug: true } } } });
    return f ? fileHref({ projectSlug: f.project.slug, topicSlug: f.topic?.slug }, f.id) : null;
  } catch {
    return null;
  }
}
