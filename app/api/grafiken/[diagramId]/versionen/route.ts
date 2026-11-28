/**
 * Versionsliste einer Grafik für den Editor (neueste zuerst).
 * GET → 200 { current, versions: [{ version, title, createdAt, updatedAt, autosave, author }] }
 * Rechte: mindestens VIEWER (lib/diagrams/service.ts).
 */
import { requireActor } from "@/lib/auth/session";
import { errorResponse } from "@/lib/diagrams/http";
import { listDiagramVersions } from "@/lib/diagrams/service";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ diagramId: string }> }) {
  try {
    const actor = await requireActor();
    const { diagramId } = await params;
    const versions = await listDiagramVersions(actor, diagramId);
    return Response.json(
      {
        current: versions[0]?.version ?? null,
        versions: versions.map((v) => ({
          version: v.version,
          title: v.title,
          createdAt: v.createdAt.toISOString(),
          updatedAt: v.updatedAt.toISOString(),
          autosave: v.autosave,
          author: v.author ? v.author.name || v.author.email : null,
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
