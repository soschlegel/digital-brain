"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * Wohin der Fokus geht, wenn eine Zeile verschwindet: nächste Zeile, sonst
 * die davor, sonst die Überschrift des Abschnitts. „Wieder da“ verschwindet
 * mit der letzten Zeile ganz — dann die nächste Überschrift der Seite, damit
 * es mit Tab dort weitergeht, wo man war.
 */
function focusCandidates(row: HTMLElement): Array<() => HTMLElement | null | undefined> {
  const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="resurface-item"]'));
  const at = rows.indexOf(row);
  // Über die Id suchen: Rückt eine Zeile aus „n weitere“ nach, entsteht ihr Element neu.
  const ids = [...rows.slice(at + 1), ...rows.slice(0, at).reverse()].map((r) => r.dataset.id);
  const headings = Array.from(document.querySelectorAll<HTMLElement>("main h1, main h2"));
  const after = headings.filter((h) => row.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING);
  return [
    ...ids.map((id) => () => document.querySelector<HTMLElement>(`[data-testid="resurface-item"][data-id="${CSS.escape(id ?? "")}"] a`)),
    ...[row.closest("section")?.querySelector<HTMLElement>("h2"), ...after, headings[0]].map((h) => () => h),
  ];
}

/**
 * Zeile unter „Wieder da“. „Gesehen“ und „Später“ entfernen sie samt dem
 * gedrückten Knopf; der Fokus fiele auf die Seite selbst, und mit der
 * Tastatur finge man oben wieder an.
 */
export function ResurfaceItemRow({ id, children }: { id: string; children: ReactNode }) {
  const ref = useRef<HTMLLIElement>(null);
  const sent = useRef(false);
  useLayoutEffect(() => {
    const row = ref.current;
    // Aufräumen läuft, solange die Zeile noch im Dokument steht.
    return () => {
      if (!row || !sent.current) return;
      const candidates = focusCandidates(row);
      requestAnimationFrame(() => {
        // Schon woanders weitergearbeitet: nichts wegnehmen.
        if (document.activeElement && document.activeElement !== document.body) return;
        for (const find of candidates) {
          const el = find();
          if (!el?.isConnected || !el.checkVisibility()) continue;
          if (el.tabIndex < 0) el.tabIndex = -1;
          el.focus({ preventScroll: el.tabIndex < 0 });
          return;
        }
      });
    };
  }, []);
  return (
    <li ref={ref} className="px-4 py-3" data-testid="resurface-item" data-id={id} onSubmit={() => (sent.current = true)}>
      {children}
    </li>
  );
}
