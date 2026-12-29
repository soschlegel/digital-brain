"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import { setPinAction } from "@/app/(app)/navigation-actions";
import { ArchivedBadge, HiddenBadge } from "@/components/archived-badge";
import { useLeaveGuard } from "@/components/leave-guard";
import type { SidebarProject } from "@/lib/navigation/service";

import { toggleProjectHidden } from "./hide-button";
import { ChevronIcon, EyeOffIcon, LockIcon, PinIcon, PlusIcon } from "./icons";
import type { Place } from "./places";
import { ProjectTile } from "./project-color";

const ROW = "flex min-h-9 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 text-sm text-ink/85 hover:bg-surface-2 hover:text-ink aria-[current=page]:bg-surface-2 aria-[current=page]:font-medium aria-[current=page]:text-ink";
const TOUCH = "max-sm:min-h-11";
/**
 * Nadel und Auge erst beim Überfahren bzw. Fokus — und zwar ohne Breite statt
 * nur unsichtbar: Unsichtbar hielten sie 4 rem frei, und lange Projektnamen
 * wurden trotz Platz gekürzt („Haus & Gar…“).
 */
const HOVER_ONLY =
  "sm:w-0 sm:overflow-hidden sm:opacity-0 sm:group-hover:w-8 sm:group-hover:opacity-100 sm:group-focus-within:w-8 sm:group-focus-within:opacity-100";

/** Kleiner Punkt „Neues seit deinem letzten Besuch“ — sichtbar als Punkt, für Screenreader als Text. */
export function NewDot() {
  return (
    <span className="ml-auto flex shrink-0 items-center" data-testid="new-dot">
      <span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-accent-500" />
      <span className="sr-only"> (Neues seit deinem letzten Besuch)</span>
    </span>
  );
}

/**
 * Anheften/Lösen. Name „Anheften“ bzw. „Lösen“, das Projekt hängt per
 * `aria-describedby` am Namen im Link — so taucht der Projektname nicht in
 * den Beschriftungen der Knöpfe auf (sonst träfen Suchen nach Feldnamen wie
 * „Ort“ jedes Projekt, dessen Name das Wort enthält).
 */
function PinButton({ project, nameId }: { project: SidebarProject; nameId: string }) {
  const [pending, start] = useTransition();
  useLeaveGuard(pending);
  const label = project.pinned ? "Lösen" : "Anheften";
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-describedby={nameId}
      aria-pressed={project.pinned}
      disabled={pending}
      onClick={() => start(async () => void (await setPinAction(project.id, !project.pinned)))}
      className={`flex h-9 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink aria-pressed:text-accent-700 ${HOVER_ONLY} ${TOUCH}`}
      data-testid="pin-toggle"
    >
      <PinIcon />
    </button>
  );
}

/**
 * Ausblenden bzw. Einblenden (nur für mich). Wie die Nadel beim
 * Überfahren/Fokus; der Projektname hängt per `aria-describedby` am Knopf.
 * Nach dem Ausblenden kommt eine Meldung mit „Rückgängig“.
 */
function HideToggle({ project, nameId }: { project: SidebarProject; nameId: string }) {
  const [pending, start] = useTransition();
  useLeaveGuard(pending);
  const label = project.hidden ? "Einblenden" : "Ausblenden";
  return (
    <button
      type="button"
      title={project.hidden ? "Einblenden" : "Ausblenden (nur für dich)"}
      aria-label={label}
      aria-describedby={nameId}
      disabled={pending}
      onClick={() => start(() => toggleProjectHidden(project, !project.hidden))}
      className={`flex h-9 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink ${HOVER_ONLY} ${TOUCH}`}
      data-testid="hide-toggle"
    >
      <EyeOffIcon />
    </button>
  );
}

/**
 * Projektbaum der Seitenleiste und der Schublade am Handy: Projekte mit
 * Farbkachel, aufklappbar zu ihren (sichtbaren) Topics, Punkt bei Neuem,
 * Anheften. Das aktuelle Projekt ist anfangs aufgeklappt.
 *
 * `rowActions={false}` (Schublade): ohne Auge und Nadel am Eintrag. Am Handy
 * standen sie dauerhaft direkt neben dem Pfeil zum Aufklappen — ein Fehltipp
 * blendete das Projekt aus. Beides gibt es im Projektkopf.
 */
