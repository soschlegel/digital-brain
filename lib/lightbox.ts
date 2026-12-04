/**
 * Markierung für Bilder, die sich per Klick groß öffnen (components/lightbox.tsx).
 * Eigene Datei ohne "use client", damit auch Server-Komponenten (Markdown
 * einer Notiz) die Attribute setzen können.
 */
export const LIGHTBOX_ATTR = "data-lightbox";
/** Optional: Adresse für „Original öffnen“, wenn sie sich vom angezeigten `src` unterscheidet. */
export const LIGHTBOX_ORIGINAL_ATTR = "data-lightbox-original";

/** Attribute für ein `<img>`, das sich groß öffnen lässt (Klick, Enter, Leertaste). */
export function lightboxProps(original?: string) {
  return {
    [LIGHTBOX_ATTR]: "",
    ...(original ? { [LIGHTBOX_ORIGINAL_ATTR]: original } : {}),
    tabIndex: 0,
    "aria-haspopup": "dialog" as const,
    title: "Groß ansehen",
  };
}
