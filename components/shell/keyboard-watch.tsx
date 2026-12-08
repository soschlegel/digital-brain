"use client";

import { useEffect } from "react";

/**
 * Merkt am <html>, ob die Bildschirmtastatur offen ist (`data-tastatur="offen"`).
 * Die untere Leiste blendet sich nur dann aus (app/globals.css).
 *
 * Warum nicht über `:focus`: Ein Feld kann den Fokus haben, ohne dass eine
 * Tastatur zu sehen ist — die Suche setzt ihn beim Öffnen selbst, und unter
 * Android bleibt er stehen, wenn man die Tastatur mit „Zurück“ schließt. Die
 * Leiste blieb dann grundlos verschwunden. Die Tastatur verkleinert dagegen
 * verlässlich den sichtbaren Bereich (`visualViewport`).
 */
export function KeyboardWatch() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const update = () => {
      // Tastaturen sind deutlich höher als Adress- und Werkzeugleisten des Browsers.
      const open = window.innerHeight - vv.height > 150;
      if (open) root.dataset.tastatur = "offen";
      else delete root.dataset.tastatur;
    };
    update();
    vv.addEventListener("resize", update);
    return () => {
      vv.removeEventListener("resize", update);
      delete root.dataset.tastatur;
    };
  }, []);
  return null;
}
