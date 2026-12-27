/**
 * ABAP-Ansicht (abapGit): Paketbaum eines Repos.
 */
import Link from "next/link";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { HelpLink } from "@/components/HelpLink";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { ChevronIcon } from "@/components/shell/icons";
import { Badge } from "@/components/ui/badge";
import { RowList } from "@/components/ui/rows";
import { getAbapOverview, type AbapOverviewPackage } from "@/lib/git/abap/service";
import { folderLogicLabel, packageAnchor } from "@/lib/git/abap/packages";
import { repoAbapHref, repoCommitHref } from "@/lib/git/links";
import { listRepoRefs, type RepoDetail } from "@/lib/git/service";

import { AbapTreeFilter } from "./client";
import { loadRepoHere, orNotFound, RepoHeader, shortOid } from "./repo-parts";

/** Hinweis zur Art eines Paketnamens (siehe lib/git/abap/packages.ts). */
function PackageNameHint({ kind }: { kind: AbapOverviewPackage["nameKind"] }) {
  if (kind === "exact") return null;
  const text =
    kind === "relative"
      ? { label: "relativ", title: "Der Name des Wurzelpakets steht nicht im Repo — „…“ steht für ihn." }
      : kind === "root"
        ? { label: "Startordner", title: "Der Name des Wurzelpakets steht nicht im Repo; er entsteht erst beim Verknüpfen im SAP-System." }
        : { label: "aus Ordner abgeleitet", title: "Für diesen Ordner lässt sich kein Paketname sicher ableiten." };
  return (
    <Badge tone="outline" size="sm" title={text.title} data-testid="abap-package-hint">
      {text.label}
    </Badge>
  );
}

function AbapPackageNodeView({
  ctx,
  repo,
  refParam,
  pkg,
  byFolder,
  openFolders,
}: {
  ctx: ContentCtx;
  repo: RepoDetail;
  refParam: string | null;
  pkg: AbapOverviewPackage;
  byFolder: Map<string, AbapOverviewPackage>;
  openFolders: Set<string>;
}) {
  const open = pkg.depth === 0 || openFolders.has(pkg.folder);
  // Einrückung begrenzen: am Handy ab Ebene 4 nur noch minimal, damit nichts überbreit wird.
  const indent = pkg.depth >= 8 ? "pl-1" : pkg.depth >= 3 ? "pl-1 sm:pl-4" : "pl-2 sm:pl-4";
  const children = pkg.children.map((c) => byFolder.get(c)).filter((c): c is AbapOverviewPackage => Boolean(c));
  return (
    <details
      id={packageAnchor(pkg.folder)}
      open={open}
      className="min-w-0 scroll-mt-20"
      data-abap-pkg
      data-default-open={pkg.depth === 0 || openFolders.has(pkg.folder) ? "1" : "0"}
      data-pkg-text={`${pkg.name} ${pkg.folder} ${pkg.description ?? ""}`.toLowerCase()}
      data-testid="abap-package"
      data-folder={pkg.folder}
    >
      <summary className="flex min-w-0 cursor-pointer list-none flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md px-2 py-1.5 hover:bg-bg [&::-webkit-details-marker]:hidden">
        {/* Eigener Pfeil: die Zusammenfassung ist flex, der Standard-Marker fehlt dann. Gilt nur für dieses <details>. */}
        <span aria-hidden="true" className="inline-block w-3 shrink-0 text-xs text-muted transition-transform [details[open]>summary>&]:rotate-90">
          <ChevronIcon size={12} />
        </span>
        <span className="min-w-0 font-mono text-sm font-semibold [overflow-wrap:anywhere]" data-testid="abap-package-name">
          {pkg.name}
        </span>
        <PackageNameHint kind={pkg.nameKind} />
        {pkg.description && <span className="min-w-0 text-sm text-muted [overflow-wrap:anywhere]">{pkg.description}</span>}
        <span className="ml-auto whitespace-nowrap text-xs text-muted" data-testid="abap-package-count" data-direct={pkg.direct} data-total={pkg.total}>
          {pkg.children.length > 0 ? `${pkg.direct} direkt · ${pkg.total} gesamt` : `${pkg.direct} Objekt${pkg.direct === 1 ? "" : "e"}`}
        </span>
      </summary>
      <div className={`ml-2 flex min-w-0 flex-col gap-2 border-l border-line pb-1 ${indent}`}>
        {pkg.nameKind !== "folder" && pkg.folder && <p className="break-all pt-1 font-mono text-xs text-muted">/{pkg.folder}/</p>}
        {pkg.groups.map((group) => (
          <div key={group.type} data-abap-group>
            <h4 className="mb-1 mt-1 text-xs font-semibold uppercase tracking-wide text-muted">
              {group.label} ({group.objects.length})
            </h4>
            <RowList className="text-sm">
              {group.objects.map((o) => (
                <li key={o.key} className="flex flex-col gap-x-3 gap-y-0.5 px-3 py-1.5 sm:flex-row sm:items-baseline" data-abap-obj data-filter-text={`${o.name} ${o.description ?? ""}`.toLowerCase()} data-testid="abap-object">
                  <Link href={repoAbapHref(ctx.place, repo.slug, refParam, o.key)} className="link min-w-0 font-mono font-medium [overflow-wrap:anywhere]">
                    {o.name}
                  </Link>
                  {o.description && <span className="min-w-0 text-muted [overflow-wrap:anywhere] sm:flex-1">{o.description}</span>}
                </li>
              ))}
            </RowList>
          </div>
        ))}
        {children.map((c) => (
          <AbapPackageNodeView key={c.folder} ctx={ctx} repo={repo} refParam={refParam} pkg={c} byFolder={byFolder} openFolders={openFolders} />
        ))}
      </div>
    </details>
  );
}

