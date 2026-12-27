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

/** Schmal liegen Kopfzeile und untere Leiste fest über der Seite (wie `sm:` in den Klassen). */
const NARROW = "(max-width: 639.98px)";

/** Freier Bereich des Fensters: ohne Bildschirmtastatur, am Handy ohne Kopfzeile und untere Leiste (samt sicherem Bereich). */
function freeArea(narrow: boolean): { top: number; bottom: number } {
  const vv = window.visualViewport;
  // Hineingezoomt ist der sichtbare Ausschnitt auch kleiner — das ist keine Tastatur.
  const visible = vv && vv.scale < 1.01 ? vv.offsetTop + vv.height : window.innerHeight;
  const area = { top: 0, bottom: Math.min(window.innerHeight, visible) };
  if (!narrow) return area;
  const head = document.querySelector(".mobile-bar")?.getBoundingClientRect();
  const nav = document.querySelector(".bottom-nav")?.getBoundingClientRect();
  if (head?.height) area.top = Math.max(0, head.bottom);
  // Bei offener Tastatur ist die Leiste ausgeblendet (Höhe 0).
  if (nav?.height) area.bottom = Math.min(area.bottom, nav.top);
  return area;
}

/** Richtung und Höhe an den freien Platz anpassen (components/menu-fit.ts). */
function placePanel(details: HTMLDetailsElement, panel: HTMLElement) {
  if (!details.open) return;
  const st = panel.style;
  const scrolled = panel.scrollTop;
  // Erst zurücksetzen: Gemessen wird die natürliche Höhe.
  for (const p of ["top", "bottom", "margin-top", "margin-bottom", "max-height", "overflow-y", "overscroll-behavior", "touch-action"]) st.removeProperty(p);
  // Der Fortsatz unter dem Menü (app/globals.css) ist nur ohne JavaScript nötig.
  panel.dataset.fitted = "";
  const narrow = window.matchMedia(NARROW).matches;
  // Bezug ist der Kasten, an dem das Feld hängt — meist der Knopf, bei „Neue Version“ am Handy die ganze Knopfzeile.
  const anchor = (panel.offsetParent ?? details).getBoundingClientRect();
  const fit = fitMenu({ buttonTop: anchor.top, buttonBottom: anchor.bottom, ...freeArea(narrow), menuHeight: panel.offsetHeight });
  if (fit.up) {
    st.top = "auto";
    st.bottom = "100%";
    st.marginTop = "0";
    st.marginBottom = `${MENU_GAP}px`;
  }
  if (fit.maxHeight === null) {
    // Nichts zu scrollen: Ein Wischen auf dem Menü verschöbe sonst die Seite dahinter (`overscroll-behavior`
    // wirkt nur an Feldern, die selbst scrollen). Breit bleibt es frei, dort ragt die Ortswahl über das Menü hinaus.
    if (narrow) st.touchAction = "pinch-zoom";
    return;
  }
  // Nur bei Bedarf scrollen: Sonst schnitte ein kurzes Menü die Ortswahl darin ab, die darüber hinausragt.
  st.maxHeight = `${fit.maxHeight}px`;
  st.overflowY = "auto";
  if (!fit.beyond) st.setProperty("overscroll-behavior", "contain");
  panel.scrollTop = scrolled;
  // Die Tastatur hat das Menü verkleinert: Das Feld, in dem man schreibt, bleibt sichtbar.
  const active = document.activeElement;
  if (active && active !== panel && panel.contains(active)) {
    const hidden = active.getBoundingClientRect().bottom + MENU_GAP - panel.getBoundingClientRect().bottom;
    if (hidden > 0) panel.scrollTop += Math.ceil(hidden);
  }
}

/**
 * Aufklappmenü auf Basis von `<details>/<summary>`: Ohne JavaScript klappt
 * es trotzdem auf und zu. Mit JavaScript schließt es bei Escape (Fokus
 * zurück auf den Knopf), beim Klick daneben und nach dem Navigieren.
 * `aria-expanded` am Knopf folgt dem Zustand, damit Screenreader ihn auch
 * dort ansagen, wo `<summary>` es nicht von selbst tut.
 *
 * `fitWindow` (Menüs, die unter dem Knopf aufklappen): Das Menü bleibt ganz
 * im freien Bereich des Fensters (am Handy über der unteren Leiste) — es
 * scrollt in sich, ohne die Seite mitzunehmen, oder öffnet nach oben. Ohne
 * JavaScript verlängert es wie jedes `<details>` die Seite.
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
    // Wächst der Inhalt im offenen Menü (etwa eine Fehlermeldung), gilt eine neue Höhe.
    // Erst im nächsten Bild: Im Beobachter selbst die Größe zu ändern meldet der Browser als Fehler.
    let frame = 0;
    const grown = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    });
    if (panel.current) grown.observe(panel.current);
    const vv = window.visualViewport;
    window.addEventListener("resize", place);
    vv?.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(frame);
      grown.disconnect();
      window.removeEventListener("resize", place);
      vv?.removeEventListener("resize", place);
    };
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
