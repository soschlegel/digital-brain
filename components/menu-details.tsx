"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { fitMenu, MENU_GAP } from "./menu-fit";

const CloseContext = createContext<(() => void) | null>(null);

/**
 * Schließt das umgebende `MenuDetails` und gibt den Fokus an seinen Knopf
 * zurück — für Formulare im Menü nach erfolgreicher Aktion. `null` außerhalb
 * eines Menüs.
 */
export function useMenuClose(): (() => void) | null {
  return useContext(CloseContext);
}

/** Ab hier schwebt das Menü im Fenster; schmaler scrollt die Seite (`menu-panel-clear-nav`, app/globals.css). */
const FIT_FROM = "(min-width: 640px)";

/** Richtung und Höhe an den Platz im Fenster anpassen (components/menu-fit.ts). */
function placePanel(details: HTMLDetailsElement, panel: HTMLElement) {
  const st = panel.style;
  // Erst zurücksetzen: Gemessen wird die natürliche Höhe.
  for (const p of ["top", "bottom", "margin-top", "margin-bottom", "max-height", "overflow-y", "overscroll-behavior"]) st.removeProperty(p);
  const summary = details.querySelector("summary");
  if (!details.open || !summary || !window.matchMedia(FIT_FROM).matches) return;
  const button = summary.getBoundingClientRect();
  const fit = fitMenu({ buttonTop: button.top, buttonBottom: button.bottom, windowHeight: window.innerHeight, menuHeight: panel.offsetHeight });
  if (fit.up) {
    st.top = "auto";
    st.bottom = "100%";
    st.marginTop = "0";
    st.marginBottom = `${MENU_GAP}px`;
  }
  // Nur bei Bedarf scrollen: Sonst schnitte ein kurzes Menü die Ortswahl darin ab, die darüber hinausragt.
  if (fit.maxHeight !== null) {
    st.maxHeight = `${fit.maxHeight}px`;
    st.overflowY = "auto";
    st.setProperty("overscroll-behavior", "contain");
  }
}

/**
 * Aufklappmenü auf Basis von `<details>/<summary>`: Ohne JavaScript klappt
 * es trotzdem auf und zu. Mit JavaScript schließt es bei Escape (Fokus
 * zurück auf den Knopf), beim Klick daneben und nach dem Navigieren.
 * `aria-expanded` am Knopf folgt dem Zustand, damit Screenreader ihn auch
 * dort ansagen, wo `<summary>` es nicht von selbst tut.
 *
 * `fitWindow` (Menüs, die unter dem Knopf aufklappen): Ab Tablet-Breite
 * bleibt das Menü ganz im Fenster — es scrollt in sich oder öffnet nach oben.
 */
export function MenuDetails({
  summary,
  summaryClassName,
  summaryLabel,
  panelClassName,
  className = "relative",
  testId,
  fitWindow = false,
  children,
}: {
  summary: ReactNode;
  summaryClassName: string;
  /** Zugänglicher Name, falls der sichtbare Inhalt nicht reicht (z. B. nur eine Initiale). */
  summaryLabel?: string;
  panelClassName: string;
  className?: string;
  testId?: string;
  fitWindow?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const panel = useRef<HTMLDivElement>(null);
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

  const close = useCallback(() => {
    const d = ref.current;
    if (!d?.open) return;
    d.open = false;
    d.querySelector("summary")?.focus();
  }, []);

  useEffect(() => {
    if (!fitWindow || !open) return;
    const place = () => {
      if (ref.current && panel.current) placePanel(ref.current, panel.current);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [fitWindow, open]);

  return (
    <details ref={ref} className={className} data-testid={testId} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={`${summaryClassName} cursor-pointer list-none [&::-webkit-details-marker]:hidden`} aria-expanded={open} aria-label={summaryLabel}>
        {summary}
      </summary>
      <div ref={panel} className={panelClassName}>
        <CloseContext.Provider value={close}>{children}</CloseContext.Provider>
      </div>
    </details>
  );
}
