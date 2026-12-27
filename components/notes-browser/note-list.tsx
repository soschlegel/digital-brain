import Link from "next/link";

import { SelectableItem, SelectionProvider, SelectModeButton } from "@/components/content/bulk/selection";
import { InboxFilter, InboxNewBadge } from "@/components/inbox/inbox-parts";
import { formatDateTime } from "@/components/labels";
import { PlusIcon } from "@/components/shell/icons";
import { ProjectTile } from "@/components/shell/project-color";
import { ResurfaceListBadge } from "@/components/resurface/resurface-parts";
import { Badge } from "@/components/ui/badge";
import { Pager } from "@/components/ui/pager";
import type { NoteListItem } from "@/lib/content/note-browser";
import { notesBrowserHref, type NoteBrowserState } from "@/lib/content/note-browser-url";
import { relativeTime } from "@/lib/dates/relative";
import type { InboxStatus } from "@/lib/inbox/service";
import type { ListPage } from "@/lib/pages";
import type { ProjectColor } from "@/lib/projects/colors";
import type { ResurfaceView } from "@/lib/resurface/service";

/** Im Auswahlmodus weicht das Übrige im Kopf „Alle/Keine/Fertig“ — hier in jeder Breite, die Spalte ist schmal. */
const SELECT_HIDE = "group-has-[[data-testid=select-controls]]/head:hidden";

export type PlaceLabel = { projectName: string; projectColor: ProjectColor; topicName: string | null };

/**
 * Zweite Spalte der Notizen-Ansicht: Notizen eines Orts (oder aller Orte,
 * zuletzt geändert) mit Titel, zwei Zeilen Auszug und Meta; Sortierung und
 * Blättern als Links (Zustand in der Adresse, geht ohne JavaScript). Mit
 * Bearbeitungsrecht am gewählten Ort der Auswahlmodus der Listen
 * (components/content/bulk); in der Liste aller Orte nicht — die
 * Sammelaktionen gelten je Ort, wie überall.
 */
