/**
 * Gemeinsames der Repo-Seiten (repo-*-page.tsx in diesem Ordner): Laden mit
 * 404, Adressen, Kopf mit Reitern, Pfadleiste. Rechte prüfen die Dienste
 * (lib/git/service.ts); was nicht an diesen Ort gehört, ist 404.
 */
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import type { UrlResolver } from "@/components/content/markdown";
import { samePlace } from "@/components/content/not-found";
import { Badge } from "@/components/ui/badge";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { isAbapRepo } from "@/lib/git/abap/service";
import { repoAbapHref, repoFileHref, repoHref, repoLogHref, repoRawHref, reposHref, repoSettingsHref, repoTreeHref } from "@/lib/git/links";
import { getRepoBySlug, type RefsResult, type RepoDetail, type RepoSummary } from "@/lib/git/service";
import { dirOf, rasterTypeByName, resolveRepoUrl } from "@/lib/git/markdown-links";

import { RefSelect } from "./client";

/**
 * Dienstaufruf für Seiten: nicht gefunden oder ungültige Adresse (Ref, Pfad) → 404.
 *
 * Bewusst nicht `orNotFound` aus components/content/not-found.ts: Dort wird
 * nur NotFoundError zur 404-Seite. Hier stehen Ref, Pfad und Commit-Id in der
 * Adresse, und lib/git/validate.ts lehnt ungültige mit ValidationError ab —
 * ohne diesen Zweig zeigte eine vertippte Adresse die Fehlerseite statt 404.
 */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ValidationError) notFound();
    throw err;
  }
}

export function placeOf(ctx: ContentCtx) {
  return { projectId: ctx.project.id, topicId: ctx.topic?.id ?? null };
}

/** Öffentliche Basisadresse für die Clone-URL (AUTH_URL, sonst aus der Anfrage). */
export async function publicBase(): Promise<string> {
  const env = process.env.AUTH_URL;
  if (env) return env.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}`;
}

export async function loadRepoHere(ctx: ContentCtx, slug: string): Promise<RepoDetail> {
  const repo = await orNotFound(getRepoBySlug(ctx.actor, ctx.project.id, decodeURIComponent(slug)));
  if (!samePlace(repo, placeOf(ctx))) notFound();
  return repo;
}

/**
 * Relative Links und Bilder in Markdown-Dateien des Repos auflösen
 * (lib/git/markdown-links.ts): Links auf die Datei- bzw. Ordneransicht im
 * selben Ref, Bilder (nur Rasterformate) auf den Rohinhalt des Commits mit
 * `anzeige=1`. Abgelehntes verschwindet (Link → Text, Bild → Alternativtext).
 */
export function repoUrlResolver(ctx: ContentCtx, repo: RepoDetail, refParam: string | null, commit: string, markdownPath: string): UrlResolver {
  const base = dirOf(markdownPath);
  return (url, kind) => {
    const r = resolveRepoUrl(url, base);
    if (r.type === "keep") return url;
    if (r.type === "invalid") return null;
    if (kind === "image") {
      if (r.directory || !rasterTypeByName(r.path)) return null;
      return `${repoRawHref(repo.id, commit, r.path)}&anzeige=1`;
    }
    const href = r.directory ? repoTreeHref(ctx.place, repo.slug, refParam, r.path) : repoFileHref(ctx.place, repo.slug, refParam, r.path);
    return r.hash ? `${href}#${encodeURIComponent(r.hash)}` : href;
  };
}

export function decodePath(parts: string[] | undefined): string {
  return (parts ?? []).map((p) => decodeURIComponent(p)).join("/");
}

export function KindBadge({ kind }: { kind: RepoSummary["kind"] }) {
  return (
    <Badge tone="outline" data-testid="repo-kind">
      {kind === "HOSTED" ? "Eigenes Repo" : "Spiegel"}
    </Badge>
  );
}

export function shortOid(oid: string) {
  return oid.slice(0, 8);
}

