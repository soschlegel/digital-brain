"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";

import type { ActionState } from "@/lib/action";

type Props = {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  submitLabel: string;
  submitClassName?: string;
  className?: string;
  /** Formular nach Erfolg leeren (Standard: ja). */
  resetOnSuccess?: boolean;
  /** Vor dem Absenden nachfragen. */
  confirm?: string;
  /** Meldung bei Erfolg (sonst die der Action). */
  successMessage?: string;
};

export function SubmitButton({ label, className }: { label: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className ?? "btn-primary"} disabled={pending}>
      {pending ? "…" : label}
    </button>
  );
}

/** Formular für eine Server Action mit Fehlermeldung (useActionState). */
export function ActionForm({ action, children, submitLabel, submitClassName, className, resetOnSuccess = true, confirm, successMessage }: Props) {
  const [state, formAction] = useActionState(action, { ok: false });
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
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton label={submitLabel} className={submitClassName} />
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
