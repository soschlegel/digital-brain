"use client";

import { useState } from "react";

/**
 * Eingeklapptes Anlege-Formular: ein Knopf „+ Topic“, „+ Aufgabe“ … öffnet
 * das Formular darunter. `<details>` statt Zustand in React — geht ohne
 * JavaScript, und nach einer Fehlermeldung bleibt es offen: React fasst das
 * vom Browser gesetzte `open` nicht an, weil der Wert hier nur beim ersten
 * Rendern gilt. Ohne vorhandene Einträge startet es offen (`defaultOpen`)
 * und klappt auch nach dem ersten Anlegen nicht von selbst zu.
 */
export function CreateDisclosure({
  label,
  defaultOpen = false,
  testId,
  className = "",
  panelClassName = "card mt-3 max-w-xl",
  children,
}: {
  /** Sichtbarer Knopf, z. B. „+ Topic“. */
  label: string;
  defaultOpen?: boolean;
  testId?: string;
  className?: string;
  panelClassName?: string;
  children: React.ReactNode;
}) {
  const [initiallyOpen] = useState(defaultOpen);
  return (
    <details className={`group ${className}`} open={initiallyOpen || undefined} data-testid={testId}>
      <summary className="btn inline-flex w-fit cursor-pointer list-none items-center gap-1 group-open:bg-bg [&::-webkit-details-marker]:hidden">
        {label}
        <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" className="transition-transform group-open:rotate-180">
          <path d="m5 8 5 5 5-5" />
        </svg>
      </summary>
      <div className={panelClassName}>{children}</div>
    </details>
  );
}
