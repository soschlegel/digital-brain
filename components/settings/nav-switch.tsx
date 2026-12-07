"use client";

import { useFormStatus } from "react-dom";

function Track({ on, label, hintId, disabled }: { on: boolean; label: string; hintId: string; disabled: boolean }) {
  const { pending } = useFormStatus();
  // Während des Speicherns schon den neuen Zustand zeigen.
  const shown = pending ? !on : on;
  return (
    <button
      type="submit"
      role="switch"
      aria-checked={shown}
      aria-label={label}
      aria-describedby={hintId}
      disabled={disabled || pending}
      className="group flex h-11 w-14 shrink-0 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-500 disabled:cursor-not-allowed"
      data-testid="nav-switch"
    >
      <span
        aria-hidden="true"
        className={`relative block h-7 w-[3.25rem] rounded-full transition-colors ${shown ? "bg-accent-600" : "bg-line dark:bg-surface-2"} ${disabled ? "opacity-60" : ""}`}
      >
        <span className={`absolute top-[3px] h-[22px] w-[22px] rounded-full bg-white shadow transition-[left] ${shown ? "left-[27px]" : "left-[3px]"}`} />
      </span>
    </button>
  );
}

/**
 * Eine Zeile „Navigation“: Name, Erklärung, Schalter. Der Schalter ist ein
 * Knopf mit `role="switch"` in einem eigenen Formular — so funktioniert er
 * auch ohne JavaScript (Absenden schaltet um), mit Tastatur über Leertaste
 * und Enter. Feste Punkte (Übersicht) sind sichtbar, aber gesperrt.
 */
export function NavSwitchRow({
  navKey,
  label,
  hint,
  on,
  fixed,
  action,
}: {
  navKey: string;
  label: string;
  hint: string;
  on: boolean;
  fixed: boolean;
  action: (form: FormData) => Promise<void>;
}) {
  const hintId = `nav-hint-${navKey}`;
  return (
    <li className="flex items-center gap-3.5 px-4 py-2.5" data-testid="nav-switch-row" data-nav={navKey}>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[0.9375rem] font-medium">{label}</span>
        <span id={hintId} className="text-[0.8125rem] text-muted">
          {fixed ? `${hint} — immer sichtbar` : hint}
        </span>
      </span>
      <form action={action}>
        <input type="hidden" name="key" value={navKey} />
        <input type="hidden" name="on" value={on ? "0" : "1"} />
        <Track on={on} label={label} hintId={hintId} disabled={fixed} />
      </form>
    </li>
  );
}
