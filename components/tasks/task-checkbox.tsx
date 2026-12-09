"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { toggleTaskAction } from "@/app/(app)/projekte/task-actions";

/**
 * Checkbox einer Aufgabe (Liste und gelesene Notiz). Ändert über die Server
 * Action genau die Zeile in der Notiz; bis zur Antwort zeigt sie den neuen
 * Stand, bei einem Fehler (z. B. Zeile inzwischen geändert) wieder den alten
 * samt Meldung.
 */
export function TaskCheckbox({ taskId, checked, disabled, label, title }: { taskId: string; checked: boolean; disabled?: boolean; label: string; title?: string }) {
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
      <input
        type="checkbox"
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
          start(async () => {
            const res = await toggleTaskAction(taskId, next);
            if (!res.ok) {
              setError(res.error ?? "Fehler.");
              setOptimistic(null);
            }
            router.refresh();
          });
        }}
      />
      {error && (
        <span role="alert" className="ml-2 text-xs text-danger" data-testid="task-error">
          {error}
        </span>
      )}
    </span>
  );
}
