"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { guardFormAction } from "@/components/connection";
import { closingAction } from "@/components/menu-action";
import { useMenuClose } from "@/components/menu-details";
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
  /** Meldung bei Erfolg (sonst die der Action, bei `resetOnSuccess={false}` notfalls „Gespeichert.“). */
  successMessage?: string;
  /**
   * Knopf erscheint erst, wenn eine Eingabe vom gespeicherten Stand abweicht
   * (z. B. Rollen-Auswahl). Ohne JavaScript ist er immer da.
   */
  requireChange?: boolean;
  /**
   * Weitere Absende-Knöpfe (mit `name`/`value`) hinter dem Hauptknopf. Sie
   * stehen im DOM nach ihm, damit Enter in einem Feld den Hauptknopf auslöst.
   */
  extraButtons?: React.ReactNode;
};

/** Weicht irgendeine Eingabe vom Ausgangswert (`default…`) ab? */
export function formChanged(form: HTMLFormElement): boolean {
  for (const el of Array.from(form.elements)) {
    if (el instanceof HTMLSelectElement) {
      if (Array.from(el.options).some((o) => o.selected !== o.defaultSelected)) return true;
    } else if (el instanceof HTMLInputElement) {
      if (el.type === "hidden" || el.type === "submit" || el.type === "button" || el.type === "file") continue;
      if (el.type === "checkbox" || el.type === "radio") {
        if (el.checked !== el.defaultChecked) return true;
      } else if (el.value !== el.defaultValue) return true;
    } else if (el instanceof HTMLTextAreaElement) {
      if (el.value !== el.defaultValue) return true;
    }
  }
  return false;
}

/** Macht die aktuellen Werte zum neuen Ausgangsstand (nach erfolgreichem Speichern). */
function commitDefaults(form: HTMLFormElement) {
  for (const el of Array.from(form.elements)) {
    if (el instanceof HTMLSelectElement) {
      for (const o of Array.from(el.options)) o.defaultSelected = o.selected;
    } else if (el instanceof HTMLInputElement) {
      if (el.type === "checkbox" || el.type === "radio") el.defaultChecked = el.checked;
      else if (el.type !== "file" && el.type !== "hidden") el.defaultValue = el.value;
    } else if (el instanceof HTMLTextAreaElement) {
      el.defaultValue = el.value;
    }
  }
}

/**
 * Absende-Knopf. Innerhalb eines Formulars mit `action=` reicht
 * `useFormStatus`; `ActionForm` sendet selbst ab und gibt `pending` mit.
 */
export function SubmitButton({ label, className, pending: pendingProp, disabled }: { label: string; className?: string; pending?: boolean; disabled?: boolean }) {
  const { pending: formPending } = useFormStatus();
  const pending = pendingProp ?? formPending;
  return (
    <button type="submit" className={className ?? "btn-primary"} disabled={pending || disabled}>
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
 *
 * Bricht die Verbindung ab, steht die Meldung am Formular und die Eingaben
 * bleiben; sonst ersetzte die Fehlerseite alles (components/connection.ts).
 *
 * Rückmeldung: Bleibt das Formular nach Erfolg stehen (`resetOnSuccess={false}`)
 * und liefert die Action keine Meldung, steht „Gespeichert.“ neben dem Knopf —
 * sonst sähe ein erfolgreicher Klick aus, als sei nichts passiert (so geschehen
 * beim Rollenwechsel in der Benutzerverwaltung). Die Meldung verschwindet bei
 * der nächsten Eingabe.
 *
 * In einem Aufklappmenü (`MenuDetails`, etwa „Mehr“) schließt sich nach Erfolg
 * das Menü, und die Rückmeldung steht unten (components/menu-action.ts).
 * Leitet die Action weiter (Verschieben, Löschen), greift das nicht: Dann
 * wechselt die Seite.
 */
export function ActionForm({ action, children, submitLabel, submitClassName, className, resetOnSuccess = true, confirm, successMessage, requireChange = false, extraButtons }: Props) {
  const close = useMenuClose();
  const okText = (message?: string) => successMessage ?? message ?? (resetOnSuccess ? undefined : "Gespeichert.");
  const [state, formAction, pending] = useActionState(guardFormAction(closingAction(action, close, okText), { result: "nicht ausgeführt" }), { ok: false });
  const ref = useRef<HTMLFormElement>(null);
  // null = noch nicht hydriert.
  const [changed, setChanged] = useState<boolean | null>(null);
  // Meldung dieses Durchlaufs ist durch eine neue Eingabe überholt.
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (requireChange && ref.current) setChanged(formChanged(ref.current));
  }, [requireChange]);

  useEffect(() => {
    const form = ref.current;
    if (!state.ok || !form) return;
    if (resetOnSuccess) form.reset();
    // Gespeicherte Werte werden zum neuen Ausgangsstand: React aktualisiert
    // `defaultValue` eines <select> nach dem ersten Rendern nicht mehr, ein
    // späteres reset() oder der Änderungsvergleich gingen sonst vom alten Wert aus.
    else commitDefaults(form);
    if (requireChange) setChanged(formChanged(form));
  }, [state.seq, state.ok, resetOnSuccess, requireChange]);

  // Leere Meldung: schon unten gemeldet (closingAction).
  const okMessage = state.message === "" ? undefined : okText(state.message);
  // Nicht während des Absendens: Sonst stünde beim zweiten Speichern sofort
  // wieder die Meldung des ersten da, bevor der Server geantwortet hat.
  const showOk = state.ok && !!okMessage && !stale && !pending;
  const showError = !!state.error && !stale && !pending;

  return (
    <form
      ref={ref}
      action={formAction}
      className={className ?? "flex flex-col gap-3"}
      onChange={(e) => {
        setStale(true);
        if (requireChange) setChanged(formChanged(e.currentTarget));
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        if (requireChange && !formChanged(e.currentTarget)) return;
        const question = typeof confirm === "function" ? confirm(e.currentTarget) : confirm;
        if (question && !window.confirm(question)) return;
        setStale(false);
        const submitter = (e.nativeEvent as SubmitEvent).submitter;
        // Wie React selbst: Werte samt gedrücktem Knopf (name/value).
        const data = new FormData(e.currentTarget, submitter instanceof HTMLElement ? submitter : null);
        startTransition(() => formAction(data));
      }}
    >
      {children}
      <div className="flex flex-wrap items-center gap-3">
        {/* Mit `requireChange` erscheint der Knopf erst, wenn es etwas zu speichern
            gibt — ein dauerhaft ausgegrauter Knopf sagt niemandem etwas. Ohne
            JavaScript bleibt er über <noscript> erreichbar. */}
        {requireChange && changed !== true ? (
          <noscript>
            <SubmitButton label={submitLabel} className={submitClassName} />
          </noscript>
        ) : (
          <SubmitButton label={submitLabel} className={submitClassName} pending={pending} />
        )}
        {extraButtons}
        {showError && (
          <span role="alert" className="text-sm text-danger">
            {state.error}
          </span>
        )}
        {showOk && (
          <span role="status" className="text-sm text-muted">
            {okMessage}
          </span>
        )}
      </div>
    </form>
  );
}
