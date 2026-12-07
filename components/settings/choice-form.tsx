"use client";

import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";

const ROW =
  "relative flex min-h-[3.25rem] cursor-pointer items-center gap-3.5 px-4 py-3 hover:bg-surface-2/60 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-accent-500";

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn self-start" disabled={pending}>
      {pending ? "Speichert …" : "Speichern"}
    </button>
  );
}

/**
 * Auswahl aus wenigen festen Werten im Zeilenmuster (Radio-Gruppe mit
 * Legende, Pfeiltasten wechseln). Mit JavaScript speichert schon die Wahl
 * selbst (`onApply` kann die Wirkung sofort zeigen, z. B. das Farbschema);
 * ohne JavaScript bleibt „Speichern“.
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
  action: (form: FormData) => Promise<void>;
  name: string;
  legend: string;
  value: V;
  options: Array<{ value: V; label: string; hint?: string }>;
  onApply?: "theme";
  testId?: string;
}) {
  const form = useRef<HTMLFormElement>(null);
  // Gesteuert: React setzt Formulare nach einer Action zurück — die Wahl soll stehen bleiben.
  const [selected, setSelected] = useState<V>(value);
  return (
    <form ref={form} action={action} className="flex flex-col gap-3" data-testid={testId}>
      <fieldset>
        <legend className="section-label mb-2.5">{legend}</legend>
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface dark:border-transparent">
          {options.map((o) => (
            <label key={o.value} className={ROW}>
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={selected === o.value}
                className="h-4 w-4 shrink-0 accent-accent-600"
                aria-describedby={o.hint ? `${name}-${o.value}-hint` : undefined}
                onChange={() => {
                  setSelected(o.value);
                  if (onApply === "theme") applyTheme(o.value);
                  // Erst nach dem Umstellen absenden (der Zustand ist dann im Formular).
                  queueMicrotask(() => form.current?.requestSubmit());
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
      <SaveButton />
    </form>
  );
}

/** Farbschema sofort zeigen; gespeichert (Datenbank und Cookie) wird über die Action. */
function applyTheme(theme: string) {
  const root = document.documentElement;
  if (theme === "hell" || theme === "dunkel") root.dataset.theme = theme;
  else delete root.dataset.theme;
}
