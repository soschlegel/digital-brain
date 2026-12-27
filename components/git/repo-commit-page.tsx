/**
 * Ein Commit mit seinen Änderungen.
 */
import Link from "next/link";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { formatDateTime } from "@/components/labels";
import { repoCommitHref, repoTreeHref } from "@/lib/git/links";
import { getRepoCommit, repoCommitOrigins } from "@/lib/git/service";

import { DiffView } from "./code-view";
import { loadRepoHere, orNotFound, RepoHeader, shortOid } from "./repo-parts";

const STATUS_LABEL: Record<string, string> = { A: "neu", M: "geändert", D: "gelöscht", R: "umbenannt", C: "kopiert", T: "Typ geändert" };

export async function RepoCommitPage({ ctx, slug, sha }: { ctx: ContentCtx; slug: string; sha: string }) {
  const repo = await loadRepoHere(ctx, slug);
  const { commit, diff } = await orNotFound(getRepoCommit(ctx.actor, repo.id, sha));
  const patchByPath = new Map(diff.patches.map((p) => [p.path, p]));
  const viaKey = (await repoCommitOrigins(ctx.actor, repo.id, [commit.oid])).get(commit.oid);
  return (
    <section className="flex flex-col gap-4">
      <RepoHeader ctx={ctx} repo={repo} active="commit" />
      <div className="card flex flex-col gap-2">
        <h3 className="text-lg font-semibold" data-testid="commit-subject">
          {commit.subject || "(ohne Nachricht)"}
        </h3>
        {commit.body && <pre className="whitespace-pre-wrap text-sm">{commit.body}</pre>}
        <p className="text-xs text-muted">
          {commit.authorName} &lt;{commit.authorEmail}&gt; · {formatDateTime(commit.authorDate)}
          {commit.committerName !== commit.authorName ? ` · eingetragen von ${commit.committerName}` : ""}
          {viaKey && <span data-testid="commit-via-key"> · über API-Key „{viaKey.keyName}“</span>}
        </p>
        <p className="font-mono text-xs text-muted">
          {commit.oid}
          {commit.parents.map((p) => (
            <span key={p}>
              {" "}
              · Eltern{" "}
              <Link href={repoCommitHref(ctx.place, repo.slug, p)} className="link">
                {shortOid(p)}
              </Link>
            </span>
          ))}
          {" · "}
          <Link href={repoTreeHref(ctx.place, repo.slug, commit.oid, "")} className="link">
            Dateien zu diesem Stand
          </Link>
        </p>
      </div>
      <p className="text-sm text-muted">
        {diff.files.length} Datei{diff.files.length === 1 ? "" : "en"} geändert
        {diff.truncated ? " — Diff gekürzt (zu groß)." : "."}
      </p>
      <div className="flex flex-col gap-3" data-testid="commit-files">
        {diff.files.map((f) => {
          const patch = patchByPath.get(f.path);
          return (
            <details key={`${f.oldPath ?? ""}:${f.path}`} className="rounded-lg border border-line bg-surface" open={diff.files.length <= 20}>
              <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <span className="text-xs text-muted">{STATUS_LABEL[f.status] ?? f.status}</span>
                <span className="font-mono">{f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}</span>
                {f.binary ? (
                  <span className="text-xs text-muted">binär</span>
                ) : (
                  <span className="text-xs">
                    <span className="text-green-700 dark:text-green-400">+{f.additions ?? 0}</span>{" "}
                    <span className="text-danger">−{f.deletions ?? 0}</span>
                  </span>
                )}
              </summary>
              <div className="border-t border-line">
                {f.binary ? (
                  <p className="px-3 py-2 text-sm text-muted">Binärdatei.</p>
                ) : patch ? (
                  <DiffView patch={patch.patch} />
                ) : (
                  <p className="px-3 py-2 text-sm text-muted">Diff nicht angezeigt (gekürzt).</p>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
