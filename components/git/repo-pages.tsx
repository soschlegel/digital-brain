/**
 * Seiteninhalte des Bereichs Repos — gemeinsam für Projekt- und Topic-Ebene
 * (die Routen unter app/ sind nur dünne Hüllen). Rechte prüfen die Dienste
 * (lib/git/service.ts); was nicht an diesen Ort gehört, ist 404.
 */
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import {
  createRepoAction,
  createRepoTokenAction,
  deleteEndedRepoTokensAction,
  deleteRepoAction,
  deleteRepoTokenAction,
  moveRepoAction,
  rebuildRepoIndexAction,
  revokeRepoTokenAction,
  syncMirrorAction,
  updateRepoAction,
} from "@/app/(app)/projekte/repo-actions";
import { ActionForm } from "@/components/action-form";
import { TopicContentsHint } from "@/components/content/topic-contents";
import { HelpLink } from "@/components/HelpLink";
import { SectionHeader } from "@/components/ui/section-header";
import { countInTopics } from "@/lib/content/topic-counts";
import { AutoRefresh } from "@/components/content/auto-refresh";
import { IndexBadge, IndexPanel } from "@/components/content/index-status";
import { IndexHint } from "@/components/content/more-menu";
import { MoveForm } from "@/components/content/move-form";
import { serverCodeRenderer } from "@/components/content/code-block-server";
import { Markdown, type UrlResolver } from "@/components/content/markdown";
import { samePlace } from "@/components/content/not-found";
import { PdfViewer } from "@/components/content/pdf-viewer";
import { formatDateTime } from "@/components/labels";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { hasMoveTarget } from "@/lib/content/move-text";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { formatBytes } from "@/lib/format-bytes";
import { getAbapObject, getAbapOverview, getRepoContentSummary, isAbapRepo, type AbapOverviewPackage } from "@/lib/git/abap/service";
import { folderLogicLabel, packageAnchor } from "@/lib/git/abap/packages";
import {
  repoAbapHref,
  repoAbapPackageHref,
  repoCommitHref,
  repoFileHref,
  repoHref,
  repoLogHref,
  repoRawHref,
  reposHref,
  repoSettingsHref,
  repoTreeHref,
} from "@/lib/git/links";
import {
  findReadme,
  getRepoBySlug,
  getRepoCommit,
  getRepoFile,
  getRepoLog,
  repoCommitOrigins,
  getRepoTree,
  listRepoRefs,
  listRepos,
  type RefsResult,
  type RepoDetail,
  type RepoSummary,
} from "@/lib/git/service";
import { dirOf, rasterTypeByName, resolveRepoUrl } from "@/lib/git/markdown-links";
import { ZIP_IMPORT_LIMITS } from "@/lib/git/zip-import";
import { getPushTarget } from "@/lib/git/push-mirror-service";
import { listRepoTokens } from "@/lib/git/repo-tokens";
import { getIndexStatuses } from "@/lib/rag/indexing";

import { AbapTreeFilter, CopyField, IntervalSelect, NewRepoForm, RefSelect, ZipImportForm } from "./client";
import { CodeView, DiffView, parseLineRange } from "./code-view";
import { PushTargetSettings, PushTargetStatus } from "./push-target";
import { NewRepoTokenForm } from "./repo-token-form";

// ---------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------

/** Dienstaufruf für Seiten: nicht gefunden oder ungültige Adresse (Ref, Pfad) → 404. */
async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ValidationError) notFound();
    throw err;
  }
}

function placeOf(ctx: ContentCtx) {
  return { projectId: ctx.project.id, topicId: ctx.topic?.id ?? null };
}

