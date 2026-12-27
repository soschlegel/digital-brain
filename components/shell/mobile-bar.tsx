"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { SidebarProject } from "@/lib/navigation/service";

import { CloseIcon, MenuIcon, SearchIcon } from "./icons";
import { useSeenPlaces } from "./places";
import { ProjectTree } from "./project-tree";
import { openQuickSwitcherFromLink } from "./quick-switcher";
import { NavRows, type ShellNavItem } from "./sidebar";

/**
 * Kopfzeile am Handy (unter Tablet-Breite): links der Knopf für den
 * Projektbaum als Schublade, Logo, rechts die Suche. Die Schublade ist ein
 * modaler `<dialog>`: Der Browser hält den Fokus darin (Rest inert),
 * Escape schließt, Tippen daneben ebenfalls; danach geht der Fokus an den
 * Knopf zurück.
 */
export function MobileBar({ projects, items }: { projects: SidebarProject[]; items: ShellNavItem[] }) {
  const pathname = usePathname();
  const ansicht = useSearchParams().get("ansicht");
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { current, projectNew, topicNew } = useSeenPlaces(projects);
  const anyNew = projects.some(projectNew);

  // Nach dem Navigieren (Tippen auf ein Projekt) zu — auch zwischen ruhiger und ganzer Übersicht (gleicher Pfad).
  useEffect(() => {
    dialog.current?.close();
  }, [pathname, ansicht]);

  function show() {
    dialog.current?.showModal();
    setOpen(true);
  }

  return (
    <header className="mobile-bar sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-sidebar/95 px-[max(0.75rem,env(safe-area-inset-left))] pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur sm:hidden" data-testid="mobile-bar">
      <button
        ref={opener}
        type="button"
        onClick={show}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="projekt-schublade"
        className="relative flex h-11 w-11 items-center justify-center rounded-[10px] bg-surface text-ink"
        data-testid="drawer-open"
      >
        <MenuIcon />
        <span className="sr-only">Projekte öffnen{anyNew ? " (Neues seit deinem letzten Besuch)" : ""}</span>
        {anyNew && <span aria-hidden="true" className="absolute right-2 top-2 h-[7px] w-[7px] rounded-full bg-accent-500" />}
      </button>
      <Link href="/" className="flex min-h-11 min-w-0 flex-1 items-center gap-2 font-semibold">
        {/* eslint-disable-next-line @next/next/no-img-element -- kleines statisches Icon */}
        <img src="/icons/icon.svg" alt="" width={24} height={24} className="h-6 w-6 rounded-md" />
        <span className="truncate">Digital Brain</span>
      </Link>
      {/* Lupe: öffnet den Schnellwechsler als Vollbild; ohne JavaScript führt sie zur Suche. */}
      <Link
        href="/suche"
        onClick={openQuickSwitcherFromLink}
        aria-haspopup="dialog"
        className="flex h-11 w-11 items-center justify-center rounded-[10px] bg-surface text-ink"
        data-testid="mobile-search"
      >
        <SearchIcon />
        <span className="sr-only">Suchen oder springen</span>
      </Link>

      <dialog
        ref={dialog}
        id="projekt-schublade"
        aria-label="Navigation"
        aria-modal="true"
        onClose={() => {
          setOpen(false);
          opener.current?.focus();
        }}
        // Tippen auf den abgedunkelten Rand: Das Ereignis trifft den Dialog selbst, nicht seinen Inhalt.
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
        // overflow-hidden: Der Dialog selbst darf nicht scrollen (sonst rutscht die Fläche weg) — gescrollt wird nur innen.
        className="m-0 h-dvh max-h-none w-[min(20rem,85vw)] max-w-none overflow-hidden bg-transparent p-0 text-ink backdrop:bg-black/55"
        data-testid="drawer"
      >
        <div className="relative flex h-full flex-col gap-2 overflow-y-auto overscroll-contain border-r border-line bg-sidebar px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
          <div className="flex items-center justify-between gap-2 pl-2.5">
            <span className="font-semibold">Navigation</span>
            <button type="button" onClick={() => dialog.current?.close()} className="flex min-h-11 items-center gap-1.5 rounded-lg bg-surface-2 px-3 text-sm" data-testid="drawer-close">
              <CloseIcon size={16} />
              Schließen
            </button>
          </div>
          {/* Dieselben Bereiche wie in der Seitenleiste am Desktop — die Leiste unten zeigt nur die ersten davon. */}
          {open && (
            <nav aria-label="Bereiche" className="flex flex-col gap-0.5 [&>a]:min-h-11" data-testid="drawer-nav">
              <NavRows items={items} pathname={pathname} ansicht={ansicht} />
            </nav>
          )}
          {/* Nur geöffnet im DOM: Sonst stünde jeder Eintrag doppelt (Leiste und Schublade). */}
          {open && <ProjectTree projects={projects} current={current} projectNew={projectNew} topicNew={topicNew} idPrefix="schublade" rowActions={false} />}
        </div>
      </dialog>
    </header>
  );
}
