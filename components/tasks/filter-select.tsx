"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

/**
 * Auswahlfeld eines Filters der Sammelseite „Aufgaben“. Jede Option kennt
 * ihre fertige Adresse (gebaut auf dem Server aus `taskFilterHref`); die
 * Auswahl navigiert dorthin. `push` statt `replace`, damit der Zurück-Knopf
 * den vorigen Filter wiederherstellt.
 */
export function FilterSelect({
  id,
  label,
  value,
  options,
  testId,
}: {
  id: string;
  label: string;
  value: string;
  options: Array<{ value: string; label: string; href: string }>;
  testId?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <label htmlFor={id} className="flex min-w-0 flex-col gap-1 text-xs text-muted">
      {label}
      <select
        id={id}
        className="input min-w-0 text-ink"
        value={value}
        aria-busy={pending || undefined}
        data-testid={testId}
        onChange={(e) => {
          const target = options.find((o) => o.value === e.target.value);
          if (target) start(() => router.push(target.href));
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Filter der Sammelseite: am Handy hinter einem Knopf „Filter“ eingeklappt
 * (die Liste soll gleich oben beginnen), mit der Zahl aktiver Filter am
 * Knopf; ab Tablet-Breite immer offen und ohne Knopf. Der Zustand bleibt beim
 * Filtern erhalten (gleiche Seite, nur andere Adresse).
 */
export function FilterPanel({ active, before, children }: { active: number; /** Steht in derselben Zeile vor dem Knopf (z. B. „+ Aufgabe“). */ before?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <>
      <div className="flex flex-wrap items-start gap-2">
      {before}
      <button
        type="button"
        className="btn min-h-11 w-fit sm:hidden"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        data-testid="tasks-filter-toggle"
      >
        Filter
        {active > 0 ? (
          <span className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-accent-600 px-1.5 text-xs font-semibold text-white">
            {active}
            <span className="sr-only">{active === 1 ? " aktiver Filter" : " aktive Filter"}</span>
          </span>
        ) : (
          <span className="sr-only"> (keine aktiven Filter)</span>
        )}
        <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" className={`transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="m5 8 5 5 5-5" />
        </svg>
      </button>
      </div>
      <div id={panelId} className={`flex min-w-0 flex-col gap-3 ${open ? "" : "max-sm:hidden"}`} data-testid="tasks-filter-panel">
        {children}
      </div>
    </>
  );
}
