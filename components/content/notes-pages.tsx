/**
 * Seiteninhalte des Bereichs Notizen — gemeinsam für Projekt- und
 * Topic-Ebene (die Routen unter app/ sind nur dünne Hüllen).
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import {
  createNoteAction,
  deleteNoteAction,
  moveNoteAction,
  restoreNoteVersionAction,
  setNoteChecklistAction,
} from "@/app/(app)/projekte/content-actions";
import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { formatDateTime } from "@/components/labels";
import { RoleTag } from "@/components/role-tag";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { NoteDateSuggestions } from "@/components/calendar/note-dates";
import { ResurfaceBadge, ResurfaceMenuSection } from "@/components/resurface/resurface-parts";
import { SourceSummaryPanel } from "@/components/llm/summary-panel";
import { InboxFilter, InboxMenuSection, InboxNewBadge } from "@/components/inbox/inbox-parts";
import { ChecklistBadge } from "@/components/tasks/checklist-badge";
import { SourceTags } from "@/components/tags/source-tags";
import { TagChips } from "@/components/tags/tag-chips";
import { OrphanRemarks } from "@/components/tasks/orphan-remarks";
import { noteTaskBox, noteTaskListAdd } from "@/components/tasks/note-task-boxes";
import { noteHref } from "@/lib/content/links";
import { countNoteReferencesInto } from "@/lib/content/move";
import { hasMoveTarget } from "@/lib/content/move-text";
import { referenceMarkdown } from "@/lib/content/reference-parse";
import { countArchivedNotes, getNote, getNoteVersion, listNotes, pageNoteVersions } from "@/lib/content/notes";
import { atLeast } from "@/lib/access";
import { ArchivedBadge } from "@/components/archived-badge";
import { inboxStatesOf, inboxSummaryAt, type InboxStatus } from "@/lib/inbox/service";
import { getIndexStatuses } from "@/lib/rag/indexing";
import { getMyResurface } from "@/lib/resurface/service";
import { tagsOfSources } from "@/lib/tags/service";
import { publicShareHeader } from "@/lib/shares/service";
import { PublicShareBadge, PublicShareMenuSection, PublicShareOffHint } from "@/components/shares/share-badge";

import { ArchivedEntryNotice, ArchiveListLink, ArchiveMenuSection } from "./archive-parts";
import { AutoRefresh } from "./auto-refresh";
import { SelectableItem, SelectionProvider, SelectModeButton } from "./bulk/selection";
import { serverCodeRenderer } from "./code-block-server";
import { IndexBadge } from "./index-status";
import { Markdown } from "./markdown";
import { ContentMoreMenu, IndexHint, MoreMenuSection } from "./more-menu";
import { MoveForm } from "./move-form";
import { NoteEditor } from "./note-editor";
import { orNotFound, samePlace } from "./not-found";
import { Similar } from "./similar";
import { UsedIn } from "./used-in";

function placeOf(ctx: ContentCtx) {
  return { projectId: ctx.project.id, topicId: ctx.topic?.id ?? null };
}

function who(u: { email: string; name: string | null } | null | undefined): string {
  return u ? (u.name ?? u.email) : "—";
}

/** Notiz laden; gehört sie nicht an diesen Ort → 404. */
async function loadNoteHere(ctx: ContentCtx, noteId: string) {
  const note = await orNotFound(getNote(ctx.actor, noteId));
  if (!samePlace(note, placeOf(ctx))) notFound();
  return note;
}

