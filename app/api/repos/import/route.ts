/**
 * ZIP in ein Repo importieren: PUT /api/repos/import?…
 *   - in ein vorhandenes eigenes Repo: `repoId`
 *   - als neues Repo: `projectId`, optional `topicId`, `name`, `slug`
 *   - immer: `fileName`, optional `message`
 * Rumpf = ZIP-Inhalt (Datenstrom, kein Multipart). Rechte prüft der Dienst
 * VOR dem Lesen des Rumpfs; Grenzen und Pfadprüfung: lib/git/zip-import.ts.
 */
import { requireActor } from "@/lib/auth/session";
import { PayloadTooLargeError, ValidationError } from "@/lib/errors";
import { getRepoContentSummary } from "@/lib/git/abap/service";
import { repoHref } from "@/lib/git/links";
import { importRepoZip } from "@/lib/git/service";
import { ZIP_IMPORT_LIMITS } from "@/lib/git/zip-import";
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
    if (declaresMoreThan(req, ZIP_IMPORT_LIMITS.maxZipBytes)) {
      throw new PayloadTooLargeError(`Das ZIP ist größer als ${Math.round(ZIP_IMPORT_LIMITS.maxZipBytes / 1024 / 1024)} MB.`);
    }
    if (!req.body) throw new ValidationError("Kein Inhalt.");
    const q = new URL(req.url).searchParams;
    const opt = (k: string) => q.get(k)?.trim() || undefined;
    const result = await importRepoZip(
      actor,
      {
        repoId: opt("repoId"),
        projectId: opt("projectId"),
        topicId: opt("topicId") ?? null,
        name: opt("name"),
        slug: opt("slug"),
        fileName: q.get("fileName") ?? "",
        message: opt("message"),
      },
      req.body,
    );
    // Was ist angekommen? Ordner und (bei abapGit) Pakete/Objekte des neuen Stands.
    const summary = await getRepoContentSummary(actor, result.repo.id, result.commit).catch(() => null);
    return Response.json(
      {
        repoId: result.repo.id,
        href: repoHref({ projectSlug: result.repo.projectSlug, topicSlug: result.repo.topicSlug }, result.repo.slug),
        commit: result.commit,
        changed: result.changed,
        created: result.created,
        files: result.files,
        folders: summary?.folders ?? null,
        abap: summary?.abap ?? null,
        strippedRoot: result.strippedRoot,
      },
      { status: result.created ? 201 : 200 },
    );
  } catch (err) {
    return apiError(err);
  }
}
