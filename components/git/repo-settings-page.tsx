/**
 * Einstellungen eines Repos, dazu der Abschnitt „Zugriffstokens“ (auch für
 * Leser).
 */
import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import {
  createRepoTokenAction,
  deleteEndedRepoTokensAction,
  deleteRepoAction,
  deleteRepoTokenAction,
  moveRepoAction,
  rebuildRepoIndexAction,
  revokeRepoTokenAction,
  updateRepoAction,
} from "@/app/(app)/projekte/repo-actions";
import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { IndexPanel } from "@/components/content/index-status";
import { MoveForm } from "@/components/content/move-form";
import { formatDateTime } from "@/components/labels";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { hasMoveTarget } from "@/lib/content/move-text";
import { reposHref } from "@/lib/git/links";
import { listRepoRefs, type RepoDetail } from "@/lib/git/service";
import { getPushTarget } from "@/lib/git/push-mirror-service";
import { listRepoTokens } from "@/lib/git/repo-tokens";
import { getIndexStatuses } from "@/lib/rag/indexing";

import { IntervalSelect } from "./client";
import { PushTargetSettings } from "./push-target";
import { NewRepoTokenForm } from "./repo-token-form";
import { loadRepoHere, publicBase, RepoHeader } from "./repo-parts";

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
          <p className="muted text-sm">„Neu indexieren“ liest nur geänderte Dateien ein. „Index neu aufbauen“ liest alle Dateien des Standard-Branches neu ein, auch unveränderte. Bei großen Repos dauert das; die Suche funktioniert währenddessen weiter.</p>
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