export async function RepoAbapPage({ ctx, slug, gitRef, pkg }: { ctx: ContentCtx; slug: string; gitRef?: string; pkg?: string }) {
  const repo = await loadRepoHere(ctx, slug);
  const refs = await listRepoRefs(ctx.actor, repo.id);
  const refParam = gitRef || null;
  const overview = await orNotFound(getAbapOverview(ctx.actor, repo.id, refParam));
  const packages = overview?.packages ?? [];
  const byFolder = new Map(packages.map((p) => [p.folder, p]));
  // `?paket=<ordner>`: Pfad bis zu diesem Paket aufklappen.
  const openFolders = new Set<string>();
  const target = pkg === "/" ? "" : (pkg ?? null);
  for (let p = target !== null ? byFolder.get(target) : undefined; p; p = p.parent === null ? undefined : byFolder.get(p.parent)) openFolders.add(p.folder);
  const roots = packages.filter((p) => p.parent === null);
  const settings = overview?.settings ?? null;
  const hasRelative = packages.some((p) => p.nameKind === "relative" || p.nameKind === "root");
  return (
    <section className="flex flex-col gap-4">
      <RepoHeader
        ctx={ctx}
        repo={repo}
        active="abap"
        refs={refs}
        refName={overview?.ref ?? null}
        refHref={(r) => repoAbapHref(ctx.place, repo.slug, r === repo.defaultBranch ? null : r)}
        abap
      />
      {!overview || overview.objectCount === 0 ? (
        <p className="muted" data-testid="abap-empty">
          Keine ABAP-Objekte im abapGit-Format gefunden.
        </p>
      ) : (
        <>
          <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs" data-testid="abap-settings">
            {settings ? (
              <>
                <div className="flex gap-1">
                  <dt className="text-muted">Startordner</dt>
                  <dd className="font-mono" data-testid="abap-setting-start">/{settings.startingFolder ? `${settings.startingFolder}/` : ""}</dd>
                </div>
                <div className="flex gap-1">
                  <dt className="text-muted">Ordnerlogik</dt>
                  <dd data-testid="abap-setting-logic" title={folderLogicLabel(settings.folderLogic)}>
                    {settings.folderLogic}
                  </dd>
                </div>
                {settings.masterLanguage && (
                  <div className="flex gap-1">
                    <dt className="text-muted">Hauptsprache</dt>
                    <dd data-testid="abap-setting-language">{settings.masterLanguage}</dd>
                  </div>
                )}
                {settings.i18nLanguages.length > 0 && (
                  <div className="flex gap-1">
                    <dt className="text-muted">Übersetzungen</dt>
                    <dd>{settings.i18nLanguages.join(", ")}</dd>
                  </div>
                )}
              </>
            ) : (
              <div className="flex gap-1">
                <dt className="text-muted">Pakete</dt>
                <dd>{overview.hasDotAbapgit ? ".abapgit.xml nicht lesbar — Ordner werden angezeigt" : "ohne .abapgit.xml — Ordner werden angezeigt"}</dd>
              </div>
            )}
          </dl>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted">
              {overview.objectCount} Objekt{overview.objectCount === 1 ? "" : "e"} in {packages.length} Paket{packages.length === 1 ? "" : "en"} · Stand{" "}
              <Link href={repoCommitHref(ctx.place, repo.slug, overview.commit)} className="link font-mono">
                {shortOid(overview.commit)}
              </Link>
              {overview.truncated ? " · sehr großes Repo, nicht alle Beschreibungen geladen" : ""}
            </p>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <AbapTreeFilter targetId="abap-objects" />
              <HelpLink to="abap" compact />
            </div>
          </div>
          {hasRelative && (
            <p className="text-xs text-muted" data-testid="abap-root-hint">
              Der Name des Wurzelpakets steht nicht im Repo (er entsteht erst beim Verknüpfen im SAP-System).
              {packages.some((p) => p.nameKind === "relative") ? " „…“ steht für ihn; die Namen der Unterpakete sind nach der Ordnerlogik daraus abgeleitet." : ""}
            </p>
          )}
          <div id="abap-objects" className="card flex min-w-0 flex-col gap-1 p-2 sm:p-3" data-testid="abap-objects">
            {roots.map((r) => (
              <AbapPackageNodeView key={r.folder} ctx={ctx} repo={repo} refParam={refParam} pkg={r} byFolder={byFolder} openFolders={openFolders} />
            ))}
            <p className="muted px-2" data-filter-empty hidden>
              Kein Paket und kein Objekt passt zum Filter.
            </p>
          </div>
        </>
      )}
      <LiveRefresh types={["git.pushed", "git.synced"]} ids={[repo.id]} />
    </section>
  );
}