export async function NotesListPage({ ctx, inboxNew = false, archive = false }: { ctx: ContentCtx; inboxNew?: boolean; archive?: boolean }) {
  // Archivierte Notizen (Regel 7b) nur in der Archiv-Ansicht (`?archiv=1`), sonst fehlen sie.
  const [all, archivedCount] = await Promise.all([listNotes(ctx.actor, placeOf(ctx), { archived: archive ? "only" : "exclude" }), countArchivedNotes(ctx.actor, placeOf(ctx))]);
  // Eingang (lib/inbox): nur an Orten, die jemand als Schnelleingang führt; sonst bleibt die Liste, wie sie ist.
  const inbox = archive ? null : await inboxSummaryAt(ctx.actor, placeOf(ctx));
  const inboxStates = inbox ? await inboxStatesOf("note", all.map((n) => n.id)) : new Map<string, InboxStatus>();
  const showingNew = inbox !== null && inboxNew;
  const notes = showingNew ? all.filter((n) => inboxStates.get(n.id) === "new") : all;
  const [statuses, tags] = await Promise.all([
    getIndexStatuses(
      "NOTE",
      notes.map((n) => n.id),
    ),
    tagsOfSources(
      "NOTE",
      notes.map((n) => n.id),
    ),
  ]);
  const pending = [...statuses.values()].some((s) => s.state === "PENDING");
  return (
    <section className="flex flex-col gap-4">
      <SelectionProvider
        kind="note"
        items={notes.map((n) => ({ type: "note", id: n.id, title: n.title }))}
        current={placeOf(ctx)}
        enabled={ctx.canEdit}
        inbox={inbox !== null}
        archive={archive ? "restore" : "archive"}
      >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Notizen</h2>
        <div className="flex flex-wrap items-center gap-3">
          <HelpLink to="notizen" />
          {ctx.canEdit && (
            <Link href={noteHref(ctx.place, "neu")} className="btn-primary">
              Neue Notiz
            </Link>
          )}
        </div>
      </div>
      {inbox && (
        <InboxFilter newCount={inbox.newCounts.note} showingNew={showingNew} hrefNew={`${noteHref(ctx.place)}?eingang=neu`} hrefAll={noteHref(ctx.place)} />
      )}
      {archive && <ArchiveListLink count={archivedCount} showing hrefArchive={`${noteHref(ctx.place)}?archiv=1`} hrefActive={noteHref(ctx.place)} />}
      {notes.length === 0 ? (
        <p className="muted" data-testid="notes-empty">
          {archive
            ? "Keine archivierten Notizen."
            : showingNew
              ? "Nichts Neues im Eingang — alles gesichtet oder einsortiert."
              : `Noch keine Notizen${ctx.topic ? " in diesem Topic" : " direkt am Projekt"}.`}
        </p>
      ) : (
        <>
        <SelectModeButton />
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface" data-testid="note-list">
          {notes.map((n) => (
            // Schmal: Titel in voller Länge (umbrechend), Status und Stand
            // rechtsbündig in einer zweiten Zeile. Breit: alles in einer Zeile.
            <SelectableItem key={n.id} item={{ type: "note", id: n.id, title: n.title }} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:gap-3" testId="note-row">
              <Link href={noteHref(ctx.place, n.id)} className="link min-w-0 font-medium [overflow-wrap:anywhere] sm:flex-1">
                {n.title}
              </Link>
              {inboxStates.get(n.id) === "new" && <InboxNewBadge className="self-start sm:self-auto" />}
              {n.checklist && <ChecklistBadge compact className="self-start sm:self-auto" />}
              {n.archivedAt && <ArchivedBadge compact className="self-start sm:self-auto" />}
              <TagChips tags={tags.get(n.id) ?? []} compact className="sm:max-w-[40%] sm:justify-end" />
              <div className="flex items-center justify-end gap-3 sm:shrink-0">
                <IndexBadge status={statuses.get(n.id)!} quiet />
                <span className="text-xs text-muted">
                  v{n.version} · {formatDateTime(n.updatedAt)}
                </span>
              </div>
            </SelectableItem>
          ))}
        </ul>
        </>
      )}
      {!archive && <ArchiveListLink count={archivedCount} showing={false} hrefArchive={`${noteHref(ctx.place)}?archiv=1`} hrefActive={noteHref(ctx.place)} />}
      </SelectionProvider>
      <AutoRefresh active={pending} />
      <LiveRefresh types={["note.created", "note.updated", "note.moved", "note.deleted"]} projectId={ctx.project.id} topicId={ctx.topic?.id ?? null} />
    </section>
  );
}

export function NewNotePage({ ctx }: { ctx: ContentCtx }) {
  if (!ctx.canEdit) notFound();
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Neue Notiz</h2>
        <HelpLink to="notizEditor" />
      </div>
      <NoteEditor mode="create" place={placeOf(ctx)} action={createNoteAction.bind(null, placeOf(ctx))} cancelHref={noteHref(ctx.place)} />
    </section>
  );
}

