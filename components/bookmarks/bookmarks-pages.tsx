/**
 * Seiteninhalte des Bereichs Links (Modell Bookmark) — gemeinsam für
 * Projekt- und Topic-Ebene (die Routen unter app/ sind nur dünne Hüllen).
 *
 * Externe Adressen öffnen in neuem Tab mit `rel="noopener noreferrer"`, der
 * Host steht sichtbar daneben. Titel und Beschreibung sind schlichter Text
 * (React setzt sie als Textknoten, nie als HTML). Der Browser lädt nichts
 * von der Zielseite — kein Favicon, keine Vorschau. Den Abruf der Zielseite
 * (falls eingeschaltet) erledigt der Worker; sein Ergebnis zeigt
 * `BookmarkFetchPanel` nur als Text.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { applySuggestedTitleAction, createBookmarkAction, deleteBookmarkAction, moveBookmarkAction, updateBookmarkAction } from "@/app/(app)/projekte/bookmark-actions";
import { ActionForm } from "@/components/action-form";
import { formatDateTime, who } from "@/components/labels";
import { RoleTag } from "@/components/role-tag";
import { AutoRefresh } from "@/components/content/auto-refresh";
import { IndexBadge } from "@/components/content/index-status";
import { ContentMoreMenu, IndexHint, MoreMenuSection } from "@/components/content/more-menu";
import { MoveForm } from "@/components/content/move-form";
import { SelectableItem, SelectionProvider, SelectModeButton } from "@/components/content/bulk/selection";
import { Similar } from "@/components/content/similar";
import { UsedIn } from "@/components/content/used-in";
import { SourceInsightPanel } from "@/components/insights/insight-panel";
import { SourceSummaryPanel } from "@/components/llm/summary-panel";
import { referenceMarkdown } from "@/lib/content/reference-parse";
import { orNotFound, placeOf, samePlace } from "@/components/content/not-found";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { SourceTags } from "@/components/tags/source-tags";
import { InboxFilter, InboxMenuSection, InboxNewBadge } from "@/components/inbox/inbox-parts";
import { ResurfaceBadge, ResurfaceListBadge, ResurfaceMenuSection } from "@/components/resurface/resurface-parts";
import { getMyResurface, myResurfaceOfSources } from "@/lib/resurface/service";
import { TagChips } from "@/components/tags/tag-chips";
import { tagsOfSources } from "@/lib/tags/service";
import { BOOKMARK_EVENTS } from "@/lib/bookmarks/events";
import { isBookmarkFetchEnabled } from "@/lib/bookmarks/fetch-settings";
import { inboxStatesOf, inboxSummaryAt, type InboxStatus } from "@/lib/inbox/service";
import { BOOKMARK_DESCRIPTION_MAX, BOOKMARK_TITLE_MAX, countArchivedBookmarks, getBookmark, pageBookmarks, suggestedBookmarkTitle } from "@/lib/bookmarks/service";
import { atLeast } from "@/lib/access";
import { ArchivedBadge } from "@/components/archived-badge";
import { ArchivedEntryNotice, ArchiveListLink, ArchiveMenuSection } from "@/components/content/archive-parts";
import { PublicTopicNotice } from "@/components/shares/public-topic-notice";
import { PublicTopicNoticeAt } from "@/components/shares/public-topic-notice-at";
import { descriptionRepeatsTitle } from "@/lib/bookmarks/title";
import { BOOKMARK_URL_MAX, bookmarkHost } from "@/lib/bookmarks/url";
import { bookmarkHref } from "@/lib/content/links";
import { hasMoveTarget } from "@/lib/content/move-text";
import { countInTopics } from "@/lib/content/topic-counts";
import { withPage } from "@/lib/pages";
import { getIndexStatuses } from "@/lib/rag/indexing";
import { publiclySharedTopicIds, publicShareHeader } from "@/lib/shares/service";
import { PublicShareBadge, PublicShareMenuSection, PublicShareOffHint } from "@/components/shares/share-badge";

import { BookmarkFetchPanel, FetchBadge } from "./fetch-panel";
import { BookmarkTranscriptPanel } from "./transcript-panel";
import { TopicContentsHint } from "@/components/content/topic-contents";
import { Pager } from "@/components/ui/pager";
import { RowList } from "@/components/ui/rows";
import { DETAIL_TITLE, SectionHeader } from "@/components/ui/section-header";

import { BookmarkQuickAdd } from "./quick-add";

/** Gekürzte Beschreibung für die Liste (der Rest auf der Detailseite). */
function shortText(s: string, max = 240): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** Externer Link: neuer Tab, ohne Referrer und ohne Zugriff aufs Fenster. */
function ExternalLink({ url, className, children }: { url: string; className?: string; children: React.ReactNode }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

export async function BookmarksListPage({ ctx, query, inboxNew = false, archive = false, page = 1 }: { ctx: ContentCtx; query?: string; inboxNew?: boolean; archive?: boolean; page?: number }) {
  const q = (query ?? "").trim().slice(0, 200);
  // Archivierte Links (Regel 7b) nur in der Archiv-Ansicht (`?archiv=1`).
  // Eingang (lib/inbox): nur an Orten, die jemand als Schnelleingang führt.
  const inbox = archive ? null : await inboxSummaryAt(ctx.actor, placeOf(ctx));
  const showingNew = inbox !== null && inboxNew;
  const [listed, archivedCount] = await Promise.all([
    pageBookmarks(ctx.actor, placeOf(ctx), { page, query: q, archived: archive ? "only" : "exclude", inbox: showingNew ? "new" : undefined }),
    countArchivedBookmarks(ctx.actor, placeOf(ctx)),
  ]);
  const items = listed.items;
  const inboxStates = inbox ? await inboxStatesOf("link", items.map((b) => b.id)) : new Map<string, InboxStatus>();
  const [statuses, tags, resurfaces] = await Promise.all([
    getIndexStatuses(
      "BOOKMARK",
      items.map((b) => b.id),
    ),
    tagsOfSources(
      "BOOKMARK",
      items.map((b) => b.id),
    ),
    myResurfaceOfSources(
      ctx.actor,
      "BOOKMARK",
      items.map((b) => b.id),
    ),
  ]);
  const pending = [...statuses.values()].some((s) => s.state === "PENDING") || items.some((b) => b.fetchState === "PENDING");
  const listHref = bookmarkHref(ctx.place);
  const viewHref = `${listHref}?${new URLSearchParams({ ...(q ? { q } : {}), ...(showingNew ? { eingang: "neu" } : {}), ...(archive ? { archiv: "1" } : {}) })}`;
  const restorePublic = archive && ctx.canEdit && (await publiclySharedTopicIds([placeOf(ctx).topicId])).size > 0;
  const inTopics = ctx.topic || archive || showingNew || q ? null : await countInTopics(ctx.view, "link");
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <SelectionProvider
        kind="link"
        items={items.map((b) => ({ type: "link", id: b.id, title: b.title }))}
        current={placeOf(ctx)}
        enabled={ctx.canEdit}
        inbox={inbox !== null}
        archive={archive ? "restore" : "archive"}
        restorePublic={restorePublic}
        page={listed.page}
        pages={listed.pages}
      >
      <SectionHeader
        title="Links"
        help="links"
        select={<SelectModeButton />}
        create={
          ctx.canEdit && !archive
            ? {
                label: "+ Link",
                testId: "new-bookmark",
                defaultOpen: items.length === 0 && !q && !inTopics?.total,
                form: (
                  <div className="flex flex-col gap-3">
                    <PublicTopicNoticeAt topicId={placeOf(ctx).topicId} />
                    <BookmarkQuickAdd action={createBookmarkAction.bind(null, placeOf(ctx))} />
                  </div>
                ),
              }
            : undefined
        }
      >
      {/* Nur mit etwas zum Filtern — oder um einen Filter ohne Treffer wieder loszuwerden. */}
      {(items.length > 0 || q) && (
      <form method="get" action={listHref} role="search" className="flex gap-2" data-testid="bookmark-filter">
        <label htmlFor="bookmark-filter-q" className="sr-only">
          Links filtern
        </label>
        {showingNew && <input type="hidden" name="eingang" value="neu" />}
        {archive && <input type="hidden" name="archiv" value="1" />}
        <input id="bookmark-filter-q" name="q" type="search" className="input" defaultValue={q} placeholder="Titel, Beschreibung, Adresse" maxLength={200} enterKeyHint="search" />
        <button type="submit" className="btn">
          Filtern
        </button>
        {q && (
          <Link href={listHref} className="btn">
            Alle
          </Link>
        )}
      </form>
      )}
      </SectionHeader>

      {inbox && <InboxFilter newCount={inbox.newCounts.link} showingNew={showingNew} hrefNew={`${listHref}?eingang=neu`} hrefAll={listHref} />}
      {archive && <ArchiveListLink count={archivedCount} showing hrefArchive={`${listHref}?archiv=1`} hrefActive={listHref} />}

      {items.length === 0 ? (
        <p className="muted" data-testid="bookmarks-empty">
          {archive && !q
            ? "Keine archivierten Links."
            : showingNew && !q
            ? "Nichts Neues im Eingang — alles gesichtet oder einsortiert."
            : q
            ? `Keine Links zu „${q}“.`
            : `Noch keine Links${ctx.topic ? " in diesem Topic" : " direkt am Projekt"}.${ctx.canEdit && !inTopics?.total ? " Füg oben eine Adresse ein, um den ersten zu speichern." : ""}`}
        </p>
      ) : (
        <RowList testId="bookmark-list">
          {items.map((b) => {
            const host = bookmarkHost(b.url);
            return (
              <SelectableItem key={b.id} item={{ type: "link", id: b.id, title: b.title }} className="flex min-w-0 flex-col gap-1 px-4 py-3" testId="bookmark-item">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <ExternalLink url={b.url} className="link inline-flex min-h-11 min-w-0 max-w-full items-center break-words font-medium sm:min-h-0">
                    {b.title}
                  </ExternalLink>
                  <span className="min-w-0 break-all text-xs text-muted" data-testid="bookmark-host">
                    {host}
                  </span>
                  {inboxStates.get(b.id) === "new" && <InboxNewBadge className="self-center" />}
                  {b.archivedAt && <ArchivedBadge compact className="self-center" />}
                  <ResurfaceListBadge current={resurfaces.get(b.id)} className="self-center" />
                </div>
                {/* Nur den Titel wiederholende Beschreibung (Titel aus dem Text) nicht doppelt zeigen. */}
                {b.description && !descriptionRepeatsTitle(b.description, b.title) && <p className="break-words text-sm text-muted">{shortText(b.description)}</p>}
                <TagChips tags={tags.get(b.id) ?? []} compact max={4} />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <span>
                    {b.version === 1 ? "gespeichert" : "geändert"} {formatDateTime(b.updatedAt)} von {who(b.version === 1 ? b.createdBy : b.updatedBy)}
                  </span>
                  <IndexBadge status={statuses.get(b.id)!} quiet />
                  <FetchBadge state={b.fetchState} />
                  <Link href={bookmarkHref(ctx.place, b.id)} className="link inline-flex min-h-11 items-center sm:min-h-0" aria-label={`Details zu ${b.title}`}>
                    Details
                  </Link>
                </div>
              </SelectableItem>
            );
          })}
        </RowList>
      )}
      <Pager page={listed} href={(p) => withPage(viewHref, p)} />
      <TopicContentsHint contents={inTopics} kind="link" projectSlug={ctx.project.slug} href={(p) => bookmarkHref(p)} />
      {!archive && <ArchiveListLink count={archivedCount} showing={false} hrefArchive={`${listHref}?archiv=1`} hrefActive={listHref} />}
      </SelectionProvider>
      <AutoRefresh active={pending} />
      <LiveRefresh types={[...BOOKMARK_EVENTS]} projectId={ctx.project.id} topicId={ctx.topic?.id ?? null} />
    </section>
  );
}

