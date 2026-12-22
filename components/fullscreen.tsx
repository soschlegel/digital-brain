"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Vollbild für Editoren und Betrachter (Notizen, Mermaid, Excalidraw, PDF):
 * kein Browser-Vollbild (Fullscreen-API), sondern eine Überlagerung über die
 * ganze Seite. Derselbe Baum bleibt gemountet — nur die Klassen des äußeren
 * Elements wechseln —, damit beim Umschalten nichts verloren geht
 * (ungespeicherter Text, Zeichnung, Scrollstand, Undo-Verlauf).
 *
 * Die Seite dahinter scrollt im Vollbild nicht; Esc beendet es.
 */

/**
 * Klassen der Überlagerung: deckt Kopfzeile und Navigation (z-40) ab und hält
 * die sicheren Ränder (Notch, Gestenleiste) frei. Innenabstand und Lücken
 * setzt der Aufrufer.
 */
export const FULLSCREEN_OVERLAY =
  "fixed inset-0 z-50 flex flex-col bg-bg pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[max(0.5rem,env(safe-area-inset-top))]";

/**
 * Entscheidung über ein Esc im Vollbild, getroffen in der Capture-Phase —
 * also bevor der Editor selbst die Taste sieht:
 * - `"exit"`: Vollbild sofort beenden.
 * - `"keep"`: Esc gehört dem Editor (z. B. Tastatur-Ausweg, laufende Eingabe).
 * - `undefined`: Standard — beenden, sofern niemand die Taste behandelt
 *   (`preventDefault`, etwa ein Dialog, der sich mit Esc schließt).
 */
export type EscapeDecision = "exit" | "keep" | undefined;

export function useFullscreen(options: { onEscape?: (e: KeyboardEvent) => EscapeDecision } = {}) {
  const [fullscreen, setFullscreen] = useState(false);
  const toggle = useCallback(() => setFullscreen((f) => !f), []);
  const onEscape = useRef(options.onEscape);
  useEffect(() => {
    onEscape.current = options.onEscape;
  });

  useEffect(() => {
    if (!fullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    let pending: ReturnType<typeof setTimeout> | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      const decision = onEscape.current?.(e);
      if (decision === "keep") return;
      if (decision === "exit") {
        setFullscreen(false);
        return;
      }
      // Erst nach dem Zustellen entscheiden: Hat ein innerer Empfänger die
      // Taste behandelt, bleibt das Vollbild. Ein Timeout statt einer
      // Microtask, weil Microtasks schon zwischen zwei Listenern laufen.
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => {
        pending = null;
        if (!e.defaultPrevented) setFullscreen(false);
      }, 0);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey, true);
      if (pending) clearTimeout(pending);
    };
  }, [fullscreen]);

  return { fullscreen, setFullscreen, toggle };
}

/** Knopf „Vollbild“ / „Vollbild beenden“ (Umschalter mit `aria-pressed`). */
export function FullscreenToggle({
  fullscreen,
  onToggle,
  className = "btn",
  labelClassName,
}: {
  fullscreen: boolean;
  onToggle: () => void;
  className?: string;
  /** Z. B. `max-sm:sr-only`: schmal nur das Symbol (der Name bleibt für Bildschirmleser). */
  labelClassName?: string;
}) {
  return (
    <button
      type="button"
      className={className}
      aria-pressed={fullscreen}
      aria-keyshortcuts={fullscreen ? "Escape" : undefined}
      title={fullscreen ? "Vollbild beenden (Esc)" : "Arbeitsbereich auf das ganze Fenster vergrößern"}
      onClick={onToggle}
      data-testid="fullscreen-toggle"
    >
      <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        {fullscreen ? (
          // Ecken nach innen: verkleinern
          <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" />
        ) : (
          // Ecken nach außen: vergrößern
          <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
        )}
      </svg>
      {labelClassName ? <span className={labelClassName}>{fullscreen ? "Vollbild beenden" : "Vollbild"}</span> : fullscreen ? "Vollbild beenden" : "Vollbild"}
    </button>
  );
}