/**
 * Ansicht einer Notiz. In der Notizen-Ansicht (`/notizen`, dritte Spalte)
 * steht der Rücksprung im Kopf der Seite (`backHref: null`), und nach dem
 * Löschen geht es zurück in deren Liste (`listHref`).
 */
export async function NotePage({ ctx, noteId, backHref, listHref }: { ctx: ContentCtx; noteId: string; backHref?: string | null; listHref?: string }) {
  const note = await loadNoteHere(ctx, noteId);
  const back = backHref === undefined ? noteHref(ctx.place) : backHref;
  const href = noteHref(ctx.place, note.id);
  // Alles Weitere hängt nur an der Notiz: gleichzeitig laden statt nacheinander.
  // Archivieren darf, wer am Ort bearbeiten darf (Rolle schon durch Projekt-/Topic-Archiv gedeckelt, lib/access).
  const canArchive = atLeast(note.role, "EDITOR");
  const [statuses, moveChoices, refsHere, share, resurface, inboxState] = await Promise.all([
    getIndexStatuses("NOTE", [note.id]),
    note.canEdit ? ctx.moveChoices() : [],
    note.canEdit ? countNoteReferencesInto(ctx.actor, note.id, note.projectId) : 0,
    publicShareHeader(ctx.actor, "NOTE", note.id, note.canEdit),
    getMyResurface(ctx.actor, "NOTE", note.id),
    inboxStatesOf("note", [note.id]).then((m) => m.get(note.id)),
  ]);
  const status = statuses.get(note.id)!;
  const { badge: shareBadge, openShares, offHint: shareOffHint } = share;
  const versionLine = `Version ${note.version} · geändert ${formatDateTime(note.updatedAt)} von ${who(note.updatedBy)}`;
  return (
    // data-compact-head: Am Handy blendet der Orts-Kopf darüber das Rollen-Etikett aus (es steht hier unter „Mehr“).
    <article className="flex flex-col gap-3 sm:gap-4" data-compact-head>
      {/* Kompakt, damit der Text am Handy direkt unter dem Titel beginnt:
          Rücksprung und Knöpfe in einer Zeile, darunter nur der Titel. Rolle,
          Stand und Versionen stehen schmal unter „Mehr“ → Details. */}
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          {back && (
            <Link href={back} className="link text-sm">
              ← Notizen
            </Link>
          )}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <IndexHint status={status} />
            {note.canEdit && (
              <Link href={`${href}/bearbeiten`} className="btn-primary">
                Bearbeiten
              </Link>
            )}
            <Link href={`${href}/versionen`} className="btn max-sm:hidden">
              Versionen
            </Link>
            <ContentMoreMenu
              status={status}
              sourceType="NOTE"
              sourceId={note.id}
              canEdit={note.canEdit}
              details={
                <>
                  <RoleTag role={ctx.role} archivedManager={ctx.archivedManager} />
                  <p>{versionLine}</p>
                  <Link href={`${href}/versionen`} className="link inline-flex min-h-11 items-center text-sm">
                    Alle Versionen
                  </Link>
                </>
              }
            >
              {note.canEdit && hasMoveTarget(moveChoices, note) && (
                <MoreMenuSection title="Verschieben">
                  <MoveForm
                    action={moveNoteAction.bind(null, note.id)}
                    kind="note"
                    title={note.title}
                    current={{ projectId: note.projectId, projectName: ctx.project.name, topicId: note.topicId }}
                    projects={moveChoices}
                    selectId="move-note-target"
                    labelHidden
                    referencesIntoCurrent={refsHere}
                    publicShares={openShares}
                  />
                </MoreMenuSection>
              )}
              {note.canEdit && (
                <MoreMenuSection title="Checkliste">
                  <p className="text-xs text-muted" data-testid="checklist-explain">
                    {note.checklist
                      ? "Die Kästchen dieser Notiz sind eine Checkliste: hier abhakbar, aber nicht unter „Aufgaben“, in „Heute“ und in Erinnerungen."
                      : "Für Packlisten und Sammlungen: Die Kästchen bleiben hier abhakbar, erscheinen aber nicht mehr unter „Aufgaben“, in „Heute“ und in Erinnerungen."}{" "}
                    <HelpLink to="checkliste" label="Mehr zu Checklisten" className="text-xs" />
                  </p>
                  <ActionForm
                    action={setNoteChecklistAction.bind(null, note.id, !note.checklist)}
                    submitLabel={note.checklist ? "Wieder als Aufgaben führen" : "Als Checkliste führen"}
                    submitClassName="btn"
                  >
                    {null}
                  </ActionForm>
                </MoreMenuSection>
              )}
              <InboxMenuSection type="note" id={note.id} state={inboxState} canEdit={note.canEdit} />
              <ArchiveMenuSection type="note" id={note.id} archived={note.archivedAt !== null} canArchive={canArchive} />
              {/* Persönlich, Leserecht genügt — auch im Archiv. */}
              <ResurfaceMenuSection type="NOTE" id={note.id} current={resurface} />
              <PublicShareMenuSection badge={shareBadge} kind="NOTE" id={note.id} />
              <PublicShareOffHint show={shareOffHint} />
              {note.canEdit && (
                <MoreMenuSection title="Löschen">
                  <p className="text-xs text-muted">Löscht die Notiz mit allen Versionen und den Anmerkungen zu ihren Aufgaben.</p>
                  <ActionForm
                    action={deleteNoteAction.bind(null, note.id, listHref ?? noteHref(ctx.place))}
                    submitLabel="Notiz löschen"
                    submitClassName="btn-danger"
                    confirm={`Notiz „${note.title}“ wirklich löschen?`}
                  >
                    {null}
                  </ActionForm>
                </MoreMenuSection>
              )}
            </ContentMoreMenu>
          </div>
        </div>
        <h2 className="text-xl font-semibold [overflow-wrap:anywhere]" data-testid="note-title">
          {note.title}
          {note.checklist && <ChecklistBadge className="ml-2 align-middle" />}
          {note.archivedAt && <ArchivedBadge className="ml-2 align-middle" />}
        </h2>
        <p className="text-xs text-muted max-sm:hidden" data-testid="note-meta">
          {versionLine}
        </p>
        <div className="empty:hidden">
          <PublicShareBadge badge={shareBadge} kind="NOTE" id={note.id} />
        </div>
      </div>
      {note.archivedAt && <ArchivedEntryNotice type="note" id={note.id} canRestore={canArchive} />}
      {/* Stichworte: am Desktop unter dem Titel, am Handy direkt unter dem Text
          (order) — der schlanke Kopf bleibt schlank. */}
      <div className="empty:hidden max-sm:order-1" data-testid="note-tags">
        <SourceTags type="NOTE" id={note.id} canEdit={note.canEdit} />
      </div>
      {/* Eigene Wiedervorlage: dezent, am Handy wie die Stichworte unter dem Text. */}
      <div className="-mt-1 empty:hidden max-sm:order-1 sm:-mt-2">
        <ResurfaceBadge type="NOTE" id={note.id} current={resurface} />
      </div>
      {/* Am Handy stehen erkannte Termine, KI-Kurzfassung und „Verwendet in“
          unter dem Text (order), sonst füllten sie den ersten Bildschirm. */}
      <div className="empty:hidden max-sm:order-2">
        <SourceSummaryPanel actor={ctx.actor} sourceType="NOTE" sourceId={note.id} />
      </div>
      <div className="empty:hidden max-sm:order-1">
        <NoteDateSuggestions actor={ctx.actor} note={note} />
      </div>
      <div className="card">
        {note.content.trim() ? (
          <Markdown diagrams headingIds renderCode={serverCodeRenderer} taskBox={await noteTaskBox(ctx.actor, note)} taskListAdd={noteTaskListAdd(note)}>
            {note.content}
          </Markdown>
        ) : (
          <p className="muted">Leere Notiz.</p>
        )}
      </div>
      <OrphanRemarks actor={ctx.actor} note={note} />

      <div className="flex flex-col gap-3 max-sm:order-3 sm:gap-4">
        <UsedIn actor={ctx.actor} target={{ type: "NOTE", id: note.id }} copy={{ markdown: referenceMarkdown({ type: "NOTE", id: note.id, title: note.title }) }} />
        {/* Nachgeladen: hält die Seite nicht auf (eigener Bereich innerhalb der Seite, notFound() bleibt 404). */}
        <Suspense fallback={null}>
          <Similar actor={ctx.actor} type="NOTE" id={note.id} />
        </Suspense>
      </div>
      <LiveRefresh types={["note.created", "note.updated", "note.moved", "note.deleted"]} ids={[note.id]} />
    </article>
  );
}

