import { useEffect } from "react";

/**
 * Rückfrage des Browsers beim Verlassen (Neuladen, Tab schließen), solange
 * etwas im Hintergrund gespeichert wird (docs/komponenten/oberflaeche.md,
 * „Rückfrage beim Verlassen“). Für Bedienelemente, die den neuen Stand sofort
 * zeigen: Ein Neuladen bricht die Anfrage ab, und niemand merkte, dass die
 * Änderung verloren ist. Wechsel innerhalb der App lösen `beforeunload` nicht
 * aus und brechen auch nichts ab.
 *
 * Ein Zähler statt je Komponente ein Listener: Er hängt nur, solange
 * wirklich gespeichert wird — ein dauerhafter hielte die Seite in manchen
 * Browsern aus dem Vor-/Zurück-Cache.
 */
let running = 0;

const ask = (e: BeforeUnloadEvent) => e.preventDefault();

/** Meldet einen Speichervorgang an; die Rückgabe meldet ihn wieder ab (mehrfach aufrufen schadet nicht). */
export function beginSaving(): () => void {
  if (running++ === 0) window.addEventListener("beforeunload", ask);
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    if (--running === 0) window.removeEventListener("beforeunload", ask);
  };
}

/**
 * Fragt beim Verlassen nach, solange `saving` gilt (`pending` aus
 * `useActionState` bzw. `useTransition`). Endet mit Erfolg, Fehler, Abbruch
 * und beim Entfernen der Komponente von selbst, weil der Effekt aufräumt.
 */
export function useLeaveGuard(saving: boolean): void {
  useEffect(() => (saving ? beginSaving() : undefined), [saving]);
}
