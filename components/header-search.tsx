"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** Tippt der Nutzer gerade in ein Eingabefeld? Dann gehört „/“ ihm. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/**
 * Kleines Suchfeld in der Kopfzeile (GET-Formular auf /suche — funktioniert
 * auch ohne JavaScript). „/“ (außerhalb von Eingabefeldern) und Strg+K bzw.
 * ⌘+K setzen den Fokus hinein.
 */
export function HeaderSearch() {
  const ref = useRef<HTMLInputElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current;
      // offsetParent null = ausgeblendet (schmales Fenster): Taste nicht schlucken.
      if (!el || el.offsetParent === null || e.defaultPrevented || e.isComposing) return;
      const ctrlK = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
      const slash = e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target);
      if (!ctrlK && !slash) return;
      e.preventDefault();
      el.focus();
      el.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Auf der Suchseite selbst steht das große Feld — dort nicht doppelt.
  if (pathname === "/suche") return null;

  return (
    // Schmal ausgeblendet: Dort führt „Suche“ in der unteren Leiste zur Suche,
    // und die Übersicht hat ihr eigenes Feld — die Kopfzeile bleibt eine Zeile.
    <form action="/suche" method="get" role="search" className="hidden min-w-[7rem] max-w-56 flex-1 sm:block" data-testid="header-search">
      <label htmlFor="header-search-q" className="sr-only">
        Suchen
      </label>
      <input
        ref={ref}
        id="header-search-q"
        name="q"
        type="search"
        className="input"
        placeholder="Suchen …  ( / )"
        maxLength={500}
        aria-keyshortcuts="/ Control+K Meta+K"
        enterKeyHint="search"
      />
    </form>
  );
}
