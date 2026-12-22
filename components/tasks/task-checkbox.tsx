"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { toggleTaskAction } from "@/app/(app)/projekte/task-actions";

import { announceTaskDone, dismissTaskDone } from "./task-undo";

/** Schmal ab dieser Breite nicht mehr (Tailwind `sm`). */
const WIDE = "(min-width: 640px)";

/**
 * Checkbox einer Aufgabe (Liste und gelesene Notiz). Ändert über die Server
 * Action genau die Zeile in der Notiz; bis zur Antwort zeigt sie den neuen
 * Stand, bei einem Fehler (z. B. Zeile inzwischen geändert) wieder den alten
 * samt Meldung. Am Handy ist die Trefferfläche 44 × 44 px (das Kästchen
 * selbst bleibt 20 px; negative Ränder halten die Zeilenhöhe). `undo`: in
 * Listen, in denen die Zeile nach dem Abhaken verschwindet, erscheint
 * „Erledigt · Rückgängig“ (task-undo.ts, allgemeine Meldung).
 */
export function TaskCheckbox({
  taskId,
  checked,
  disabled,
  label,
  title,
  inputId,
  undo,
}: {
  taskId: string;
  checked: boolean;
  disabled?: boolean;
  label: string;
  title?: string;
  /** Id des Kästchens, damit der Zeilentext (TaskTextToggle) darauf zeigen kann. */
  inputId?: string;
  /** Text für die Meldung „Erledigt · Rückgängig“; fehlt = keine Meldung (gelesene Notiz). */
  undo?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Neuer Stand vom Server (z. B. Live-Aktualisierung) gewinnt gegen den vorläufigen.
  const [seen, setSeen] = useState(checked);
  if (seen !== checked) {
    setSeen(checked);
    setOptimistic(null);
  }
  const shown = optimistic ?? checked;
  return (
    <span className="mr-1 inline-flex items-center align-middle">
      <label
        className={`inline-flex shrink-0 items-center justify-center max-sm:-my-3 max-sm:-ml-3 max-sm:-mr-2 max-sm:h-11 max-sm:w-11 ${disabled ? "" : "cursor-pointer"}`}
        title={title}
        data-testid="task-checkbox-target"
      >
        <input
          type="checkbox"
          id={inputId}
          className="h-5 w-5 cursor-pointer accent-accent-600 disabled:cursor-default sm:h-4 sm:w-4"
          checked={shown}
          disabled={disabled || pending}
          aria-label={label}
          title={title}
          data-testid="task-checkbox"
          onChange={(e) => {
            const next = e.target.checked;
            setOptimistic(next);
            setError(null);
            if (!next) dismissTaskDone(taskId);
            start(async () => {
              const res = await toggleTaskAction(taskId, next);
              if (!res.ok) {
                setError(res.error ?? "Fehler.");
                setOptimistic(null);
              } else if (next && undo !== undefined) {
                announceTaskDone(taskId, undo, () => router.refresh());
              }
              router.refresh();
            });
          }}
        />
      </label>
      {error && (
        <span role="alert" className="ml-2 text-xs text-danger" data-testid="task-error">
          {error}
        </span>
      )}
    </span>
  );
}

/**
 * Zeilentext einer Aufgabe in Listen. Am Handy hakt ein Tipp darauf ab (wie
 * die Checkbox, deren Beschriftung er ist) — der Text ist dort kein Link.
 * Breit bleibt er markierbarer Text: Ein Klick zum Kopieren soll nichts
 * abhaken.
 */
export function TaskTextToggle({ htmlFor, disabled, className, children }: { htmlFor: string; disabled?: boolean; className?: string; children: React.ReactNode }) {
  if (disabled) return <span className={className}>{children}</span>;
  return (
    <label
      htmlFor={htmlFor}
      className={`max-sm:cursor-pointer ${className ?? ""}`}
      onClick={(e) => {
        if (window.matchMedia(WIDE).matches) e.preventDefault();
      }}
    >
      {children}
    </label>
  );
}
