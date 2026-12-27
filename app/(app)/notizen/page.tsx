import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { HelpLink } from "@/components/HelpLink";
import { NotePage } from "@/components/content/notes-pages";
import { NotesColumns } from "@/components/notes-browser/columns";
import { NoteList, type PlaceLabel } from "@/components/notes-browser/note-list";
import { NoteTree } from "@/components/notes-browser/note-tree";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { ProjectTile } from "@/components/shell/project-color";
import { listVisibleProjects } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { noteHref } from "@/lib/content/links";
import { buildNoteTree, countReadableNotes, listNotesAt, listReadableNotes, type NoteTreeProject } from "@/lib/content/note-browser";
import { notesBrowserHref, parseNoteBrowserParams } from "@/lib/content/note-browser-url";
import { getNote } from "@/lib/content/notes";
import { NotFoundError } from "@/lib/errors";
import { inboxStatesOf, inboxSummaryAt } from "@/lib/inbox/service";
import { hiddenProjectIds } from "@/lib/navigation/hidden";
import { myResurfaceOfSources } from "@/lib/resurface/service";

import { projectContentCtx, topicContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";

export const metadata: Metadata = { title: "Notizen" };

type Place = { project: NoteTreeProject; topic: NoteTreeProject["topics"][number] | null };

/**
 * Notizen in drei Spalten (docs/komponenten/notizen.md#notizen-ansicht):
 * Baum aller lesbaren Orte → Notizen eines Orts → Notiz. Der Zustand steht
 * ausschließlich in der Adresse (`?ort=…&notiz=…&sort=…&eingang=neu&seite=…`); geladen
 * wird nur der gewählte Ort und die gewählte Notiz. Unsichtbares (Ort oder
 * Notiz, auch per direkter Adresse) → 404 wie überall.
 */
export default async function NotesBrowserPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePageActor();
  const state = parseNoteBrowserParams(await searchParams);
  if (state.badOrt) notFound();
  const now = new Date();

  const views = await listVisibleProjects(actor);
  const [counts, archivedCounts, hidden] = await Promise.all([countReadableNotes(views), countReadableNotes(views, { archived: true }), hiddenProjectIds(actor.userId)]);
  const tree = buildNoteTree(views, counts, hidden, archivedCounts);

  let place: Place | null = null;
  if (state.ort) {
    const project = tree.find((p) => p.slug === state.ort!.projectSlug);
    const topic = state.ort.topicSlug ? (project?.topics.find((t) => t.slug === state.ort!.topicSlug) ?? null) : null;
    if (!project || (state.ort.topicSlug ? !topic : !project.direct)) notFound();
    place = { project, topic };
  }

  // Gewählte Notiz: Rechte prüft der Notiz-Dienst (VIEWER am Ort der Notiz, sonst „nicht gefunden“).
  let noteCtx: Awaited<ReturnType<typeof projectContentCtx>> | null = null;
  let noteProjectId: string | null = null;
  if (state.notiz) {
    const found = await getNote(actor, state.notiz).catch((err: unknown) => {
      if (err instanceof NotFoundError) notFound();
      throw err;
    });
    const project = tree.find((p) => p.id === found.projectId);
    const topic = found.topicId ? project?.topics.find((t) => t.id === found.topicId) : null;
    if (!project || (found.topicId && !topic)) notFound();
    noteProjectId = project.id;
    noteCtx = topic ? await topicContentCtx(project.slug, topic.slug) : await projectContentCtx(project.slug);
  }

  // Eingang (lib/inbox): „Neu | Alle“ nur an einem Ort, den jemand als Schnelleingang führt; sonst bleibt der Parameter ohne Wirkung.
  const placeRef = place ? { projectId: place.project.id, topicId: place.topic?.id ?? null } : null;
  const inbox = placeRef ? await inboxSummaryAt(actor, placeRef) : null;
  const nurNeues = inbox !== null && state.nurNeues;

  const list = placeRef
    ? await listNotesAt(actor, placeRef, { sort: state.sort, page: state.seite, inbox: nurNeues ? "new" : undefined })
    : // „Zuletzt geändert“ über alle Orte: ohne selbst ausgeblendete Projekte (wie auf der Übersicht).
      await listReadableNotes(
        views.filter((v) => !hidden.has(v.project.id)),
        { sort: state.sort, page: state.seite },
      );

  const ids = list.items.map((n) => n.id);
  // Etiketten der Zeilen je in einer Sammelabfrage; „neu“ gilt auch in der Liste aller Orte (Status des Eintrags).
  const [resurfaces, inboxStates] = await Promise.all([myResurfaceOfSources(actor, "NOTE", ids, now), inboxStatesOf("note", ids)]);

  const level = state.notiz ? "note" : place ? "list" : "tree";
  const placeName = place ? (place.topic?.name ?? place.project.name) : null;
  const listHref = notesBrowserHref({ ort: state.ort, sort: state.sort, nurNeues, seite: list.page });
  const canEditHere = place ? (place.topic ? place.topic.canEdit : (place.project.direct?.canEdit ?? false)) : false;
  const newHref = place && canEditHere ? noteHref({ projectSlug: place.project.slug, topicSlug: place.topic?.slug ?? null }, "neu") : null;

  // Ort je Notiz für die Liste aller Orte (Namen aus dem Baum, keine weitere Abfrage).
  const labels = new Map<string, PlaceLabel>();
  for (const p of tree) {
    labels.set(`${p.id}:`, { projectName: p.name, projectColor: p.color, topicName: null });
    for (const t of p.topics) labels.set(`${p.id}:${t.id}`, { projectName: p.name, projectColor: p.color, topicName: t.name });
  }

  const back =
    level === "note"
      ? { href: place ? listHref : notesBrowserHref({ sort: state.sort }), label: placeName ?? "Notizen" }
      : level === "list"
        ? { href: notesBrowserHref({ sort: state.sort }), label: "Projekte" }
        : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {back && (
          <Link href={back.href} className="btn max-w-[60%] md:hidden" data-testid="notes-back">
            <span className="truncate">← {back.label}</span>
          </Link>
        )}
        <h1 className="min-w-0 truncate text-xl font-semibold sm:text-2xl">
          {/* Schmal nennt die Überschrift die aktuelle Ebene, breit steht der Ort daneben. */}
          <span className={level === "list" ? "md:hidden" : "hidden"}>{placeName}</span>
          <span className={level === "list" ? "max-md:hidden" : ""}>Notizen</span>
        </h1>
        {place && (
          <p className="hidden items-center gap-1.5 text-[0.8125rem] text-muted md:flex" data-testid="notes-breadcrumb">
            <ProjectTile color={place.project.color} size="dot" />
            {place.project.name}
            {place.topic ? ` › ${place.topic.name}` : " › Direkt am Projekt"}
          </p>
        )}
        <span className="ml-auto max-md:hidden">
          <HelpLink to="notizenAnsicht" />
        </span>
      </div>

      <NotesColumns
        level={level}
        tree={
          <NoteTree
            tree={tree}
            current={placeRef}
            openProjectId={place?.project.id ?? noteProjectId}
            sort={state.sort}
          />
        }
        list={
          <NoteList
            state={{ ...state, nurNeues, seite: list.page }}
            title={place ? (place.topic ? place.topic.name : `${place.project.name} · direkt`) : "Zuletzt geändert"}
            total={place ? (place.topic ? place.topic.count : (place.project.direct?.count ?? 0)) : null}
            page={list}
            newHref={newHref}
            place={placeRef}
            canEdit={canEditHere}
            placeOf={place ? undefined : (n) => labels.get(`${n.projectId}:${n.topicId ?? ""}`) ?? null}
            // Archivierte Notizen (Regel 7b) stehen in der Notizen-Liste des Orts unter „Archiv (n)“.
            archive={
              place && (place.topic ? place.topic.archivedCount : (place.project.direct?.archivedCount ?? 0)) > 0
                ? {
                    count: place.topic ? place.topic.archivedCount : (place.project.direct?.archivedCount ?? 0),
                    href: `${noteHref({ projectSlug: place.project.slug, topicSlug: place.topic?.slug ?? null })}?archiv=1`,
                  }
                : null
            }
            now={now}
            resurfaces={resurfaces}
            inboxStates={inboxStates}
            inboxNewCount={inbox?.newCounts.note ?? null}
          />
        }
        listKey={listHref}
        note={noteCtx && state.notiz ? <NotePage ctx={noteCtx} noteId={state.notiz} backHref={null} listHref={place ? listHref : "/notizen"} /> : null}
      />
      {/* Neue, geänderte, verschobene oder gelöschte Notizen an lesbaren Orten → Baum, Liste und Notiz neu laden. */}
      <LiveRefresh types={["note.created", "note.updated", "note.moved", "note.deleted"]} delayMs={600} />
    </div>
  );
}
