"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";

import { toggleTaskAction } from "@/app/(app)/projekte/task-actions";

/**
 * Meldung „Erledigt · Rückgängig“ nach dem Abhaken in Aufgabenlisten. In
 * Listen mit offenen Aufgaben verschwindet die Zeile nach dem Abhaken — ein
 * versehentlicher Tipp (am Handy auch auf den Zeilentext) soll sich ohne
 * Suchen zurücknehmen lassen. Die Checkbox meldet über `announceTaskDone`;
 * die Meldung selbst steht einmal im Layout, weil die Zeile samt Checkbox
 * nach dem Neuladen weg ist. Rückgängig setzt die Aufgabe über dieselbe
 * Server Action wieder offen (Rechte prüft der Dienst über lib/access).
 */

type Done = { taskId: string; text: string; seq: number };

let current: Done | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function announceTaskDone(taskId: string, text: string) {
  current = { taskId, text, seq: ++seq };
  emit();
}

/** Wieder geöffnet (z. B. über die Checkbox selbst): passende Meldung schließen. */
export function dismissTaskDone(taskId?: string) {
  if (current && (!taskId || current.taskId === taskId)) {
    current = null;
    emit();
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Sichtbar so lange, bevor sie von selbst geht (pausiert bei Zeiger oder Fokus darauf). */
export const TASK_UNDO_MS = 6000;

export function TaskUndoToast() {
  const done = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [hold, setHold] = useState(false);
  const [lastSeq, setLastSeq] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  if ((done?.seq ?? null) !== lastSeq) {
    setLastSeq(done?.seq ?? null);
    setError(null);
  }

  useEffect(() => {
    if (!done || hold || pending) return;
    timer.current = setTimeout(() => dismissTaskDone(done.taskId), error ? TASK_UNDO_MS * 1.5 : TASK_UNDO_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [done, hold, pending, error]);

  return (
    // Immer vorhanden, damit Bildschirmleser den Wechsel des Inhalts ansagen.
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-3 sm:bottom-6"
      data-testid="task-undo-region"
    >
      {done && (
        <div
          className="pointer-events-auto flex max-w-md min-w-0 items-center gap-3 rounded-xl bg-ink px-4 py-2 text-sm text-bg shadow-lg"
          data-testid="task-undo"
          onPointerEnter={() => setHold(true)}
          onPointerLeave={() => setHold(false)}
          onFocus={() => setHold(true)}
          onBlur={() => setHold(false)}
        >
          {error ? (
            <span role="alert" className="min-w-0 flex-1">
              {error}
            </span>
          ) : (
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium">Erledigt</span>
              <span className="opacity-75"> · {done.text}</span>
            </span>
          )}
          {!error && (
            <button
              type="button"
              className="-my-2 inline-flex min-h-11 shrink-0 items-center rounded-md px-2 font-semibold text-accent-100 underline-offset-2 hover:underline disabled:opacity-60"
              disabled={pending}
              data-testid="task-undo-button"
              onClick={() =>
                start(async () => {
                  const res = await toggleTaskAction(done.taskId, false);
                  if (res.ok) dismissTaskDone(done.taskId);
                  else setError(res.error ?? "Rückgängig ging nicht.");
                  router.refresh();
                })
              }
            >
              {pending ? "Öffnet…" : "Rückgängig"}
            </button>
          )}
          <button
            type="button"
            aria-label="Meldung schließen"
            className="-my-2 -mr-2 inline-flex h-11 w-9 shrink-0 items-center justify-center rounded-md opacity-75 hover:opacity-100"
            onClick={() => dismissTaskDone(done.taskId)}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
