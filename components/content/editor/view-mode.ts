"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

export type EditorViewMode = "text" | "split" | "preview";

const STORAGE_KEY = "digitalbrain.noteEditor.view";
const WIDE_QUERY = "(min-width: 1024px)";

/** Breiter Bildschirm (Text und Vorschau passen nebeneinander)? */
export function useWideScreen(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(WIDE_QUERY);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
    () => true,
  );
}

/** Der Speicher meldet keine Änderungen an; neu gelesen wird beim Rendern. */
function subscribeNothing(): () => void {
  return () => {};
}

function readStored(): EditorViewMode | null {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return v === "text" || v === "split" || v === "preview" ? v : null;
  } catch {
    return null;
  }
}

/**
 * Ansicht des Editors (Text / geteilt / Vorschau), im Browser gemerkt.
 * Schmale Bildschirme kennen kein „geteilt“: dort gilt stattdessen „Text“
 * mit Umschalter zur Vorschau.
 */
export function useEditorViewMode(): { mode: EditorViewMode; chosen: EditorViewMode; wide: boolean; setMode: (m: EditorViewMode) => void } {
  const wide = useWideScreen();
  // Gemerkte Wahl erst im Browser lesen (Server und Hydration sehen „geteilt“).
  const stored = useSyncExternalStore(subscribeNothing, readStored, () => null);
  const [picked, setPicked] = useState<EditorViewMode | null>(null);
  const chosen = picked ?? stored ?? "split";
  const setMode = useCallback((m: EditorViewMode) => {
    setPicked(m);
    try {
      window.localStorage.setItem(STORAGE_KEY, m);
    } catch {
      // ohne Speicher (privates Fenster) gilt die Wahl nur bis zum Neuladen
    }
  }, []);
  const mode = chosen === "split" && !wide ? "text" : chosen;
  return { mode, chosen, wide, setMode };
}
