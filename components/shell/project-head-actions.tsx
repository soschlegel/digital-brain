"use client";

import { useEffect, useId, useRef, useState } from "react";

import { HideButton } from "./hide-button";
import { PinButton } from "./pin-button";

/**
 * „Anheften“ und „Ausblenden“ im Projektkopf: ab Tablet-Breite nebeneinander
 * im Kopf, am Handy hinter „…“ — selten gebraucht, kosteten sie dort auf
 * jedem Reiter eine eigene Zeile. Ein Zustand statt `<details>`, damit es die
 * Knöpfe nur einmal gibt und sie breit ohne Aufklappen dastehen; beide
 * brauchen ohnehin JavaScript.
 */
export function ProjectHeadActions({ projectId, projectName, pinned, hidden, className = "" }: { projectId: string; projectName: string; pinned: boolean; hidden: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className={`relative sm:contents ${className}`}>
      <button
        ref={button}
        type="button"
        aria-label="Mehr zu diesem Projekt"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 w-11 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink sm:hidden"
        data-testid="project-head-more"
      >
        <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="currentColor">
          <circle cx="4" cy="10" r="1.6" />
          <circle cx="10" cy="10" r="1.6" />
          <circle cx="16" cy="10" r="1.6" />
        </svg>
      </button>
      <div
        id={panelId}
        className={`sm:contents ${open ? "max-sm:absolute max-sm:right-0 max-sm:top-full max-sm:z-30 max-sm:mt-1 max-sm:flex max-sm:w-max max-sm:flex-col max-sm:gap-2 max-sm:rounded-lg max-sm:border max-sm:border-line max-sm:bg-surface max-sm:p-3 max-sm:shadow-lg" : "max-sm:hidden"}`}
      >
        <PinButton projectId={projectId} pinned={pinned} />
        <HideButton projectId={projectId} projectName={projectName} hidden={hidden} />
      </div>
    </div>
  );
}