export async function EditNotePage({ ctx, noteId }: { ctx: ContentCtx; noteId: string }) {
  const note = await loadNoteHere(ctx, noteId);
  if (!note.canEdit) notFound();
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Notiz bearbeiten</h2>
        <HelpLink to="notizEditor" />
      </div>
      <NoteEditor
        mode="edit"
        place={placeOf(ctx)}
        noteId={note.id}
        initialTitle={note.title}
        initialContent={note.content}
        version={note.version}
        viewHref={noteHref(ctx.place, note.id)}
        listHref={noteHref(ctx.place)}
      />
    </section>
  );
}

export async function NoteVersionsPage({ ctx, noteId, version }: { ctx: ContentCtx; noteId: string; version?: number }) {
  const note = await loadNoteHere(ctx, noteId);
  const { items: versions, total: versionsTotal } = await pageNoteVersions(ctx.actor, note.id);
  const selected = version ? await orNotFound(getNoteVersion(ctx.actor, note.id, version)) : null;
  const href = noteHref(ctx.place, note.id);
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-sm">
            <Link href={href} className="link">
              ← {note.title}
            </Link>
          </p>
          <h2 className="text-lg font-semibold">Versionen</h2>
        </div>
        <HelpLink to="notizVersionen" />
      </div>
      <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
        <div className="flex flex-col gap-2">
        <ol className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface text-sm" data-testid="version-list">
          {versions.map((v) => (
            <li key={v.version}>
              <Link
                href={`${href}/versionen?v=${v.version}`}
                aria-current={selected?.version === v.version ? "true" : undefined}
                className="block px-3 py-2 hover:bg-bg aria-[current=true]:bg-accent-50"
              >
                <span className="font-medium">Version {v.version}</span>
                {v.version === note.version && <span className="ml-1 text-xs text-muted">(aktuell)</span>}
                <span className="block text-xs text-muted">
                  {formatDateTime(v.updatedAt)} · {who(v.author)}
                  {v.autosave && (
                    <span className="ml-1 rounded bg-bg px-1" data-testid="version-autosave" title="Automatisch gespeichert — wird bis zu 10 Minuten lang durch weitere automatische Stände ersetzt">
                      automatisch
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ol>
        {versionsTotal > versions.length && (
          <p className="text-xs text-muted" data-testid="version-list-truncated">
            Angezeigt werden die neuesten {versions.length} von {versionsTotal} Versionen; ältere Versionen sind nicht aufgeführt.
          </p>
        )}
        </div>
        <div className="flex flex-col gap-3">
          {selected ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold" data-testid="version-title">
                  Version {selected.version}: {selected.title}
                </h3>
                {note.canEdit && selected.version !== note.version && (
                  <ActionForm
                    action={restoreNoteVersionAction.bind(null, note.id, selected.version)}
                    submitLabel="Diese Version wiederherstellen"
                    submitClassName="btn"
                    confirm="Diesen Stand als neue Version wiederherstellen?"
                  >
                    {null}
                  </ActionForm>
                )}
              </div>
              <div className="card">{selected.content.trim() ? <Markdown diagrams renderCode={serverCodeRenderer}>{selected.content}</Markdown> : <p className="muted">Leer.</p>}</div>
            </>
          ) : (
            <p className="muted">Version links auswählen, um sie anzusehen.</p>
          )}
        </div>
      </div>
      <LiveRefresh types={["note.created", "note.updated", "note.moved", "note.deleted"]} ids={[note.id]} />
    </section>
  );
}