export function ProjectTree({
  projects,
  current,
  projectNew,
  topicNew,
  idPrefix,
  rowActions = true,
}: {
  projects: SidebarProject[];
  current: Place | null;
  projectNew: (p: SidebarProject) => boolean;
  topicNew: (t: { id: string; hasNew: boolean }) => boolean;
  idPrefix: string;
  rowActions?: boolean;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const pinned = projects.filter((p) => p.pinned);
  // Ausgeblendete und archivierte fehlen — außer man steht gerade darin (dann dezent mit Etikett).
  const listed = projects.filter((p) => (!p.hidden && !p.archived) || current?.projectId === p.id);
  const isOpen = (p: SidebarProject) => open[p.id] ?? current?.projectId === p.id;
  // Archivierte Topics (Regel 7a) fehlen im Baum — außer man steht gerade darin (dann mit Etikett).
  const shownTopics = (p: SidebarProject) => p.topics.filter((t) => !t.archived || current?.topicId === t.id);

  return (
    <div className="flex flex-col gap-4">
      {pinned.length > 0 && (
        <div className="flex flex-col gap-0.5" data-testid="sidebar-pinned">
          <h2 className="section-label px-2.5 py-1">Angeheftet</h2>
          <ul className="flex flex-col gap-0.5">
            {pinned.map((p) => (
              <li key={p.id} className="group flex items-center">
                <Link href={`/projekte/${p.slug}`} className={`${ROW} ${TOUCH}`}>
                  <ProjectTile color={p.color} icon={p.icon} name={p.name} />
                  <span className="truncate" id={`${idPrefix}-pin-name-${p.id}`}>
                    {p.name}
                  </span>
                  {p.archived && <ArchivedBadge compact />}
                  {projectNew(p) && <NewDot />}
                </Link>
                {rowActions && <PinButton project={p} nameId={`${idPrefix}-pin-name-${p.id}`} />}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-col gap-0.5" data-testid="sidebar-projects">
        <h2 className="section-label px-2.5 py-1">Projekte</h2>
        <ul className="flex flex-col gap-0.5">
          {listed.map((p) => {
            const here = current?.projectId === p.id;
            const expanded = isOpen(p);
            const listId = `${idPrefix}-topics-${p.id}`;
            const muted = p.hidden || p.archived;
            return (
              <li key={p.id} data-testid="sidebar-project" data-slug={p.slug} className={muted ? "opacity-75" : undefined}>
                <div className="group flex items-center">
                  <Link
                    href={`/projekte/${p.slug}`}
                    aria-current={here && current?.topicId === null ? "page" : undefined}
                    className={`${ROW} ${TOUCH} ${here && current?.topicId ? "text-ink" : ""}`}
                  >
                    <ProjectTile color={p.color} icon={p.icon} name={p.name} />
                    <span className="truncate" id={`${idPrefix}-name-${p.id}`}>
                      {p.name}
                    </span>
                    {p.archived && <ArchivedBadge compact />}
                    {p.hidden && !p.archived && <HiddenBadge compact />}
                    {p.isPrivate && (
                      <span className="text-muted" title="Privat">
                        <LockIcon />
                        <span className="sr-only"> (privat)</span>
                      </span>
                    )}
                    {projectNew(p) && <NewDot />}
                  </Link>
                  {rowActions && <HideToggle project={p} nameId={`${idPrefix}-name-${p.id}`} />}
                  {rowActions && <PinButton project={p} nameId={`${idPrefix}-name-${p.id}`} />}
                  {shownTopics(p).length > 0 && (
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-controls={listId}
                      aria-label="Topics"
                      aria-describedby={`${idPrefix}-name-${p.id}`}
                      onClick={() => setOpen((o) => ({ ...o, [p.id]: !expanded }))}
                      className={`flex h-9 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink ${TOUCH}`}
                      data-testid="sidebar-expand"
                    >
                      <ChevronIcon className={`transition-transform ${expanded ? "rotate-90" : ""}`} />
                    </button>
                  )}
                </div>
                {shownTopics(p).length > 0 && (
                  <ul id={listId} hidden={!expanded} className={`mt-0.5 flex-col gap-0.5 ${expanded ? "flex" : "hidden"}`} data-testid="sidebar-topics">
                    {shownTopics(p).map((t) => (
                      <li key={t.id}>
                        <Link
                          href={`/projekte/${p.slug}/topics/${t.slug}`}
                          aria-current={current?.topicId === t.id ? "page" : undefined}
                          className={`${ROW} ${TOUCH} pl-[2.6rem] text-[0.8125rem] text-muted`}
                        >
                          <span className="truncate">{t.name}</span>
                          {t.archived && <ArchivedBadge compact />}
                          {topicNew(t) && <NewDot />}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
        <Link href="/projekte?neu=1" className={`${ROW} ${TOUCH} text-muted`} data-testid="sidebar-new-project">
          <PlusIcon size={16} className="mx-0.5" />
          <span>
            <span className="sr-only">Neues </span>Projekt
          </span>
        </Link>
      </div>
    </div>
  );
}
