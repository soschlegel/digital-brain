"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

import { createToastStore, type ToastInput } from "./toast-store";

/**
 * Kurze Meldung unten am Bildschirm, wahlweise mit einer Aktion
 * („‚Haushalt‘ ausgeblendet · Rückgängig“). Eine Stelle für die ganze App:
 * `ToastHost` steht einmal im App-Rahmen, `showToast` ruft man aus jeder
 * Client-Komponente — auch wenn die auslösende Komponente danach
 * verschwindet (etwa ein ausgeblendetes Projekt in der Seitenleiste).
 */
const store = createToastStore();

export function showToast(input: ToastInput): number {
  return store.show(input);
}

/** Genau diese Meldung schließen (z. B. wenn ihr Anlass erledigt ist); eine neuere bleibt. */
export function dismissToast(id: number): void {
  store.dismiss(id);
}

const noToast = () => null;

export function ToastHost() {
  const toast = useSyncExternalStore(store.subscribe, store.get, noToast);
  return (
    // Die Live-Region steht immer im DOM, sonst lesen Screenreader die erste Meldung nicht vor.
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 sm:bottom-6"
      data-testid="toast-region"
    >
      {toast && (
        <div
          key={toast.id}
          className="pointer-events-auto flex max-w-[min(32rem,100%)] items-center gap-3 rounded-lg bg-ink px-4 py-2 text-sm text-bg shadow-lg"
          // Nur mit Aktion anhalten: Eine reine Meldung soll auch dann gehen,
          // wenn sie unter dem ruhenden Mauszeiger auftaucht.
          onPointerEnter={toast.action || toast.link ? () => store.pause(toast.id) : undefined}
          onPointerLeave={toast.action || toast.link ? () => store.resume(toast.id) : undefined}
          onFocus={toast.action || toast.link ? () => store.pause(toast.id) : undefined}
          onBlur={toast.action || toast.link ? () => store.resume(toast.id) : undefined}
          data-testid="toast"
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">{toast.message}</span>
          {toast.link && (
            <Link
              href={toast.link.href}
              className="-my-1 inline-flex min-h-11 shrink-0 items-center rounded-md px-2 font-semibold underline underline-offset-2 hover:no-underline sm:min-h-8"
              onClick={() => store.dismiss(toast.id)}
              data-testid="toast-link"
            >
              {toast.link.label}
            </Link>
          )}
          {toast.action && (
            <button
              type="button"
              className="-my-1 min-h-11 shrink-0 rounded-md px-2 font-semibold underline underline-offset-2 hover:no-underline sm:min-h-8"
              onClick={() => void store.runAction(toast.id)}
              data-testid="toast-action"
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Meldung schließen"
            className="-my-1 -mr-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md opacity-70 hover:opacity-100 sm:min-h-8 sm:min-w-8"
            onClick={() => store.dismiss(toast.id)}
          >
            <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="m5 5 10 10M15 5 5 15" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
