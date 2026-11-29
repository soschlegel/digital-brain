"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";

import type { ActionState } from "@/lib/action";

type Props = {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  submitLabel: string;
  submitClassName?: string;
  className?: string;
  /** Formular nach Erfolg leeren (Standard: ja). Nach einem Fehler bleiben die Eingaben immer stehen. */
  resetOnSuccess?: boolean;
  /**
   * Vor dem Absenden nachfragen. Als Funktion (nur aus Client-Komponenten):
   * Frage abhängig von den Eingaben, `null` = ohne Rückfrage absenden.
   */
  confirm?: string | ((form: HTMLFormElement) => string | null);
  /** Meldung bei Erfolg (sonst die der Action). */
  successMessage?: string;
};

/**
 * Absende-Knopf. Innerhalb eines Formulars mit `action=` reicht
 * `useFormStatus`; `ActionForm` sendet selbst ab und gibt `pending` mit.
 */
export function SubmitButton({ label, className, pending: pendingProp }: { label: string; className?: string; pending?: boolean }) {
  const { pending: formPending } = useFormStatus();
  const pending = pendingProp ?? formPending;
  return (
    <button type="submit" className={className ?? "btn-primary"} disabled={pending}>
      {pending ? "…" : label}
    </button>
  );
}

/**
 * Formular für eine Server Action mit Fehlermeldung (useActionState).
 *
 * Warum nicht einfach `action={formAction}`: React 19 setzt unkontrollierte
 * Formulare nach JEDER Form-Action zurück — auch wenn die Action einen
 * Fehler meldet. Abgelehnte Eingaben wären dann weg, und wer während des
 * Speicherns weitertippt, verlöre Zeichen. Mit JavaScript sendet deshalb
 * `onSubmit` selbst ab (ohne automatisches Zurücksetzen); geleert wird nur
 * nach Erfolg und nur mit `resetOnSuccess`.
 *
 * `action={formAction}` bleibt trotzdem stehen: Ohne JavaScript (bzw. vor
 * der Hydration) schickt der Browser das Formular als gewöhnliches POST an
 * die Server Action (progressive enhancement von React/Next).
 */
export function ActionForm({ action, children, submitLabel, submitClassName, className, resetOnSuccess = true, confirm, successMessage }: Props) {
  const [state, formAction, pending] = useActionState(action, { ok: false });
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok && resetOnSuccess) ref.current?.reset();
  }, [state.seq, state.ok, resetOnSuccess]);

  return (
    <form
      ref={ref}
      action={formAction}
      className={className ?? "flex flex-col gap-3"}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const question = typeof confirm === "function" ? confirm(e.currentTarget) : confirm;
        if (question && !window.confirm(question)) return;
        const submitter = (e.nativeEvent as SubmitEvent).submitter;
        // Wie React selbst: Werte samt gedrücktem Knopf (name/value).
        const data = new FormData(e.currentTarget, submitter instanceof HTMLElement ? submitter : null);
        startTransition(() => formAction(data));
      }}
    >
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton label={submitLabel} className={submitClassName} pending={pending} />
        {state.error && (
          <span role="alert" className="text-sm text-danger">
            {state.error}
          </span>
        )}
        {state.ok && (successMessage ?? state.message) && (
          <span role="status" className="text-sm text-muted">
            {successMessage ?? state.message}
          </span>
        )}
      </div>
    </form>
  );
}
