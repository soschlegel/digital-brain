/**
 * Verlauf eines Repos bzw. einer Datei.
 */
import Link from "next/link";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { formatDateTime } from "@/components/labels";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { RowList } from "@/components/ui/rows";
import { repoCommitHref, repoLogHref } from "@/lib/git/links";
import { getRepoLog, repoCommitOrigins, listRepoRefs } from "@/lib/git/service";

import { abapFor, loadRepoHere, orNotFound, RepoHeader, shortOid } from "./repo-parts";

export async function RepoLogPage({ ctx, slug, gitRef, path, page }: { ctx: ContentCtx; slug: string; gitRef?: string; path?: string; page?: string }) {
  const repo = await loadRepoHere(ctx, slug);
  const refs = await listRepoRefs(ctx.actor, repo.id);
  const pageNo = Math.max(1, Number(page) || 1);
  const result = await orNotFound(getRepoLog(ctx.actor, repo.id, { ref: gitRef || null, path: path || null, page: pageNo, limit: 30 }));
  const refParam = gitRef || null;
  const abap = await abapFor(ctx, repo, result?.commit);
  // Commits über einen API-Key (MCP commit_repo_files) — Herkunft aus dem AuditLog.
  const origins = result ? await repoCommitOrigins(ctx.actor, repo.id, result.commits.map((c) => c.oid)) : new Map<string, { keyName: string }>();
  return (
    <section className="flex flex-col gap-4">
      <RepoHeader
        ctx={ctx}
        repo={repo}
        active="verlauf"
        refs={refs}
        refName={result?.ref ?? null}
        refHref={(r) => repoLogHref(ctx.place, repo.slug, r === repo.defaultBranch ? null : r, path)}
        abap={abap}
      />
      {path && (
        <p className="text-sm">
          Nur Änderungen an <span className="font-mono">{path}</span> ·{" "}
          <Link href={repoLogHref(ctx.place, repo.slug, refParam)} className="link">
            ganzer Verlauf
          </Link>
        </p>
      )}
      {!result || result.commits.length === 0 ? (
        <p className="muted">Keine Commits.</p>
      ) : (
        <RowList ordered className="text-sm" testId="commit-list">
          {result.commits.map((c) => (
            <li key={c.oid} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2" data-testid="commit-row">
              <Link href={repoCommitHref(ctx.place, repo.slug, c.oid)} className="link min-w-0 flex-1 truncate font-medium">
                {c.subject || "(ohne Nachricht)"}
              </Link>
              <span className="text-xs text-muted">
                {c.authorName} · {formatDateTime(c.authorDate)}
                {origins.has(c.oid) && <span data-testid="commit-via-key"> · über API-Key „{origins.get(c.oid)!.keyName}“</span>}
              </span>
              <span className="font-mono text-xs text-muted">{shortOid(c.oid)}</span>
            </li>
          ))}
        </RowList>
      )}
      {result && (result.page > 1 || result.hasMore) && (
        <div className="flex gap-2">
          {result.page > 1 && (
            <Link href={repoLogHref(ctx.place, repo.slug, refParam, path, result.page - 1)} className="btn">
              ← Neuere
            </Link>
          )}
          {result.hasMore && (
            <Link href={repoLogHref(ctx.place, repo.slug, refParam, path, result.page + 1)} className="btn">
              Ältere →
            </Link>
          )}
        </div>
      )}
      <LiveRefresh types={["git.pushed", "git.synced"]} ids={[repo.id]} />
    </section>
  );
}