/** Feste Hinweise per `?hinweis=` (nie freier Text aus der Adresse). */
export function bookmarkNotice(value: string | string[] | undefined): string | undefined {
  if (value === "schon") return "Diese Adresse war hier schon gespeichert — das ist der vorhandene Link.";
  if (value === "link") return "Als Link gespeichert. Den Titel kannst du unten unter „Bearbeiten“ ändern.";
  return undefined;
}

export async function BookmarkPage({ ctx, bookmarkId, notice }: { ctx: ContentCtx; bookmarkId: string; notice?: string }) {
  const b = await orNotFound(getBookmark(ctx.actor, bookmarkId));
  if (!samePlace(b, placeOf(ctx))) notFound();
  // Alles Weitere hängt nur am Link: gleichzeitig laden statt nacheinander.
  const [statuses, fetchEnabled, moveChoices, share, resurface, inboxState] = await Promise.all([
    getIndexStatuses("BOOKMARK", [b.id]),
    isBookmarkFetchEnabled(),
    b.canEdit ? ctx.moveChoices() : [],
    publicShareHeader(ctx.actor, "BOOKMARK", b.id, b.canEdit),
    getMyResurface(ctx.actor, "BOOKMARK", b.id),
    inboxStatesOf("link", [b.id]).then((m) => m.get(b.id)),
  ]);
  const status = statuses.get(b.id)!;
  const listHref = bookmarkHref(ctx.place);
  // Archivieren darf, wer am Ort bearbeiten darf (Rolle schon durch Projekt-/Topic-Archiv gedeckelt).
  const canArchive = atLeast(b.role, "EDITOR");
  // Nur für automatische oder nichtssagende Titel; ein eigener Titel bekommt keinen Vorschlag.
  const titleSuggestion = b.canEdit ? suggestedBookmarkTitle(b) : null;
  const { badge: shareBadge, openShares, offHint: shareOffHint } = share;
  const savedLine = `gespeichert ${formatDateTime(b.createdAt)} von ${who(b.createdBy)}${b.version > 1 ? ` · geändert ${formatDateTime(b.updatedAt)} von ${who(b.updatedBy)}` : ""}`;
  return (
    // data-compact-head: am Handy ohne Rollen-Etikett im Orts-Kopf (steht unter „Mehr“).
    <article className="flex min-w-0 flex-col gap-4" data-compact-head>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={listHref} className="link text-sm">
            ← Links
          </Link>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <IndexHint status={status} />
            <ContentMoreMenu
              status={status}
              sourceType="BOOKMARK"
              sourceId={b.id}
              canEdit={b.canEdit}
              details={
                <>
                  <RoleTag role={ctx.role} archivedManager={ctx.archivedManager} />
                  <p>{savedLine}</p>
                </>
              }
            >
              <PublicShareMenuSection badge={shareBadge} kind="BOOKMARK" id={b.id} />
              <PublicShareOffHint show={shareOffHint} />
              {/* Persönlich, Leserecht genügt — auch im Archiv. */}
              <ResurfaceMenuSection type="BOOKMARK" id={b.id} current={resurface} />
              {b.canEdit && hasMoveTarget(moveChoices, b) && (
                <MoreMenuSection title="Verschieben">
                  <MoveForm
                    action={moveBookmarkAction.bind(null, b.id)}
                    kind="link"
                    title={b.title}
                    current={{ projectId: b.projectId, projectName: ctx.project.name, topicId: b.topicId }}
                    projects={moveChoices}
                    selectId="move-bookmark-target"
                    labelHidden
                    publicShares={openShares}
                  />
                </MoreMenuSection>
              )}
              <InboxMenuSection type="link" id={b.id} state={inboxState} canEdit={b.canEdit} />
              <ArchiveMenuSection type="link" id={b.id} archived={b.archivedAt !== null} canArchive={canArchive} />
              {b.canEdit && (
                <MoreMenuSection title="Löschen">
                  <p className="text-xs text-muted">Entfernt den Link aus der Sammlung. Die Seite selbst bleibt unberührt.</p>
                  <ActionForm action={deleteBookmarkAction.bind(null, b.id, listHref)} submitLabel="Link löschen" submitClassName="btn-danger" confirm={`Link „${b.title}“ wirklich löschen?`}>
                    {null}
                  </ActionForm>
                </MoreMenuSection>
              )}
            </ContentMoreMenu>
          </div>
        </div>
        <h2 className={`${DETAIL_TITLE} break-words`} data-testid="bookmark-title">
          {b.title}
          {b.archivedAt && <ArchivedBadge className="ml-2 align-middle" />}
        </h2>
        {titleSuggestion && (
          <div className="mt-1 text-sm" data-testid="bookmark-title-suggestion">
            <ActionForm
              action={applySuggestedTitleAction.bind(null, b.id, b.version)}
              submitLabel="Übernehmen"
              submitClassName="btn"
              resetOnSuccess={false}
              className="flex flex-wrap items-center gap-x-3 gap-y-1"
            >
              <span className="min-w-0 break-words text-muted">
                Titelvorschlag: <span className="text-ink">„{titleSuggestion}“</span>
              </span>
            </ActionForm>
          </div>
        )}
        <p className="text-xs text-muted max-sm:hidden" data-testid="bookmark-meta">
          {savedLine}
        </p>
        <div className="mt-1 empty:hidden">
          <PublicShareBadge badge={shareBadge} kind="BOOKMARK" id={b.id} />
        </div>
      </div>
      {b.archivedAt && <ArchivedEntryNotice type="link" id={b.id} topicId={b.topicId} canRestore={canArchive} />}
      {notice && (
        <p role="status" className="card text-sm" data-testid="bookmark-notice">
          {notice}
        </p>
      )}
      <div className="card flex min-w-0 flex-col gap-2">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2">
          <ExternalLink url={b.url} className="btn-primary max-w-full">
            Öffnen ↗
          </ExternalLink>
          <span className="text-sm text-muted" data-testid="bookmark-detail-host">
            {bookmarkHost(b.url)}
          </span>
        </p>
        <p className="break-all font-mono text-xs text-muted" data-testid="bookmark-url">
          {b.url}
        </p>
        {/* Wiederholt die Beschreibung nur den Titel, steht sie nicht noch einmal da (im Bearbeiten-Formular schon). */}
        {b.description ? (
          descriptionRepeatsTitle(b.description, b.title) ? null : (
            <p className="whitespace-pre-line break-words text-sm" data-testid="bookmark-description">
              {b.description}
            </p>
          )
        ) : (
          <p className="muted">Keine Beschreibung.</p>
        )}
      </div>
      <div className="empty:hidden" data-testid="bookmark-tags">
        <SourceTags type="BOOKMARK" id={b.id} canEdit={b.canEdit} />
      </div>
      <div className="-mt-2 empty:hidden">
        <ResurfaceBadge type="BOOKMARK" id={b.id} current={resurface} />
      </div>
      <BookmarkTranscriptPanel actor={ctx.actor} bookmarkId={b.id} topicId={b.topicId} />
      <BookmarkFetchPanel bookmark={b} enabled={fetchEnabled} canEdit={b.canEdit} />
      <SourceSummaryPanel actor={ctx.actor} sourceType="BOOKMARK" sourceId={b.id} />
      <SourceInsightPanel actor={ctx.actor} sourceType="BOOKMARK" sourceId={b.id} />
      <UsedIn actor={ctx.actor} target={{ type: "BOOKMARK", id: b.id }} copy={{ markdown: referenceMarkdown({ type: "BOOKMARK", id: b.id, title: b.title }) }} />
      {/* Nachgeladen: hält die Seite nicht auf (eigener Bereich innerhalb der Seite, notFound() bleibt 404). */}
      <Suspense fallback={null}>
        <Similar actor={ctx.actor} type="BOOKMARK" id={b.id} />
      </Suspense>

      {b.canEdit && (
        <section className="card">
          <h3 className="mb-2 font-semibold">Bearbeiten</h3>
          {shareBadge?.viaTopic && <PublicTopicNotice edit className="mb-3" />}
          <ActionForm action={updateBookmarkAction.bind(null, b.id)} submitLabel="Speichern" resetOnSuccess={false}>
            <input type="hidden" name="baseVersion" value={b.version} />
            <div>
              <label htmlFor="edit-bookmark-url" className="label">
                Adresse
              </label>
              <input
                id="edit-bookmark-url"
                name="url"
                type="text"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={BOOKMARK_URL_MAX}
                className="input"
                defaultValue={b.url}
              />
            </div>
            <div>
              <label htmlFor="edit-bookmark-title" className="label">
                Titel <span className="font-normal text-muted">(leer = automatisch{b.titleAuto ? "; jetzt automatisch vergeben" : ""})</span>
              </label>
              <input id="edit-bookmark-title" name="title" className="input" maxLength={BOOKMARK_TITLE_MAX} defaultValue={b.title} />
            </div>
            <div>
              <label htmlFor="edit-bookmark-description" className="label">
                Beschreibung
              </label>
              <textarea id="edit-bookmark-description" name="description" rows={3} maxLength={BOOKMARK_DESCRIPTION_MAX} className="input" defaultValue={b.description} />
            </div>
          </ActionForm>
        </section>
      )}
      <LiveRefresh types={[...BOOKMARK_EVENTS]} ids={[b.id]} />
    </article>
  );
}
