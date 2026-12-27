/**
 * Dateien eines Repos: Übersicht (= Wurzel) und Ordner.
 */
import Link from "next/link";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { syncMirrorAction } from "@/app/(app)/projekte/repo-actions";
import { ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/content/auto-refresh";
import { IndexHint } from "@/components/content/more-menu";
import { serverCodeRenderer } from "@/components/content/code-block-server";
import { Markdown } from "@/components/content/markdown";
import { formatDateTime } from "@/components/labels";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { RowList } from "@/components/ui/rows";
import { formatBytes } from "@/lib/format-bytes";
import { getRepoContentSummary } from "@/lib/git/abap/service";
import { repoAbapHref, repoCommitHref, repoFileHref, repoSettingsHref, repoTreeHref } from "@/lib/git/links";
import { findReadme, getRepoFile, getRepoLog, getRepoTree, listRepoRefs, type RepoDetail, type RepoSummary } from "@/lib/git/service";
import { getPushTarget } from "@/lib/git/push-mirror-service";
import { getIndexStatuses } from "@/lib/rag/indexing";

import { CopyField } from "./client";
import { PushTargetStatus } from "./push-target";
import { abapFor, Crumbs, decodePath, loadRepoHere, orNotFound, publicBase, RepoHeader, repoUrlResolver, shortOid } from "./repo-parts";

async function CloneBox({ ctx, repo }: { ctx: ContentCtx; repo: RepoSummary }) {
  const url = `${await publicBase()}${repo.gitPath}`;
  return (
    <div className="flex flex-col gap-1">
      <CopyField value={url} label="Clone-URL" testId="clone-url" />
      <p className="text-xs text-muted">
        Anmeldung: Benutzername beliebig, <strong>Passwort = API-Key</strong> (
        <Link href="/einstellungen/api-keys" className="link">
          Einstellungen → API-Keys
        </Link>
        ; Lesen genügt für clone/fetch, Push braucht Schreiben) oder ein{" "}
        <Link href={`${repoSettingsHref(ctx.place, repo.slug)}#zugriffstokens`} className="link" data-testid="repo-token-link">
          Zugriffstoken nur für dieses Repo
        </Link>
        {repo.kind === "MIRROR" ? ". Spiegel sind schreibgeschützt." : "."}
      </p>
    </div>
  );
}

function MirrorStatus({ repo }: { repo: RepoDetail | RepoSummary }) {
  if (repo.kind !== "MIRROR") return null;
  const busy = repo.sync?.state === "running" || repo.sync?.state === "queued";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="mirror-status" data-state={repo.sync?.state ?? "idle"}>
      <span className="text-muted">Quelle:</span>
      <span className="break-all font-mono text-xs">{repo.remoteUrl}</span>
      <span className="text-muted">·</span>
      <span>
        {busy ? (repo.sync?.state === "running" ? "wird abgeholt …" : "Abruf eingestellt …") : `zuletzt abgeholt ${formatDateTime(repo.lastSyncedAt)}`}
      </span>
      {repo.lastSyncError && (
        <span className="text-danger" role="status" data-testid="mirror-error">
          Fehler: {repo.lastSyncError}
        </span>
      )}
    </div>
  );
}

function EmptyRepoHelp({ url, repo }: { url: string; repo: RepoDetail }) {
  if (repo.kind === "MIRROR") {
    return (
      <div className="card" data-testid="repo-empty">
        <p>Der Spiegel enthält noch nichts — der erste Abruf läuft oder ist fehlgeschlagen.</p>
      </div>
    );
  }
  const branch = repo.defaultBranch;
  return (
    <div className="card flex flex-col gap-2" data-testid="repo-empty">
      <h3 className="font-semibold">Leeres Repo</h3>
      <p className="text-sm">Ein vorhandenes Projekt hochladen:</p>
      <pre className="overflow-x-auto rounded-md border border-line bg-bg p-3 text-xs">
        {`git remote add origin ${url}\ngit push -u origin ${branch}`}
      </pre>
      <p className="text-sm">Oder neu beginnen:</p>
      <pre className="overflow-x-auto rounded-md border border-line bg-bg p-3 text-xs">
        {`git clone ${url}\ncd ${repo.slug}\n# Dateien anlegen\ngit add .\ngit commit -m "Erster Commit"\ngit push -u origin ${branch}`}
      </pre>
      <p className="text-xs text-muted">Bei der Passwortabfrage einen API-Key mit Schreibrecht für dieses Projekt bzw. Topic oder ein Zugriffstoken dieses Repos mit Recht „Schreiben“ eingeben.</p>
    </div>
  );
}

