"use client";

import { startTransition, useActionState, useEffect, useState } from "react";

import { guardFormAction } from "@/components/connection";
import { useLeaveGuard } from "@/components/leave-guard";
import { ROW_SURFACE } from "@/components/ui/rows";
import { choiceView } from "@/components/ui/switch-state";
import type { ActionState } from "@/lib/action";

const ROW =
  "relative flex min-h-[3.25rem] cursor-pointer items-center gap-3.5 px-4 py-3 hover:bg-surface-2/60 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-accent-500";

/**
 * Auswahl aus wenigen festen Werten im Zeilenmuster (Radio-Gruppe mit
 * Legende, Pfeiltasten wechseln). Mit JavaScript speichert schon die Wahl
 * selbst (`onApply` kann die Wirkung sofort zeigen, z. B. das Farbschema);
 * ohne JavaScript bleibt „Speichern“. Lehnt der Server ab oder fehlt die
 * Verbindung, springt die Wahl auf den gespeicherten Wert zurück und der
 * Fehler steht darunter — wie beim Schalter (components/ui/switch.tsx).
 */
export function ChoiceForm<V extends string>({
  action,
  name,
  legend,
  value,
  options,
  onApply,
  testId,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  name: string;
  legend: string;
  value: V;
  options: Array<{ value: V; label: string; hint?: string }>;
  onApply?: "theme";
  testId?: string;
}) {
  const [state, formAction, pending] = useActionState(guardFormAction(action), { ok: false });
  useLeaveGuard(pending);
  const [target, setTarget] = useState<V | null>(null);
  const { shown, error } = choiceView({ value, target, pending, state });

  // Zeigt die Wahl sofort und nimmt sie bei einem Fehler zurück. Erst nach der
  // ersten Wahl: Beim Laden steht das Attribut schon im Server-HTML.
  useEffect(() => {
    if (onApply === "theme" && target !== null) applyTheme(shown);
  }, [onApply, target, shown]);

  const save = (data: FormData) => startTransition(() => formAction(data));
  return (
    <form
      action={formAction}
      className="flex flex-col gap-3"
      data-testid={testId}
      // Selbst absenden: React setzte das Formular nach der Action sonst zurück.
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending) save(new FormData(e.currentTarget));
      }}
    >
      <fieldset>
        <legend className="section-label mb-2.5">{legend}</legend>
        <div className={`divide-y divide-line overflow-hidden ${ROW_SURFACE}`}>
          {options.map((o) => (
            <label key={o.value} className={ROW}>
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={shown === o.value}
                className="h-4 w-4 shrink-0"
                aria-describedby={o.hint ? `${name}-${o.value}-hint` : undefined}
                onChange={() => {
                  setTarget(o.value);
                  // Auch während des Speicherns (Pfeiltasten): React reiht die Wahlen auf, die letzte gilt.
                  const data = new FormData();
                  data.set(name, o.value);
                  save(data);
                }}
              />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[0.9375rem] font-medium">{o.label}</span>
                {o.hint && (
                  // Nicht Teil des Namens (sonst hieße „Dunkel“ „Dunkel Immer dunkles Design.“) — kommt als Beschreibung.
                  <span id={`${name}-${o.value}-hint`} aria-hidden="true" className="text-[0.8125rem] text-muted">
                    {o.hint}
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="text-[0.8125rem] text-danger">
          {error}
        </p>
      )}
      <button type="submit" className="btn self-start" disabled={pending}>
        {pending ? "Speichert …" : "Speichern"}
      </button>
    </form>
  );
}

/** Farbschema zeigen; gespeichert (Datenbank und Cookie) wird über die Action. */
function applyTheme(theme: string) {
  const root = document.documentElement;
  if (theme === "hell" || theme === "dunkel") root.dataset.theme = theme;
  else delete root.dataset.theme;
}
