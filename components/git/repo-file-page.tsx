/**
 * Eine Datei eines Repos.
 */
import Link from "next/link";
import { redirect } from "next/navigation";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { serverCodeRenderer } from "@/components/content/code-block-server";
import { Markdown } from "@/components/content/markdown";
import { PdfViewer } from "@/components/content/pdf-viewer";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { NotFoundError } from "@/lib/errors";
import { formatBytes } from "@/lib/format-bytes";
import { repoFileHref, repoLogHref, repoRawHref, repoTreeHref } from "@/lib/git/links";
import { getRepoFile, getRepoTree, listRepoRefs } from "@/lib/git/service";

import { CodeView, parseLineRange } from "./code-view";
import { abapFor, Crumbs, decodePath, loadRepoHere, orNotFound, RepoHeader, repoUrlResolver } from "./repo-parts";

export async function RepoFilePage({
  ctx,
  slug,
  path: rawPath,
  gitRef,
  lines,
  view,
}: {
  ctx: ContentCtx;
  slug: string;
  path: string[];
  gitRef?: string;
  lines?: string;
  view?: string;
}) {
  const repo = await loadRepoHere(ctx, slug);
  const path = decodePath(rawPath);
  const refs = await listRepoRefs(ctx.actor, repo.id);
  const refParam = gitRef || null;
  const file = await orNotFound(
    getRepoFile(ctx.actor, repo.id, { ref: refParam, path }).catch(async (err) => {
      // Relativer Link auf einen Ordner (z. B. aus dem README) → Ordneransicht.
      if (err instanceof NotFoundError && path && (await getRepoTree(ctx.actor, repo.id, { ref: refParam, path }).catch(() => null))) {
        redirect(repoTreeHref(ctx.place, repo.slug, refParam, path));
      }
      throw err;
    }),
  );
  const name = path.slice(path.lastIndexOf("/") + 1);
  const isMarkdown = /\.(md|markdown|mdx)$/i.test(name);
  const showSource = !isMarkdown || view === "quelltext" || Boolean(lines);
  const range = parseLineRange(lines);
  const abap = await abapFor(ctx, repo, file.commit);
  return (
    <section className="flex flex-col gap-4">
      <RepoHeader
        ctx={ctx}
        repo={repo}
        active="dateien"
        refs={refs}
        refName={file.ref}
        refHref={(r) => repoFileHref(ctx.place, repo.slug, r === repo.defaultBranch ? null : r, path)}
        abap={abap}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Crumbs ctx={ctx} repo={repo} refName={refParam} path={path} fileLast />
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
          <span data-testid="file-size">{formatBytes(file.size)}</span>
          {isMarkdown && (
            <Link href={`${repoFileHref(ctx.place, repo.slug, refParam, path)}${showSource ? "" : `${refParam ? "&" : "?"}ansicht=quelltext`}`} className="link">
              {showSource ? "Darstellung" : "Quelltext"}
            </Link>
          )}
          <Link href={repoLogHref(ctx.place, repo.slug, refParam, path)} className="link">
            Verlauf der Datei
          </Link>
          <a href={repoRawHref(repo.id, file.commit, path)} className="link">
            Herunterladen
          </a>
        </div>
      </div>
      {file.binary && /\.pdf$/i.test(name) && file.size <= 50 * 1024 * 1024 ? (
        // PDF im Repo: Betrachter der App über den Rohinhalt (Anhang, Sandbox) —
        // pdf.js liest nur die Bytes, der Browser stellt nichts davon selbst dar.
        <PdfViewer src={repoRawHref(repo.id, file.commit, path)} fileName={name} size={file.size} downloadHref={repoRawHref(repo.id, file.commit, path)} testId="repo-pdf-viewer" />
      ) : file.binary ? (
        <p className="card muted" data-testid="file-binary">
          Binärdatei — keine Vorschau. Bitte herunterladen.
        </p>
      ) : (
        <>
          {file.truncated && <p className="text-sm text-muted">Datei ist groß — gezeigt wird nur der Anfang ({formatBytes(file.text?.length ?? 0)}).</p>}
          {showSource ? (
            <CodeView text={file.text ?? ""} fileName={name} highlight={range} />
          ) : (
            <article className="card" data-testid="file-markdown">
              <Markdown diagrams renderCode={serverCodeRenderer} resolveUrl={repoUrlResolver(ctx, repo, refParam, file.commit, file.path)}>{file.text ?? ""}</Markdown>
            </article>
          )}
        </>
      )}
      <LiveRefresh types={["git.pushed", "git.synced"]} ids={[repo.id]} />
    </section>
  );
}
