"use client";

import { useId, useState, type ReactNode } from "react";

/**
 * Filter der Suche (Ort, Archiv, Quellart). Am Handy hinter einem Knopf
 * „Filter“, damit die Treffer gleich unter dem Suchfeld beginnen; gesetzte
 * Filter stehen als kurze Zeile daneben, damit niemand sich über fehlende
 * Treffer wundert. Ab Tablet-Breite immer offen wie bisher. Die Felder
 * bleiben im DOM (nur ausgeblendet) und gehen mit dem Formular mit.
 */
export function SearchFilters({ active, children }: { active: string[]; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-w-0 items-center gap-2 sm:hidden">
        <button
          type="button"
          className="btn shrink-0 gap-1.5"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
          data-testid="search-filter-toggle"
        >
          Filter
          {active.length > 0 && (
            <span className="rounded-full bg-accent-600 px-1.5 text-xs font-semibold text-white" aria-label={`${active.length} aktiv`}>
              {active.length}
            </span>
          )}
          <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" className={open ? "rotate-180" : undefined}>
            <path d="m5 8 5 5 5-5" />
          </svg>
        </button>
        {!open && active.length > 0 && (
          <p className="min-w-0 truncate text-xs text-muted" data-testid="search-filter-summary">
            {active.join(" · ")}
          </p>
        )}
      </div>
      <div id={panelId} className={`flex-wrap items-end gap-3 text-sm ${open ? "flex" : "hidden sm:flex"}`} data-testid="search-filters">
        {children}
      </div>
    </div>
  );
}