/** Öffentliche Basisadresse für die Clone-URL (AUTH_URL, sonst aus der Anfrage). */
async function publicBase(): Promise<string> {
  const env = process.env.AUTH_URL;
  if (env) return env.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}`;
}

async function loadRepoHere(ctx: ContentCtx, slug: string): Promise<RepoDetail> {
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
function repoUrlResolver(ctx: ContentCtx, repo: RepoDetail, refParam: string | null, commit: string, markdownPath: string): UrlResolver {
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

function decodePath(parts: string[] | undefined): string {
  return (parts ?? []).map((p) => decodeURIComponent(p)).join("/");
}

function KindBadge({ kind }: { kind: RepoSummary["kind"] }) {
  return (
    <span className="inline-flex items-center rounded-full border border-line px-2 py-0.5 text-xs text-muted" data-testid="repo-kind">
      {kind === "HOSTED" ? "Eigenes Repo" : "Spiegel"}
    </span>
  );
}

function shortOid(oid: string) {
  return oid.slice(0, 8);
}

function Crumbs({ ctx, repo, refName, path, fileLast }: { ctx: ContentCtx; repo: RepoDetail; refName: string | null; path: string; fileLast?: boolean }) {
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
async function abapFor(ctx: ContentCtx, repo: RepoDetail, commit: string | null | undefined): Promise<boolean> {
  if (!commit) return false;
  return isAbapRepo(ctx.actor, repo.id, commit).catch(() => false);
}

async function RepoHeader({ ctx, repo, active, refs, refName, refHref, abap }: {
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

const TOKEN_STATE_LABEL = { active: "aktiv", expired: "abgelaufen", revoked: "widerrufen" } as const;

/**
 * Abschnitt „Zugriffstokens“ (lib/git/repo-tokens.ts, Regel 9): Formular,
 * Liste mit Widerrufen (aktive) und Löschen (alle). Jeder mit Leserecht sieht ihn (Lese-Tokens ab
 * VIEWER); Verwalter des Orts sehen alle Tokens des Repos, sonst nur die
 * eigenen.
 */
async function RepoTokensSection({ ctx, repo, cloneUrl }: { ctx: ContentCtx; repo: RepoDetail; cloneUrl: string }) {
  const list = await listRepoTokens(ctx.actor, repo.id);
  // Nur Anzeige: was tatsächlich gelöscht wird, prüft deleteEndedRepoTokens beim Klick neu.
  const ended = list.tokens.filter((t) => t.state !== "active").length;
  return (
    <section className="card flex scroll-mt-4 flex-col gap-3" id="zugriffstokens" data-testid="repo-tokens">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Zugriffstokens</h3>
        <HelpLink to="repoTokens" compact />
      </div>
      <p className="muted text-sm">
        Für Git über HTTPS an genau diesem Repo — etwa für die Cloud-Sitzung eines KI-Assistenten, ohne einen API-Key herzugeben, der auch MCP darf. Ein Token
        darf nie mehr als du selbst und läuft von selbst ab.
      </p>
      {list.tokens.length === 0 ? (
        <p className="muted text-sm">{list.canManageAll ? "Noch keine Tokens für dieses Repo." : "Du hast noch keine Tokens für dieses Repo."}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line" data-testid="repo-token-list">
          {list.tokens.map((t) => (
            <li key={t.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-start" data-testid={`repo-token-${t.name}`} data-state={t.state}>
              <div className="min-w-0 sm:flex-1">
                <p className="font-medium [overflow-wrap:anywhere]">
                  {t.name} <code className="text-xs text-muted">{t.prefix}…</code>{" "}
                  <span className={t.state === "active" ? "text-xs text-muted" : "text-xs text-danger"} data-testid="repo-token-state">
                    {TOKEN_STATE_LABEL[t.state]}
                  </span>
                </p>
                <p className="flex flex-col text-xs text-muted sm:block">
                  <span>{t.access === "WRITE" ? "Lesen und Schreiben" : "Nur lesen"}</span>
                  {t.creator && (
                    <>
                      <span className="max-sm:hidden"> · </span>
                      <span data-testid="repo-token-creator">von {t.creator.name ?? t.creator.email}</span>
                    </>
                  )}
                  <span className="max-sm:hidden"> · </span>
                  <span>{t.state === "revoked" ? `widerrufen ${formatDateTime(t.revokedAt)}` : `läuft ab ${formatDateTime(t.expiresAt)}`}</span>
                  <span className="max-sm:hidden"> · </span>
                  <span>zuletzt genutzt {formatDateTime(t.lastUsedAt)}</span>
                </p>
              </div>
              {/* Die Liste enthält nur Tokens, die die Person verwalten darf (filterManageableRepoTokens) — also an jedem Eintrag „Löschen“. */}
              <div className="flex flex-wrap justify-end gap-2 sm:shrink-0">
                {t.state === "active" && (
                  <ActionForm
                    action={revokeRepoTokenAction.bind(null, repo.id, t.id)}
                    submitLabel="Widerrufen"
                    submitClassName="btn-danger"
                    className="flex items-center gap-2"
                    confirm={`Token „${t.name}“ widerrufen? Wer es benutzt, verliert sofort den Zugriff auf dieses Repo. Der Eintrag bleibt sichtbar.`}
                  >
                    {null}
                  </ActionForm>
                )}
                <div data-testid="repo-token-delete">
                  <ActionForm
                    action={deleteRepoTokenAction.bind(null, repo.id, t.id)}
                    submitLabel="Löschen"
                    submitClassName="btn-danger"
                    className="flex items-center gap-2"
                    confirm={
                      t.state === "active"
                        ? `Token „${t.name}“ endgültig löschen? Es ist noch aktiv und wird sofort ungültig — wer es benutzt, verliert den Zugriff auf dieses Repo.`
                        : `Token „${t.name}“ endgültig aus der Liste löschen?`
                    }
                  >
                    {null}
                  </ActionForm>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {ended > 0 && (
        <div className="flex justify-end" data-testid="repo-token-delete-ended">
          <ActionForm
            action={deleteEndedRepoTokensAction.bind(null, repo.id)}
            submitLabel="Alle beendeten löschen"
            submitClassName="btn-danger"
            className="flex items-center gap-2"
            confirm={
              ended === 1
                ? "1 beendetes Token (abgelaufen oder widerrufen) endgültig löschen? Aktive Tokens bleiben."
                : `${ended} beendete Tokens (abgelaufen oder widerrufen) endgültig löschen? Aktive Tokens bleiben.`
            }
          >
            {null}
          </ActionForm>
        </div>
      )}
      {list.canCreateRead && (
        <NewRepoTokenForm action={createRepoTokenAction.bind(null, repo.id)} cloneUrl={cloneUrl} canWrite={list.canCreateWrite} isMirror={repo.kind === "MIRROR"} />
      )}
    </section>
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

// ---------------------------------------------------------------------------
// Liste
// ---------------------------------------------------------------------------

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
        <ul className="flex flex-col gap-3" data-testid="repo-list">
          {repos.map((r) => (
            <li key={r.id} className="card flex flex-col gap-2" data-testid={`repo-row-${r.slug}`}>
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
        </ul>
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

// ---------------------------------------------------------------------------
// Dateien (Übersicht = Wurzel) und Ordner
// ---------------------------------------------------------------------------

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
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface text-sm" data-testid="tree">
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
          </ul>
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

// ---------------------------------------------------------------------------
// Datei
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Verlauf
// ---------------------------------------------------------------------------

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
        <ol className="divide-y divide-line rounded-lg border border-line bg-surface text-sm" data-testid="commit-list">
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
        </ol>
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

// ---------------------------------------------------------------------------
// Commit
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Einstellungen
// ---------------------------------------------------------------------------

/**
 * `moved`: „1“ = innerhalb des Projekts verschoben (Clone-URL gleich),
 * „projekt“ = aus einem anderen Projekt hierher (neue Clone-URL).
 */
export async function RepoSettingsPage({ ctx, slug, saved, moved }: { ctx: ContentCtx; slug: string; saved?: boolean; moved?: string }) {
  const repo = await loadRepoHere(ctx, slug);
  const base = await publicBase();
  const cloneUrl = `${base}${repo.gitPath}`;
  if (!repo.canEdit) {
    // Nur lesen: hier gibt es nichts einzustellen, aber Lese-Tokens anlegen
    // und die eigenen verwalten (Regel 9) — dieselbe Adresse, nur dieser Abschnitt.
    return (
      <section className="flex flex-col gap-4">
        <RepoHeader ctx={ctx} repo={repo} active="einstellungen" />
        <RepoTokensSection ctx={ctx} repo={repo} cloneUrl={cloneUrl} />
      </section>
    );
  }
  const refs = await listRepoRefs(ctx.actor, repo.id);
  const status = (await getIndexStatuses("REPO", [repo.id])).get(repo.id)!;
  const moveChoices = await ctx.moveChoices();
  const pushInfo = repo.kind === "HOSTED" ? await getPushTarget(ctx.actor, repo.id) : null;
  return (
    <section className="flex flex-col gap-4">
      <RepoHeader ctx={ctx} repo={repo} active="einstellungen" />
      <LiveRefresh types={["git.push-target"]} ids={[repo.id]} />
      {saved && (
        <p role="status" className="text-sm text-muted">
          Gespeichert.
        </p>
      )}
      {moved === "1" && (
        <p role="status" className="text-sm text-muted" data-testid="repo-moved">
          Verschoben{ctx.topic ? ` nach „${ctx.topic.name}“` : " ans Projekt"}. Die Clone-URL bleibt gleich.
        </p>
      )}
      {moved === "projekt" && (
        <p role="status" className="text-sm" data-testid="repo-moved">
          Ins Projekt „{ctx.project.name}“ verschoben. Neue Clone-URL: <span className="break-all font-mono text-xs">{cloneUrl}</span> — wer geklont hat, passt
          die Adresse mit <code>git remote set-url origin …</code> an.
        </p>
      )}
      <section className="card flex flex-col gap-3">
        <h3 className="font-semibold">Allgemein</h3>
        <ActionForm action={updateRepoAction.bind(null, repo.id, repo.kind)} submitLabel="Speichern" resetOnSuccess={false}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="set-name" className="label">
                Name
              </label>
              <input id="set-name" name="name" className="input" defaultValue={repo.name} required maxLength={100} />
            </div>
            <div>
              <label htmlFor="set-slug" className="label">
                Kurzname (ändert die Git-Adresse)
              </label>
              <input id="set-slug" name="slug" className="input" autoCapitalize="none" autoCorrect="off" spellCheck={false} defaultValue={repo.slug} required maxLength={80} />
            </div>
          </div>
          <div>
            <label htmlFor="set-description" className="label">
              Beschreibung
            </label>
            <input id="set-description" name="description" className="input" defaultValue={repo.description} maxLength={1000} />
          </div>
          {repo.kind === "HOSTED" ? (
            <div className="sm:w-1/2">
              <label htmlFor="set-branch" className="label">
                Standard-Branch
              </label>
              {refs.empty ? (
                <input id="set-branch" name="defaultBranch" className="input" autoCapitalize="none" autoCorrect="off" spellCheck={false} defaultValue={repo.defaultBranch} maxLength={200} />
              ) : (
                <select id="set-branch" name="defaultBranch" className="input" autoCapitalize="none" autoCorrect="off" spellCheck={false} defaultValue={repo.defaultBranch}>
                  {refs.branches.map((b) => (
                    <option key={b.name} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="set-remote" className="label">
                  Quell-URL (nur https://)
                </label>
                <input id="set-remote" name="remoteUrl" className="input" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} defaultValue={repo.remoteUrl ?? ""} required maxLength={2000} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="set-token" className="label">
                    Zugriffstoken {repo.hasToken ? "(hinterlegt — leer lassen = unverändert)" : "(keins hinterlegt)"}
                  </label>
                  <input id="set-token" name="accessToken" type="password" className="input" autoComplete="off" maxLength={4000} />
                  {repo.hasToken && (
                    <label className="mt-1 flex items-center gap-1 text-xs">
                      <input type="checkbox" name="removeToken" /> Token entfernen
                    </label>
                  )}
                </div>
                <div>
                  <label htmlFor="set-interval" className="label">
                    Abholen
                  </label>
                  <IntervalSelect id="set-interval" defaultValue={repo.syncIntervalMinutes} />
                </div>
              </div>
            </>
          )}
        </ActionForm>
      </section>
      {pushInfo && <PushTargetSettings repoId={repo.id} info={pushInfo} defaultBranch={repo.defaultBranch} />}
      <RepoTokensSection ctx={ctx} repo={repo} cloneUrl={cloneUrl} />
      <div className="grid gap-4 sm:grid-cols-2">
        {hasMoveTarget(moveChoices, repo) && (
          <section className="card flex flex-col gap-2" data-testid="repo-move">
            <h3 className="font-semibold">Verschieben</h3>
            <p className="muted text-sm">
              An ein anderes Topic dieses Projekts (oder ans Projekt): Die Clone-URL bleibt gleich (<span className="break-all font-mono text-xs">{cloneUrl}</span>);
              API-Keys, die nur für ein Topic gelten, greifen danach am Ziel-Topic. In ein anderes Projekt: Die Clone-URL ändert sich, der Kurzname muss dort frei
              sein.
            </p>
            <MoveForm
              action={moveRepoAction.bind(null, repo.id)}
              kind="repo"
              title={repo.name}
              current={{ projectId: repo.projectId, projectName: ctx.project.name, topicId: repo.topicId }}
              projects={moveChoices}
              selectId="move-repo-target"
              repo={{ slug: repo.slug, base }}
              className="flex flex-col gap-3"
            />
          </section>
        )}
        <section className="card flex flex-col gap-2" data-testid="repo-index">
          <h3 className="font-semibold">Suchindex</h3>
          <IndexPanel status={status} sourceType="REPO" sourceId={repo.id} canEdit={repo.canEdit} />
          <p className="muted text-sm">„Index neu aufbauen“ liest den Standard-Branch vollständig neu ein (sonst nur geänderte Dateien).</p>
          <ActionForm action={rebuildRepoIndexAction.bind(null, repo.id)} submitLabel="Index neu aufbauen" submitClassName="btn">
            {null}
          </ActionForm>
        </section>
        <section className="card flex flex-col gap-2">
          <h3 className="font-semibold">Löschen</h3>
          <p className="muted text-sm">Löscht das Repo mit allen Commits unwiderruflich.</p>
          <ActionForm
            action={deleteRepoAction.bind(null, repo.id, reposHref(ctx.place))}
            submitLabel="Repo löschen"
            submitClassName="btn-danger"
            confirm={`Repo „${repo.name}“ mit allen Commits wirklich löschen?`}
          >
            {null}
          </ActionForm>
        </section>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// ABAP-Objekte (abapGit)
// ---------------------------------------------------------------------------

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
    <span className="rounded-full border border-line px-1.5 text-[0.7rem] text-muted" title={text.title} data-testid="abap-package-hint">
      {text.label}
    </span>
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
          ▸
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
            <ul className="divide-y divide-line rounded-md border border-line bg-surface text-sm">
              {group.objects.map((o) => (
                <li key={o.key} className="flex flex-col gap-x-3 gap-y-0.5 px-3 py-1.5 sm:flex-row sm:items-baseline" data-abap-obj data-filter-text={`${o.name} ${o.description ?? ""}`.toLowerCase()} data-testid="abap-object">
                  <Link href={repoAbapHref(ctx.place, repo.slug, refParam, o.key)} className="link min-w-0 font-mono font-medium [overflow-wrap:anywhere]">
                    {o.name}
                  </Link>
                  {o.description && <span className="min-w-0 text-muted [overflow-wrap:anywhere] sm:flex-1">{o.description}</span>}
                </li>
              ))}
            </ul>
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

export async function RepoAbapObjectPage({ ctx, slug, path: rawPath, gitRef }: { ctx: ContentCtx; slug: string; path: string[]; gitRef?: string }) {
  const repo = await loadRepoHere(ctx, slug);
  const key = decodePath(rawPath);
  const refs = await listRepoRefs(ctx.actor, repo.id);
  const refParam = gitRef || null;
  const obj = await orNotFound(getAbapObject(ctx.actor, repo.id, { ref: refParam, key }));
  const meta = obj.metadata;
  const sources = obj.sections.filter((s) => s.kind === "source" || s.kind === "other");
  const baseinfos = obj.sections.filter((s) => s.kind === "baseinfo");
  const translations = obj.sections.filter((s) => s.kind === "i18n");
  const xmls = obj.sections.filter((s) => s.kind === "xml");
  const own = obj.packagePath.at(-1);
  return (
    <section className="flex flex-col gap-4">
      <RepoHeader
        ctx={ctx}
        repo={repo}
        active="abap"
        refs={refs}
        refName={obj.ref}
        refHref={(r) => repoAbapHref(ctx.place, repo.slug, r === repo.defaultBranch ? null : r, key)}
        abap
      />
      <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label="Paketpfad" data-testid="abap-crumbs">
        <Link href={repoAbapHref(ctx.place, repo.slug, refParam)} className="link">
          ABAP-Objekte
        </Link>
        {obj.packagePath.map((c) => (
          <span key={c.folder} className="flex min-w-0 items-center gap-1">
            <span className="text-muted">/</span>
            <Link href={repoAbapPackageHref(ctx.place, repo.slug, refParam, c.folder)} className="link font-mono [overflow-wrap:anywhere]" data-testid="abap-crumb" title={`Ordner /${c.folder}`}>
              {c.name}
            </Link>
          </span>
        ))}
      </nav>
      <p className="-mt-2 flex flex-wrap gap-x-3 text-xs text-muted">
        {own && (
          <Link href={repoAbapPackageHref(ctx.place, repo.slug, refParam, own.folder)} className="link" data-testid="abap-in-package">
            im Paket {own.name}
          </Link>
        )}
        <Link href={repoTreeHref(ctx.place, repo.slug, refParam, obj.folder)} className="link">
          Ordner /{obj.folder}
        </Link>
      </p>
      <div className="card flex flex-col gap-3" data-testid="abap-object-head">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted">{obj.typeLabel}</p>
          <h3 className="font-mono text-lg font-semibold [overflow-wrap:anywhere]" data-testid="abap-object-name">
            {obj.name}
          </h3>
          {meta.description && (
            <p className="text-sm [overflow-wrap:anywhere]" data-testid="abap-object-description">
              {meta.description}
            </p>
          )}
        </div>
        {meta.facts.length > 0 && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="abap-facts">
            {meta.facts.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted">{label}</dt>
                <dd className="font-mono">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {meta.tables.map((t) => (
          <div key={t.title} className="overflow-x-auto">
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{t.title}</h4>
            <table className="w-full text-left text-sm" data-testid="abap-table">
              <thead>
                <tr className="border-b border-line">
                  {t.columns.map((c) => (
                    <th key={c} className="px-2 py-1 font-medium">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((row, i) => (
                  <tr key={i} className="border-b border-line last:border-0">
                    {row.map((cell, j) => (
                      <td key={j} className={j === 0 ? "px-2 py-1 font-mono" : "px-2 py-1"}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      {sources.map((s, i) => (
        <section key={s.path} className="flex flex-col gap-2" data-testid="abap-section">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold" data-testid="abap-section-title">
              {s.title}
            </h3>
            <Link href={repoFileHref(ctx.place, repo.slug, refParam, s.path)} className="link font-mono text-xs">
              {s.fileName}
            </Link>
          </div>
          {s.kind === "other" || !s.file || s.file.text === null ? (
            <p className="text-sm text-muted">{s.file?.binary ? "Binärdatei — " : ""}Inhalt in der Dateiansicht.</p>
          ) : (
            <>
              {s.file.truncated && <p className="text-sm text-muted">Datei ist groß — gezeigt wird nur der Anfang.</p>}
              <CodeView text={s.file.text} fileName={s.fileName} anchorPrefix={`t${i}-`} />
            </>
          )}
        </section>
      ))}
      {baseinfos.map((s, i) => (
        <section key={s.path} className="flex flex-col gap-2" data-testid="abap-baseinfo">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">Basisinfo</h3>
            <Link href={repoFileHref(ctx.place, repo.slug, refParam, s.path)} className="link font-mono text-xs">
              {s.fileName}
            </Link>
          </div>
          {s.baseinfo?.ok ? (
            <div className="card flex flex-col gap-3 text-sm">
              {s.baseinfo.lists.map((l) => (
                <div key={l.key}>
                  <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{l.label}</h4>
                  {l.items.length ? (
                    <ul className="flex flex-wrap gap-1.5" data-testid="abap-baseinfo-list">
                      {l.items.map((item, j) => (
                        <li key={j} className="rounded border border-line px-1.5 font-mono text-xs [overflow-wrap:anywhere]">
                          {item}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted">keine</p>
                  )}
                </div>
              ))}
              {s.baseinfo.values.length > 0 && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                  {s.baseinfo.values.map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-muted">{k}</dt>
                      <dd className="font-mono [overflow-wrap:anywhere]">{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {s.baseinfo.lists.length === 0 && s.baseinfo.values.length === 0 && <CodeView text={s.baseinfo.pretty} fileName="baseinfo.json" anchorPrefix={`b${i}-`} />}
            </div>
          ) : s.file?.text != null ? (
            <>
              <p className="text-sm text-muted">{s.baseinfo && !s.baseinfo.ok ? `Nicht lesbar (${s.baseinfo.error}) — Rohinhalt:` : "Rohinhalt:"}</p>
              <CodeView text={s.file.text} fileName={s.fileName} anchorPrefix={`b${i}-`} />
            </>
          ) : (
            <p className="text-sm text-muted">Inhalt in der Dateiansicht.</p>
          )}
        </section>
      ))}
      {translations.length > 0 && (
        <section className="flex flex-col gap-2" data-testid="abap-translations">
          <h3 className="font-semibold">Übersetzungen</h3>
          {translations.map((s, i) => (
            <details key={s.path} className="rounded-lg border border-line bg-surface" data-testid="abap-translation" data-language={s.language}>
              <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-sm">
                <span className="font-medium">
                  {s.language}
                  {s.translation?.ok ? ` · ${s.translation.entries.length} Text${s.translation.entries.length === 1 ? "" : "e"}` : ""}
                </span>
                <span className="font-mono text-xs text-muted">{s.fileName}</span>
              </summary>
              <div className="flex flex-col gap-2 border-t border-line p-2">
                <Link href={repoFileHref(ctx.place, repo.slug, refParam, s.path)} className="link text-xs">
                  In der Dateiansicht öffnen
                </Link>
                {s.translation?.ok ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm" data-testid="abap-translation-table">
                      <thead>
                        <tr className="border-b border-line">
                          <th className="px-2 py-1 font-medium">Original</th>
                          <th className="px-2 py-1 font-medium">Übersetzung</th>
                          <th className="px-2 py-1 font-medium">Kontext</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.translation.entries.map((e, j) => (
                          <tr key={j} className="border-b border-line align-top last:border-0">
                            <td className="whitespace-pre-wrap px-2 py-1 [overflow-wrap:anywhere]">{e.original}</td>
                            <td className="whitespace-pre-wrap px-2 py-1 [overflow-wrap:anywhere]">
                              {e.translation || <span className="text-muted">— fehlt —</span>}
                              {e.fuzzy && <span className="ml-1 text-xs text-muted">(unsicher)</span>}
                            </td>
                            <td className="px-2 py-1 font-mono text-xs text-muted [overflow-wrap:anywhere]">{[e.context, ...e.references].filter(Boolean).join(" ")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {s.translation.truncated && <p className="text-xs text-muted">Sehr viele Einträge — gezeigt werden die ersten.</p>}
                  </div>
                ) : s.file?.text != null ? (
                  <>
                    <p className="text-sm text-muted" data-testid="abap-translation-raw">
                      Nicht als Übersetzungsdatei lesbar{s.translation && !s.translation.ok ? ` (${s.translation.error})` : ""} — Rohinhalt:
                    </p>
                    <CodeView text={s.file.text} fileName={s.fileName} anchorPrefix={`p${i}-`} />
                  </>
                ) : (
                  <p className="text-sm text-muted">Inhalt in der Dateiansicht.</p>
                )}
              </div>
            </details>
          ))}
        </section>
      )}
      {xmls.map((s, i) => (
        <details key={s.path} className="rounded-lg border border-line bg-surface" data-testid="abap-xml">
          <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-sm">
            <span className="font-medium">{s.title}</span>
            <span className="font-mono text-xs text-muted">{s.fileName}</span>
          </summary>
          <div className="flex flex-col gap-2 border-t border-line p-2">
            <Link href={repoFileHref(ctx.place, repo.slug, refParam, s.path)} className="link text-xs">
              In der Dateiansicht öffnen
            </Link>
            {s.file?.text != null && <CodeView text={s.file.text} fileName={s.fileName} anchorPrefix={`x${i}-`} />}
          </div>
        </details>
      ))}
      <LiveRefresh types={["git.pushed", "git.synced"]} ids={[repo.id]} />
    </section>
  );
}
