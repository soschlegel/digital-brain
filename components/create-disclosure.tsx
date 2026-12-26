"use client";

import { useState } from "react";

export function DisclosureChevron({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
      <path d="m5 8 5 5 5-5" />
    </svg>
  );
}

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
  summaryClassName = "btn inline-flex w-fit group-open:bg-bg",
  chevronClassName = "",
  children,
}: {
  /** Sichtbarer Knopf, z. B. „+ Topic“. */
  label: string;
  defaultOpen?: boolean;
  testId?: string;
  className?: string;
  panelClassName?: string;
  /** Aussehen des Knopfs (im Kopf eines Reiters als Hauptaktion, components/ui/section-header.tsx). */
  summaryClassName?: string;
  chevronClassName?: string;
  children: React.ReactNode;
}) {
  const [initiallyOpen] = useState(defaultOpen);
  return (
    <details className={`group ${className}`} open={initiallyOpen || undefined} data-testid={testId}>
      <summary className={`${summaryClassName} cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden`}>
        {label}
        <DisclosureChevron className={`transition-transform group-open:rotate-180 ${chevronClassName}`} />
      </summary>
      <div className={panelClassName}>{children}</div>
    </details>
  );
}
