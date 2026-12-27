import { showToast } from "@/components/ui/toast";
import type { ActionState } from "@/lib/action";

export type FormStateAction = (state: ActionState, form: FormData) => Promise<ActionState>;

/**
 * Formular-Action, die nach Erfolg `close` ruft (Menü zu, Fokus auf seinen
 * Knopf) und das Ergebnis unten meldet — im geschlossenen Menü sähe es
 * niemand. Bei einem Fehler bleibt alles offen, die Meldung steht am Formular.
 *
 * Schon in der Action statt in einem Effekt: „Archivieren“ und „Später“
 * entfernen ihr Formular, ein Effekt darin liefe nicht mehr. Auf dem Server
 * bleibt es die Server Action selbst (Formular ohne JavaScript, wie
 * `guardFormAction`). `messageOf`: Text der Meldung aus dem der Action.
 */
export function closingAction(action: FormStateAction, close: (() => void) | null, messageOf: (message?: string) => string | undefined = (m) => m): FormStateAction {
  if (!close || typeof window === "undefined") return action;
  return async (state, form) => {
    const res = await action(state, form);
    if (!res.ok) return res;
    close();
    const message = messageOf(res.message);
    if (message) showToast({ message });
    // Leer statt fehlend: Das Formular zeigt dann auch kein „Gespeichert.“ (ActionForm).
    return { ...res, message: "" };
  };
}
