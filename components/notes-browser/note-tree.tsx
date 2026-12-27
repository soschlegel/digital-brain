import Link from "next/link";

import { ArchivedBadge } from "@/components/archived-badge";
import { ChevronIcon, LockIcon, PlusIcon, SearchIcon } from "@/components/shell/icons";
import { ProjectTile } from "@/components/shell/project-color";
import type { NoteTreeProject } from "@/lib/content/note-browser";
import { notesBrowserHref, type NoteSort } from "@/lib/content/note-browser-url";

const PLACE =
  "flex min-h-9 min-w-0 items-center gap-2 rounded-lg px-2.5 text-sm text-ink/85 hover:bg-surface-2 hover:text-ink aria-[current=page]:bg-accent-50 aria-[current=page]:font-medium aria-[current=page]:text-accent-700 max-md:min-h-12 max-md:text-base";

/** Zahl am Eintrag: sichtbar als Ziffer, für Screenreader als Text (der Name des Links bleibt kurz). */
function Count({ n }: { n: number }) {
  return (
    <span className="ml-auto shrink-0 pl-2 text-xs text-muted" data-testid="tree-count">
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{n === 1 ? ", 1 Notiz" : `, ${n} Notizen`}</span>
    </span>
  );
}

/**
 * Erste Spalte der Notizen-Ansicht: Suchfeld, Projekte (aufklappbar, ohne
 * JavaScript über `<details>`) mit „Direkt am Projekt“ und den sichtbaren
 * Topics samt Zahl der lesbaren Notizen. Aufgeklappt ist nur das gewählte
 * Projekt (aus der Adresse); „Direkt am Projekt“ steht nur, wo dort Notizen
 * liegen, die Person gerade dort ist oder es keine Topics gibt; „+ Topic“
 * nur am gewählten Projekt, wenn die Person verwalten darf. Die Einträge
 * sind Links — der Zustand steht in der Adresse.
 */
export function NoteTree({
  tree,
  current,
  openProjectId = current?.projectId ?? null,
  sort,
}: {
  tree: NoteTreeProject[];
  current: { projectId: string; topicId: string | null } | null;
  /** Aufgeklappt (Standard: Projekt des gewählten Orts; ohne Ort das der geöffneten Notiz). */
  openProjectId?: string | null;
  sort: NoteSort;
}) {
  return (
    <div className="flex flex-col gap-3">
      {/* Durchsucht wird mit der vorhandenen Suche (Bedeutung und Wortlaut, nur Lesbares), eingeschränkt auf Notizen. */}
      <form action="/suche" method="get" role="search" className="relative">
        <label htmlFor="notes-search" className="sr-only">
          Alle Notizen durchsuchen
        </label>
        <SearchIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input id="notes-search" name="q" type="search" required enterKeyHint="search" placeholder="Alle Notizen durchsuchen" className="input w-full pl-9 text-sm" />
        <input type="hidden" name="typ" value="NOTE" />
      </form>

      <Link
        href={notesBrowserHref({ sort })}
        aria-current={current === null ? "page" : undefined}
        className={`${PLACE} max-md:hidden`}
        data-testid="tree-recent"
      >
        Zuletzt geändert
        <span className="sr-only"> (alle Orte)</span>
      </Link>

      <div className="flex flex-col gap-1">
        <h2 className="section-label px-2.5 py-1">Projekte</h2>
        {tree.length === 0 ? (
          <p className="muted px-2.5 text-sm">Noch keine Projekte.</p>
        ) : (
          <>
            <TreeList projects={tree.filter((p) => !p.hidden)} current={current} openProjectId={openProjectId} sort={sort} testId="note-tree" />
            {tree.some((p) => p.hidden) && (
              // Ausgeblendete (nur für mich) hinter einem eigenen Schalter — ohne JavaScript per <details>; offen, wenn man gerade darin ist.
              <details open={tree.some((p) => p.hidden && p.id === openProjectId)} className="group/hidden mt-2" data-testid="tree-hidden">
                <summary className={`${PLACE} cursor-pointer list-none text-muted [&::-webkit-details-marker]:hidden`}>
                  <ChevronIcon className="-ml-1 transition-transform group-open/hidden:rotate-90" />
                  Ausgeblendete zeigen ({tree.filter((p) => p.hidden).length})
                </summary>
                <TreeList projects={tree.filter((p) => p.hidden)} current={current} openProjectId={openProjectId} sort={sort} testId="note-tree-hidden" />
              </details>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function TreeList({
  projects,
  current,
  openProjectId,
  sort,
  testId,
}: {
  projects: NoteTreeProject[];
  current: { projectId: string; topicId: string | null } | null;
  openProjectId: string | null;
  sort: NoteSort;
  testId: string;
}) {
  return (
          <ul className="flex flex-col gap-0.5" data-testid={testId}>
            {projects.map((p) => {
              const here = current?.projectId === p.id;
              const open = openProjectId === p.id;
              const showDirect = p.direct && (p.direct.count > 0 || (here && current?.topicId === null) || p.topics.length === 0);
              return (
                <li key={p.id} data-testid="tree-project" data-slug={p.slug}>
                  <details open={open} className="group/proj">
                    <summary className={`${PLACE} cursor-pointer list-none font-semibold text-ink [&::-webkit-details-marker]:hidden`}>
                      <ChevronIcon className="-ml-1 text-muted transition-transform group-open/proj:rotate-90" />
                      <ProjectTile color={p.color} icon={p.icon} name={p.name} />
                      <span className="truncate">{p.name}</span>
                      {p.archived && <ArchivedBadge compact />}
                      {p.isPrivate && (
                        <span className="text-muted" title="Privat">
                          <LockIcon size={14} />
                          <span className="sr-only"> (privat)</span>
                        </span>
                      )}
                      <Count n={p.total} />
                    </summary>
                    <ul className="mt-0.5 flex flex-col gap-0.5 pl-6">
                      {showDirect && p.direct && (
                        <li>
                          <Link
                            href={notesBrowserHref({ ort: { projectSlug: p.slug, topicSlug: null }, sort })}
                            aria-current={here && current?.topicId === null ? "page" : undefined}
                            className={`${PLACE} italic`}
                            data-testid="tree-place"
                            data-ort={p.slug}
                          >
                            <span className="truncate">Direkt am Projekt</span>
                            <Count n={p.direct.count} />
                          </Link>
                        </li>
                      )}
                      {/* Archivierte Topics (Regel 7a) nur, wenn man gerade darin steht — sonst über die Projektübersicht. */}
                      {p.topics.filter((t) => !t.archived || current?.topicId === t.id).map((t) => (
                        <li key={t.id}>
                          <Link
                            href={notesBrowserHref({ ort: { projectSlug: p.slug, topicSlug: t.slug }, sort })}
                            aria-current={current?.topicId === t.id ? "page" : undefined}
                            className={PLACE}
                            data-testid="tree-place"
                            data-ort={`${p.slug}/${t.slug}`}
                          >
                            <span className="truncate">{t.name}</span>
                            {t.archived && <ArchivedBadge compact />}
                            <Count n={t.count} />
                          </Link>
                        </li>
                      ))}
                      {p.canManage && open && (
                        <li>
                          <Link href={`/projekte/${encodeURIComponent(p.slug)}?neu=topic#topics`} className={`${PLACE} text-muted`} data-testid="tree-new-topic">
                            <PlusIcon size={14} />
                            <span>
                              Topic<span className="sr-only"> in {p.name} anlegen</span>
                            </span>
                          </Link>
                        </li>
                      )}
                    </ul>
                  </details>
                </li>
              );
            })}
          </ul>
  );
}
