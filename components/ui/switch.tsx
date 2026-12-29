"use client";

import { startTransition, useActionState, useState, type ReactNode } from "react";

import { guardFormAction } from "@/components/connection";
import { useLeaveGuard } from "@/components/leave-guard";
import { switchView } from "@/components/ui/switch-state";
import type { ActionState } from "@/lib/action";

/**
 * Der Schalter selbst: Knopf mit `role="switch"`, mit Leertaste und Enter
 * bedienbar, 44 px hoch. Beschriftet wird er mit `<label htmlFor={id}>`.
 *
 * Während des Speicherns (`busy`) bewusst nicht `disabled`: Der Browser nähme
 * ihm sonst den Fokus, und wer mit der Tastatur schaltet, finge von vorn an.
 * Doppelte Klicks fängt der Aufrufer ab.
 */
export function SwitchButton({
  id,
  on,
  busy = false,
  disabled = false,
  describedBy,
  type = "submit",
  onClick,
  testId,
}: {
  id: string;
  on: boolean;
  busy?: boolean;
  disabled?: boolean;
  describedBy?: string;
  type?: "submit" | "button";
  onClick?: () => void;
  testId?: string;
}) {
  return (
    <button
      id={id}
      type={type}
      role="switch"
      aria-checked={on}
      aria-describedby={describedBy}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-14 shrink-0 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-500 disabled:cursor-not-allowed"
      data-testid={testId}
    >
      <span
        aria-hidden="true"
        className={`relative block h-7 w-[3.25rem] rounded-full transition-colors ${on ? "bg-accent-600" : "bg-line dark:bg-surface-2"} ${disabled ? "opacity-60" : ""}`}
      >
        <span className={`absolute top-[3px] h-[22px] w-[22px] rounded-full bg-white shadow transition-[left] ${on ? "left-[27px]" : "left-[3px]"}`} />
      </span>
    </button>
  );
}

/**
 * Ein/Aus-Einstellung als Zeile: Beschriftung, Erklärung bzw. Zustand und
 * rechts der Schalter (docs/komponenten/oberflaeche.md#schalter). Das
 * Umschalten speichert sofort; darunter steht die Rückmeldung. Lehnt der
 * Server ab oder fehlt die Verbindung, springt der Schalter zurück und der
 * Fehler steht da.
 *
 * `action` stellt auf das GEGENTEIL von `on` — der Aufrufer bindet den
 * Zielwert (`setXAction.bind(null, !on)`), statt „umschalten“ zu senden: Aus
 * einem veralteten Fenster heraus geschieht so nie das Gegenteil des Gezeigten.
 * Eigenes Formular mit `action`, deshalb auch ohne JavaScript bedienbar.
 */
export function SettingSwitch({
  id,
  label,
  hint,
  hintTestId,
  help,
  on,
  action,
  confirm,
  disabled = false,
  heading = false,
  testId,
}: {
  id: string;
  label: ReactNode;
  /** Graue Zeile darunter: Erklärung oder Zustand. */
  hint?: ReactNode;
  hintTestId?: string;
  /** Kontexthilfe („?“) vor dem Schalter. */
  help?: ReactNode;
  on: boolean;
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  /** Rückfrage vor dem Umschalten. */
  confirm?: string;
  disabled?: boolean;
  /** Beschriftung ist zugleich Überschrift ihrer Karte. */
  heading?: boolean;
  testId?: string;
}) {
  const [state, formAction, pending] = useActionState(guardFormAction(action), { ok: false });
  useLeaveGuard(pending);
  const [target, setTarget] = useState<boolean | null>(null);
  const { shown, error, message } = switchView({ on, target, pending, state });
  const hintId = `${id}-hint`;
  const name = (
    <label htmlFor={id} className={disabled ? undefined : "cursor-pointer"}>
      {label}
    </label>
  );

  return (
    <form
      action={formAction}
      className="flex items-center gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending || (confirm && !window.confirm(confirm))) return;
        setTarget(!on);
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {heading ? <h3 className="font-semibold">{name}</h3> : <span className="text-[0.9375rem] font-medium [overflow-wrap:anywhere]">{name}</span>}
        {hint && (
          <p id={hintId} className={heading ? "text-sm" : "text-[0.8125rem] text-muted"} data-testid={hintTestId}>
            {hint}
          </p>
        )}
        {/* Steht immer da: Screenreader lesen nur vor, was in eine vorhandene Live-Region kommt. */}
        <p role="status" className="text-[0.8125rem] text-muted">
          {message}
        </p>
        {error && (
          <p role="alert" className="text-[0.8125rem] text-danger">
            {error}
          </p>
        )}
      </div>
      {help}
      <SwitchButton id={id} on={shown} busy={pending} disabled={disabled} describedBy={hint ? hintId : undefined} testId={testId} />
    </form>
  );
}