export function Crumbs({ ctx, repo, refName, path, fileLast }: { ctx: ContentCtx; repo: RepoDetail; refName: string | null; path: string; fileLast?: boolean }) {
  const parts = path ? path.split("/") : [];
  return (
    <nav className="flex flex-wrap items-center gap-1 font-mono text-sm" aria-label="Pfad" data-testid="repo-crumbs">
      <Link href={repoTreeHref(ctx.place, repo.slug, refName, "")} className="link">
        {repo.slug}
      </Link>
      {parts.map((p, i) => {
        const sub = parts.slice(0, i + 1).join("/");
        const last = i === parts.length - 1;
        return (
          <span key={sub} className="flex items-center gap-1">
            <span className="text-muted">/</span>
            {last && fileLast ? <span>{p}</span> : <Link href={repoTreeHref(ctx.place, repo.slug, refName, sub)} className="link">{p}</Link>}
          </span>
        );
      })}
    </nav>
  );
}

type View = "dateien" | "abap" | "verlauf" | "einstellungen" | "commit";

/** abapGit-Repo? (Reiter „ABAP-Objekte“) — Fehler beim Erkennen blenden den Reiter nur aus. */
export async function abapFor(ctx: ContentCtx, repo: RepoDetail, commit: string | null | undefined): Promise<boolean> {
  if (!commit) return false;
  return isAbapRepo(ctx.actor, repo.id, commit).catch(() => false);
}

export async function RepoHeader({ ctx, repo, active, refs, refName, refHref, abap }: {
  ctx: ContentCtx;
  repo: RepoDetail;
  active: View;
  refs?: RefsResult;
  refName?: string | null;
  /** Adresse derselben Ansicht für einen anderen Ref. */
  refHref?: (ref: string) => string;
  /** Reiter „ABAP-Objekte“ zeigen. */
  abap?: boolean;
}) {
  const base = repoHref(ctx.place, repo.slug);
  const otherRef = refName && refName !== repo.defaultBranch ? refName : null;
  const tabs: Array<{ key: View; label: string; href: string }> = [{ key: "dateien", label: "Dateien", href: base }];
  if (abap) tabs.push({ key: "abap", label: "ABAP-Objekte", href: repoAbapHref(ctx.place, repo.slug, otherRef) });
  tabs.push({ key: "verlauf", label: "Verlauf", href: repoLogHref(ctx.place, repo.slug, otherRef) });
  // Wer nur lesen darf, sieht unter derselben Adresse nur den Abschnitt „Zugriffstokens“ (Lese-Tokens ab VIEWER).
  tabs.push({ key: "einstellungen", label: repo.canEdit ? "Einstellungen" : "Zugriffstokens", href: repoSettingsHref(ctx.place, repo.slug) });
  const hrefs: Record<string, string> = {};
  if (refs && refHref) for (const r of [...refs.branches, ...refs.tags]) hrefs[r.name] = refHref(r.name);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-sm">
          <Link href={reposHref(ctx.place)} className="link">
            ← Repos
          </Link>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 text-xl font-semibold [overflow-wrap:anywhere]" data-testid="repo-title">
            {repo.name}
          </h2>
          <KindBadge kind={repo.kind} />
        </div>
        {repo.description && <p className="text-sm text-muted">{repo.description}</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line">
        <nav className="flex min-w-0 max-w-full gap-1 overflow-x-auto overflow-y-hidden whitespace-nowrap text-sm" aria-label="Repo-Ansichten">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={t.href}
              aria-current={t.key === active ? "page" : undefined}
              className="-mb-px shrink-0 border-b-2 border-transparent px-3 py-2 hover:text-ink aria-[current=page]:border-accent-600 aria-[current=page]:font-medium"
            >
              {t.label}
            </Link>
          ))}
        </nav>
        {refs && refName && refHref && !refs.empty && (
          <RefSelect current={refName} branches={refs.branches.map((b) => b.name)} tags={refs.tags.map((t) => t.name)} hrefs={hrefs} />
        )}
      </div>
    </div>
  );
}
