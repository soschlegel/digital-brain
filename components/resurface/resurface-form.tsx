"use client";

/**
 * Formular „Später wieder zeigen“: Schnellwahl (ein Tipp genügt), darunter
 * freie Eingabe („in 3 Monaten“, „ab Februar“, „15.3.“) und — außer bei
 * „Später“ auf der Übersicht — der Haken „auch als Mitteilung“. Kein
 * Autofokus: Am Handy käme sonst ungefragt die Tastatur, obwohl meist eine
 * Schnellwahl reicht.
 *
 * Im Aufklappmenü („Mehr“, „Später“) schließt sich das Menü nach dem Setzen,
 * der Fokus geht an seinen Knopf zurück, und die Rückmeldung steht unten als
 * Meldung — im geschlossenen Menü sähe sie niemand.
 */
import { useId } from "react";

import { ActionForm } from "@/components/action-form";
import { useMenuClose } from "@/components/menu-details";
import { showToast } from "@/components/ui/toast";
import type { ActionState } from "@/lib/action";
import { RESURFACE_CHOICES, RESURFACE_INPUT_MAX } from "@/lib/resurface/when";

export const CHOICE_CLASS =
  "inline-flex min-h-10 items-center rounded-full bg-surface-2 px-3 text-sm ring-1 ring-line hover:ring-accent-500 disabled:opacity-50 sm:min-h-8 sm:px-2.5";

type ResurfaceAction = (state: ActionState, form: FormData) => Promise<ActionState>;

/**
 * Schon in der Action statt in einem Effekt: „Später“ entfernt die Zeile samt
 * Formular, ein Effekt darin liefe nicht mehr. Auf dem Server bleibt es die
 * Server Action selbst (Formular ohne JavaScript, wie `guardFormAction`).
 */
function closingAction(action: ResurfaceAction, close: (() => void) | null): ResurfaceAction {
  if (!close || typeof window === "undefined") return action;
  return async (state, form) => {
    const res = await action(state, form);
    if (!res.ok) return res;
    close();
    if (res.message) showToast({ message: res.message });
    return { ...res, message: undefined };
  };
}

export function ResurfaceForm({
  action,
  notify,
  later = false,
  testId = "resurface-form",
}: {
  action: ResurfaceAction;
  /** Bisherige Wahl „auch als Mitteilung“. */
  notify?: boolean;
  /** „Später“ auf der Übersicht: nur Schnellwahl und Feld, kein Haken. */
  later?: boolean;
  testId?: string;
}) {
  const inputId = useId();
  const notifyId = useId();
  const close = useMenuClose();
  return (
    <div data-testid={testId}>
      <ActionForm action={closingAction(action, close)} submitLabel="Setzen" submitClassName="btn" className="flex flex-col gap-2.5">
        {/* Erster Absende-Knopf im Formular = der, den Enter im Feld auslöst. Sonst
            wäre es die erste Schnellwahl („morgen“) statt des getippten Datums. */}
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true">
          Setzen
        </button>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Schnellwahl">
          {RESURFACE_CHOICES.map((c) => (
            <button key={c.key} type="submit" name="choice" value={c.key} className={CHOICE_CLASS} data-testid={`resurface-choice-${c.key}`}>
              {c.label}
            </button>
          ))}
        </div>
        {!later && (
          <label htmlFor={notifyId} className="flex min-h-10 items-center gap-2 text-sm sm:min-h-0">
            <input id={notifyId} type="checkbox" name="mitteilung" value="1" defaultChecked={notify ?? false} className="h-4 w-4" data-testid="resurface-notify" />
            Am Tag auch als Mitteilung
          </label>
        )}
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={inputId} className="text-xs text-muted">
            Oder selbst angeben, z. B. „in 3 Monaten“, „ab Februar“, „15.3.“
          </label>
          <input
            id={inputId}
            name="wann"
            className="input min-w-0"
            maxLength={RESURFACE_INPUT_MAX}
            autoComplete="off"
            enterKeyHint="done"
            placeholder="ab Februar"
            data-testid="resurface-input"
          />
        </div>
      </ActionForm>
    </div>
  );
}
