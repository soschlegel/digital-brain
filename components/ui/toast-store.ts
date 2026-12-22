/**
 * Ablauf kurzer Meldungen („‚Haushalt‘ ausgeblendet · Rückgängig“) ohne
 * React — rein und damit direkt testbar (tests/misc/toast-store.test.ts).
 * Es steht immer höchstens eine Meldung; eine neue ersetzt die alte, damit
 * sich am Handy nichts stapelt. Nach `durationMs` verschwindet sie von
 * selbst — außer, solange Zeiger oder Fokus auf ihr liegen (`pause`), damit
 * niemand beim Zielen auf „Rückgängig“ das Nachsehen hat.
 */

export type ToastAction = { label: string; run: () => void | Promise<void> };
/** Verweis in der Meldung („Öffnen“) — neben einer Aktion möglich. */
export type ToastLink = { label: string; href: string };
export type Toast = { id: number; message: string; action?: ToastAction; link?: ToastLink };
export type ToastInput = { message: string; action?: ToastAction; link?: ToastLink; durationMs?: number };

type Timers = { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void };

/** Lang genug, um die Meldung zu lesen und „Rückgängig“ zu treffen. */
export const TOAST_DURATION_MS = 6000;

const browserTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export function createToastStore(timers: Timers = browserTimers) {
  // Derselbe Gegenstand, solange die Meldung steht (useSyncExternalStore vergleicht per ===).
  let current: Toast | null = null;
  let duration = TOAST_DURATION_MS;
  let handle: unknown = null;
  let nextId = 1;
  const listeners = new Set<() => void>();

  function emit() {
    for (const l of listeners) l();
  }

  function stopTimer() {
    if (handle !== null) timers.clear(handle);
    handle = null;
  }

  function startTimer() {
    stopTimer();
    if (!current) return;
    const id = current.id;
    handle = timers.set(() => dismiss(id), duration);
  }

  function dismiss(id?: number) {
    if (!current || (id !== undefined && current.id !== id)) return;
    stopTimer();
    current = null;
    emit();
  }

  function show(input: ToastInput): number {
    const id = nextId++;
    current = { id, message: input.message, action: input.action, link: input.link };
    duration = input.durationMs ?? TOAST_DURATION_MS;
    startTimer();
    emit();
    return id;
  }

  /** Aktion der Meldung ausführen; die Meldung verschwindet sofort (kein zweites Auslösen). */
  async function runAction(id: number) {
    const t = current;
    if (!t || t.id !== id || !t.action) return;
    dismiss(id);
    await t.action.run();
  }

  return {
    show,
    dismiss,
    runAction,
    /** Zeiger/Fokus auf der Meldung: nicht ablaufen lassen. */
    pause: (id: number) => {
      if (current?.id === id) stopTimer();
    },
    /** Zeiger/Fokus wieder weg: volle Dauer von vorn. */
    resume: (id: number) => {
      if (current?.id === id && handle === null) startTimer();
    },
    get: (): Toast | null => current,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type ToastStore = ReturnType<typeof createToastStore>;
