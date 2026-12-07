"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Aufklappmenü auf Basis von `<details>/<summary>`: Ohne JavaScript klappt
 * es trotzdem auf und zu. Mit JavaScript schließt es bei Escape (Fokus
 * zurück auf den Knopf), beim Klick daneben und nach dem Navigieren.
 * `aria-expanded` am Knopf folgt dem Zustand, damit Screenreader ihn auch
 * dort ansagen, wo `<summary>` es nicht von selbst tut.
 */
export function MenuDetails({
  summary,
  summaryClassName,
  summaryLabel,
  panelClassName,
  className = "relative",
  testId,
  children,
}: {
  summary: ReactNode;
  summaryClassName: string;
  /** Zugänglicher Name, falls der sichtbare Inhalt nicht reicht (z. B. nur eine Initiale). */
  summaryLabel?: string;
  panelClassName: string;
  className?: string;
  testId?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const d = ref.current;
      if (d?.open && !d.contains(e.target as Node)) d.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      const d = ref.current;
      // Hat ein Feld im Menü Escape schon selbst behandelt (z. B. die Ortswahl schließt), bleibt das Menü offen.
      if (e.key !== "Escape" || e.defaultPrevented || !d?.open) return;
      d.open = false;
      d.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <details ref={ref} className={className} data-testid={testId} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={`${summaryClassName} cursor-pointer list-none [&::-webkit-details-marker]:hidden`} aria-expanded={open} aria-label={summaryLabel}>
        {summary}
      </summary>
      <div className={panelClassName}>{children}</div>
    </details>
  );
}