export function NoteList({
  state,
  title,
  total,
  page,
  newHref,
  place,
  canEdit,
  placeOf,
  now,
  archive = null,
  resurfaces,
  inboxStates,
  inboxNewCount,
}: {
  state: NoteBrowserState;
  title: string;
  /** Zahl der Notizen am Ort (aus dem Baum); null = alle Orte. */
  total: number | null;
  page: ListPage<NoteListItem>;
  /** „+ Notiz“ — nur mit Schreibrecht am Ort. */
  newHref: string | null;
  /** Gewählter Ort; null = alle Orte. */
  place: { projectId: string; topicId: string | null } | null;
  /** Bearbeitungsrecht am gewählten Ort: Auswahlmodus. */
  canEdit: boolean;
  /** Ort je Notiz (nur in der Liste aller Orte). */
  placeOf?: (n: NoteListItem) => PlaceLabel | null;
  now: Date;
  /** Archivierte Notizen am Ort (Regel 7b): Zahl und Liste des Orts mit `?archiv=1`. */
  archive?: { count: number; href: string } | null;
  /** Eigene Wiedervorlagen der gezeigten Notizen (je Notiz-Id). */
  resurfaces: ReadonlyMap<string, ResurfaceView>;
  /** Eingang-Status der gezeigten Notizen (nur solche, die in einem Eingang liegen). */
  inboxStates: ReadonlyMap<string, InboxStatus>;
  /** Neue Notizen am Ort für „Neu (n) | Alle“; null = der Ort ist kein Eingang. */
  inboxNewCount: number | null;
}) {
  const { items } = page;
  const sortLink = (sort: NoteBrowserState["sort"], label: string) => (
    <Link
      href={notesBrowserHref({ ...state, sort, seite: 1 })}
      aria-current={state.sort === sort ? "true" : undefined}
      className="flex min-h-8 items-center rounded-md px-2 text-xs text-muted hover:text-ink aria-[current=true]:bg-surface-2 aria-[current=true]:font-medium aria-[current=true]:text-ink max-md:min-h-11"
    >
      {label}
    </Link>
  );
  const list = (
    <section aria-labelledby="notes-list-title" className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface dark:border-transparent" data-testid="notes-list">
      <div className="group/head flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <h2 id="notes-list-title" className="section-label min-w-0 truncate">
          {title}
          {total !== null && <span data-testid="notes-list-total">{` · ${total === 1 ? "1 Notiz" : `${total} Notizen`}`}</span>}
        </h2>
        <div className="flex flex-wrap items-center gap-1">
          <nav aria-label="Sortierung" className={`flex items-center gap-0.5 ${SELECT_HIDE}`}>
            {sortLink("geaendert", "Zuletzt geändert")}
            {sortLink("titel", "Titel")}
          </nav>
          {newHref && (
            <Link href={newHref} className={`ml-1 flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-accent-700 hover:bg-surface-2 max-md:min-h-11 ${SELECT_HIDE}`} data-testid="notes-list-new">
              <PlusIcon size={14} />
              Notiz
            </Link>
          )}
          <SelectModeButton />
        </div>
      </div>
      {inboxNewCount !== null && (
        <div className="border-b border-line px-4 py-2">
          <InboxFilter
            newCount={inboxNewCount}
            showingNew={state.nurNeues}
            hrefNew={notesBrowserHref({ ...state, nurNeues: true, seite: 1 })}
            hrefAll={notesBrowserHref({ ...state, nurNeues: false, seite: 1 })}
          />
        </div>
      )}
      {items.length === 0 ? (
        <p className="muted px-4 py-6 text-sm" data-testid="notes-list-empty">
          {state.nurNeues ? "Nichts Neues im Eingang — alles gesichtet oder einsortiert." : total === null ? "Noch keine Notizen." : "Hier gibt es noch keine Notizen."}
        </p>
      ) : (
        <ul className="divide-y divide-line" data-testid="note-browser-list">
          {items.map((n) => {
            const label = placeOf?.(n) ?? null;
            const meta = [
              // Checkliste: offene Kästchen sind keine Aufgaben (stehen nicht unter „Aufgaben“).
              n.checklist ? `Checkliste${n.openTasks > 0 ? ` · ${n.openTasks} offen` : ""}` : null,
              !n.checklist && n.openTasks > 0 ? (n.openTasks === 1 ? "1 Aufgabe" : `${n.openTasks} Aufgaben`) : null,
              n.attachments > 0 ? (n.attachments === 1 ? "1 Anhang" : `${n.attachments} Anhänge`) : null,
            ].filter(Boolean);
            return (
              <SelectableItem key={n.id} item={{ type: "note", id: n.id, title: n.title }} className="group/row">
                <Link
                  href={notesBrowserHref({ ...state, notiz: n.id })}
                  aria-current={state.notiz === n.id ? "page" : undefined}
                  className="flex flex-col gap-1 px-4 py-3 hover:bg-surface-2/60 aria-[current=page]:bg-accent-50 group-data-[selected=false]/row:aria-[current=page]:bg-transparent"
                  data-testid="note-browser-item"
                  data-note-id={n.id}
                >
                  <span className="font-semibold text-ink [overflow-wrap:anywhere]">
                    {n.title}
                    {inboxStates.get(n.id) === "new" && <InboxNewBadge className="ml-1.5 align-middle" />}
                  </span>
                  {n.excerpt && <span className="line-clamp-2 text-[0.8125rem] leading-snug text-muted">{n.excerpt}</span>}
                  <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                    {label && (
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <ProjectTile color={label.projectColor} size="dot" />
                        <span className="truncate">
                          {label.projectName}
                          {label.topicName ? ` › ${label.topicName}` : ""}
                        </span>
                        <span aria-hidden="true">·</span>
                      </span>
                    )}
                    <time dateTime={n.updatedAt.toISOString()} title={formatDateTime(n.updatedAt)}>
                      {relativeTime(n.updatedAt, now)}
                    </time>
                    {meta.map((m) => (
                      <span key={m}>· {m}</span>
                    ))}
                  </span>
                  <ResurfaceListBadge current={resurfaces.get(n.id)} className="self-start" />
                  {n.tags.length > 0 && (
                    // Kein Link im Link: Die Etiketten führen erst auf der Notiz selbst zur Stichwort-Seite.
                    <span className="flex flex-wrap gap-1" data-testid="note-browser-tags">
                      {n.tags.slice(0, 4).map((t) => (
                        <Badge key={t} tone="accent" size="sm">
                          {t}
                        </Badge>
                      ))}
                      {n.tags.length > 4 && <span className="text-[0.6875rem] text-muted">+{n.tags.length - 4}</span>}
                    </span>
                  )}
                </Link>
              </SelectableItem>
            );
          })}
        </ul>
      )}
      {page.pages > 1 && (
        <div className="border-t border-line px-3 py-2.5">
          <Pager page={page} compact href={(seite) => notesBrowserHref({ ...state, seite })} />
        </div>
      )}
      {archive && (
        <div className="border-t border-line px-4 py-1">
          <Link href={archive.href} className="link inline-flex min-h-11 items-center text-sm text-muted" data-testid="notes-list-archive">
            Archiv ({archive.count})
          </Link>
        </div>
      )}
    </section>
  );
  if (!place) return list;
  return (
    // `key`: Ein anderer Ort beginnt ohne Auswahl; beim Blättern und Filtern am selben Ort bleibt der Modus an.
    <SelectionProvider
      key={`${place.projectId}:${place.topicId ?? ""}`}
      kind="note"
      items={items.map((n) => ({ type: "note", id: n.id, title: n.title }))}
      current={place}
      enabled={canEdit}
      inbox={inboxNewCount !== null}
      archive="archive"
      page={page.page}
      pages={page.pages}
      narrow
    >
      {list}
    </SelectionProvider>
  );
}
