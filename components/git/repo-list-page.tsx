/**
 * Repo-Liste eines Projekts bzw. Topics, mit Anlegen und ZIP-Import.
 */
import Link from "next/link";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { createRepoAction } from "@/app/(app)/projekte/repo-actions";
import { TopicContentsHint } from "@/components/content/topic-contents";
import { HelpLink } from "@/components/HelpLink";
import { SectionHeader } from "@/components/ui/section-header";
import { countInTopics } from "@/lib/content/topic-counts";
import { AutoRefresh } from "@/components/content/auto-refresh";
import { IndexBadge } from "@/components/content/index-status";
import { placeOf } from "@/components/content/not-found";
import { formatDateTime } from "@/components/labels";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { RowList } from "@/components/ui/rows";
import { repoHref, reposHref } from "@/lib/git/links";
import { listRepos } from "@/lib/git/service";
import { ZIP_IMPORT_LIMITS } from "@/lib/git/zip-import";
import { getIndexStatuses } from "@/lib/rag/indexing";

import { CopyField, NewRepoForm, ZipImportForm } from "./client";
import { KindBadge, publicBase } from "./repo-parts";

export async function ReposListPage({ ctx }: { ctx: ContentCtx }) {
  const repos = await listRepos(ctx.actor, placeOf(ctx));
  const statuses = await getIndexStatuses(
    "REPO",
    repos.map((r) => r.id),
  );
  const base = await publicBase();
  const pending = repos.some((r) => r.sync?.state === "running" || r.sync?.state === "queued");
  const inTopics = ctx.topic ? null : await countInTopics(ctx.view, "repo");
  return (
    <section className="flex flex-col gap-4">
      <SectionHeader
        title="Repos"
        help="repos"
        create={
          ctx.canEdit
            ? {
                label: "+ Repo",
                testId: "new-repo",
                defaultOpen: repos.length === 0 && !inTopics?.total,
                panelClassName: "card mt-3",
                form: <NewRepoForm action={createRepoAction.bind(null, placeOf(ctx))} />,
              }
            : undefined
        }
      />
      {repos.length === 0 ? (
        <p className="muted" data-testid="repos-empty">
          Noch keine Repos{ctx.topic ? " in diesem Topic" : " direkt am Projekt"}.
        </p>
      ) : (
        <RowList testId="repo-list">
          {repos.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 px-4 py-3" data-testid={`repo-row-${r.slug}`}>
              <div className="flex flex-wrap items-center gap-2">
                <Link href={repoHref(ctx.place, r.slug)} className="link font-medium">
                  {r.name}
                </Link>
                <KindBadge kind={r.kind} />
                <IndexBadge status={statuses.get(r.id)!} quiet />
                <span className="text-xs text-muted">
                  {r.kind === "HOSTED"
                    ? `letzter Push ${formatDateTime(r.lastPushedAt)}`
                    : `zuletzt abgeholt ${formatDateTime(r.lastSyncedAt)}${r.lastSyncError ? " · Fehler beim Abholen" : ""}`}
                </span>
              </div>
              {r.description && <p className="text-sm text-muted">{r.description}</p>}
              <CopyField value={`${base}${r.gitPath}`} label={`Clone-URL ${r.name}`} />
            </li>
          ))}
        </RowList>
      )}
      <TopicContentsHint contents={inTopics} kind="repo" projectSlug={ctx.project.slug} href={reposHref} />
      <p className="text-xs text-muted">Clone-URLs: Benutzername beliebig, Passwort = API-Key (Einstellungen → API-Keys) oder ein Zugriffstoken des Repos (auf der Repo-Seite unter „Einstellungen“ bzw. „Zugriffstokens“).</p>
      {ctx.canEdit && (
        <details className="card" data-testid="zip-import">
          <summary className="cursor-pointer font-semibold">ZIP importieren</summary>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
            Ein ZIP (z. B. ein Export aus abapGit oder von GitHub) als neues Repo anlegen oder als neuen Stand in ein vorhandenes eigenes Repo übernehmen.
            <HelpLink to="zipImport" compact />
          </p>
          <div className="mt-3">
            <ZipImportForm
              projectId={ctx.project.id}
              topicId={ctx.topic?.id ?? null}
              repos={repos.filter((r) => r.kind === "HOSTED").map((r) => ({ id: r.id, name: r.name }))}
              maxBytes={ZIP_IMPORT_LIMITS.maxZipBytes}
            />
          </div>
        </details>
      )}
      <AutoRefresh active={pending} intervalMs={3000} />
      <LiveRefresh types={["git.pushed", "git.synced", "repo.moved"]} projectId={ctx.project.id} topicId={ctx.topic?.id ?? null} />
    </section>
  );
}