/**
 * Zusammenfassung nach einem ZIP-Import (`?importiert=<commit>`): Was steckt
 * im übernommenen Stand? Gezählt wird serverseitig am Commit selbst — die
 * Adresse trägt nur die Commit-Id, keine Zahlen.
 */
async function ImportSummary({ ctx, repo, commit }: { ctx: ContentCtx; repo: RepoDetail; commit: string }) {
  const summary = await getRepoContentSummary(ctx.actor, repo.id, commit).catch(() => null);
  if (!summary) return null;
  const plural = (n: number, one: string, many: string) => `${n.toLocaleString("de-DE")} ${n === 1 ? one : many}`;
  return (
    <div className="card flex flex-col gap-1 text-sm" role="status" data-testid="import-summary">
      <p>
        <strong>ZIP importiert:</strong> {plural(summary.files, "Datei", "Dateien")} in {plural(summary.folders, "Ordner", "Ordnern")} übernommen
        {summary.folders > 0 ? ` (bis ${plural(summary.maxDepth, "Ebene", "Ebenen")} tief)` : ""}
        {summary.abap ? ` · abapGit: ${plural(summary.abap.packages, "Paket", "Pakete")}, ${plural(summary.abap.objects, "Objekt", "Objekte")}` : ""}.
      </p>
      <p className="text-xs text-muted">
        Das ist genau der Inhalt des ZIP. Fehlt etwas, war es nicht im ZIP enthalten.
        {summary.abap && (
          <>
            {" "}
            <Link href={repoAbapHref(ctx.place, repo.slug, null)} className="link">
              Zum Paketbaum
            </Link>
          </>
        )}
      </p>
    </div>
  );
}

