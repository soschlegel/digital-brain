import type { ActionState } from "@/lib/action";

/**
 * Was ein `SettingSwitch` gerade zeigt (rein, ohne React):
 * - Während des Speicherns schon den gewünschten Zustand (`target`), danach
 *   immer den gespeicherten (`on` vom Server). Bei einem Fehler ändert sich
 *   `on` nicht — der Schalter springt dadurch von selbst zurück.
 * - Die Erfolgsmeldung nur, solange der Zustand noch der gemeldete ist: Stellt
 *   inzwischen jemand anderes um, stünde sonst „eingeschaltet“ neben „aus“.
 *   `target === null` heißt: noch nicht hydriert (Antwort ohne JavaScript).
 */
export function switchView({ on, target, pending, state }: { on: boolean; target: boolean | null; pending: boolean; state: ActionState }): {
  shown: boolean;
  error: string | null;
  message: string | null;
} {
  if (pending) return { shown: target ?? !on, error: null, message: null };
  const settled = state.ok && (target === null || target === on);
  return { shown: on, error: state.error ?? null, message: settled ? (state.message ?? "Gespeichert.") : null };
}