export async function RepoTreePage({ ctx, slug, path: rawPath, gitRef, imported }: { ctx: ContentCtx; slug: string; path?: string[]; gitRef?: string; imported?: string }) {
  const repo = await loadRepoHere(ctx, slug);
  const path = decodePath(rawPath);
  const refs = await listRepoRefs(ctx.actor, repo.id);
  const tree = await orNotFound(getRepoTree(ctx.actor, repo.id, { ref: gitRef || null, path }));
  const url = `${await publicBase()}${repo.gitPath}`;
  const status = (await getIndexStatuses("REPO", [repo.id])).get(repo.id)!;
  const refParam = gitRef || null;
  const readme = tree ? findReadme(tree.entries) : null;
  const readmeFile = readme && tree ? await getRepoFile(ctx.actor, repo.id, { ref: tree.commit, path: readme.path, maxBytes: 512 * 1024 }).catch(() => null) : null;
  const lastCommit = tree ? (await getRepoLog(ctx.actor, repo.id, { ref: tree.commit, path: path || null, limit: 1 }))?.commits[0] : undefined;
  const syncing = repo.sync?.state === "running" || repo.sync?.state === "queued";
  const abap = await abapFor(ctx, repo, tree?.commit);
  const pushInfo = repo.kind === "HOSTED" && repo.pushTarget ? await getPushTarget(ctx.actor, repo.id) : null;

  return (
    <section className="flex flex-col gap-4">
      <RepoHeader
        ctx={ctx}
        repo={repo}
        active="dateien"
        refs={refs}
        refName={tree?.ref ?? null}
        refHref={(r) => repoTreeHref(ctx.place, repo.slug, r === repo.defaultBranch ? null : r, path)}
        abap={abap}
      />
      {imported && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(imported) && !path && <ImportSummary ctx={ctx} repo={repo} commit={imported} />}
      <CloneBox ctx={ctx} repo={repo} />
      <MirrorStatus repo={repo} />
      {pushInfo && <PushTargetStatus repoId={repo.id} info={pushInfo} />}
      {repo.kind === "MIRROR" && repo.canEdit && (
        <ActionForm action={syncMirrorAction.bind(null, repo.id)} submitLabel="Jetzt abholen" submitClassName="btn" className="inline-flex">
          {null}
        </ActionForm>
      )}
      {/* Suchindex steht in den Einstellungen; hier nur ein Hinweis, solange
          er wartet oder fehlgeschlagen ist (wie bei Notiz und Datei). */}
      {(status.state === "PENDING" || status.state === "FAILED") && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span aria-hidden="true">Suchindex</span>
          <IndexHint status={status} />
          {repo.canEdit && (
            <Link href={repoSettingsHref(ctx.place, repo.slug)} className="link">
              Einstellungen
            </Link>
          )}
        </p>
      )}
      <AutoRefresh active={status.state === "PENDING"} />
      {!tree ? (
        <EmptyRepoHelp url={url} repo={repo} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Crumbs ctx={ctx} repo={repo} refName={refParam} path={path} />
            {lastCommit && (
              <p className="text-xs text-muted" data-testid="last-commit">
                <Link href={repoCommitHref(ctx.place, repo.slug, lastCommit.oid)} className="link font-mono">
                  {shortOid(lastCommit.oid)}
                </Link>{" "}
                {lastCommit.subject} · {lastCommit.authorName} · {formatDateTime(lastCommit.authorDate)}
              </p>
            )}
          </div>
          <RowList className="text-sm" testId="tree">
            {path && (
              <li className="px-4 py-2">
                <Link href={repoTreeHref(ctx.place, repo.slug, refParam, path.split("/").slice(0, -1).join("/"))} className="link">
                  ..
                </Link>
              </li>
            )}
            {tree.entries.map((e) => (
              <li key={e.path} className="flex items-center gap-3 px-4 py-2" data-testid="tree-entry" data-type={e.type}>
                <span className="w-12 shrink-0 text-xs text-muted">{e.type === "tree" ? "Ordner" : e.type === "commit" ? "Modul" : "Datei"}</span>
                {e.type === "tree" ? (
                  <Link href={repoTreeHref(ctx.place, repo.slug, refParam, e.path)} className="link min-w-0 flex-1 truncate font-medium">
                    {e.name}/
                  </Link>
                ) : e.type === "blob" ? (
                  <Link href={repoFileHref(ctx.place, repo.slug, refParam, e.path)} className="link min-w-0 flex-1 truncate">
                    {e.name}
                  </Link>
                ) : (
                  <span className="min-w-0 flex-1 truncate text-muted">{e.name}</span>
                )}
                {e.size !== null && <span className="text-xs text-muted">{formatBytes(e.size)}</span>}
              </li>
            ))}
          </RowList>
          {readme && readmeFile?.text != null && (
            <article className="card" data-testid="readme">
              <h3 className="mb-3 font-mono text-sm text-muted">{readme.name}</h3>
              {/\.(md|markdown)$/i.test(readme.name) || !readme.name.includes(".") ? (
                <Markdown diagrams renderCode={serverCodeRenderer} resolveUrl={repoUrlResolver(ctx, repo, refParam, tree.commit, readme.path)}>{readmeFile.text}</Markdown>
              ) : (
                <pre className="whitespace-pre-wrap text-sm">{readmeFile.text}</pre>
              )}
            </article>
          )}
        </>
      )}
      <AutoRefresh active={syncing || pushInfo?.target?.state === "running"} intervalMs={3000} />
      <LiveRefresh types={["git.pushed", "git.synced", "git.push-target"]} ids={[repo.id]} />
    </section>
  );
}
