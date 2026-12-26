"use client";

import { toggleTaskAction } from "@/app/(app)/projekte/task-actions";
import { runOwnChange } from "@/components/realtime/own-changes";
import { dismissToast, showToast } from "@/components/ui/toast";
import { TOAST_DURATION_MS } from "@/components/ui/toast-store";

/**
 * Meldung „Erledigt · <Text> · Rückgängig“ nach dem Abhaken in
 * Aufgabenlisten — über den allgemeinen Meldungs-Baustein
 * (components/ui/toast.tsx: ein Host im Layout, eine Live-Region, 6 s,
 * angehalten bei Zeiger oder Fokus, ×). In Listen mit offenen Aufgaben
 * verschwindet die Zeile nach dem Abhaken; ein versehentlicher Tipp soll
 * sich ohne Suchen zurücknehmen lassen. Rückgängig setzt die Aufgabe über
 * dieselbe Server Action wieder offen (Rechte prüft der Dienst über
 * lib/access); scheitert es, steht der Fehler in einer neuen Meldung.
 */

/** Längere Texte gekürzt, damit die Meldung am Handy nicht mehrzeilig wird. */
const TEXT_MAX = 60;

let last: { taskId: string; toastId: number } | null = null;

export function announceTaskDone(taskId: string, text: string, refresh: () => void) {
  const short = text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1).trimEnd()}…` : text;
  const toastId = showToast({
    message: `Erledigt · ${short}`,
    action: {
      label: "Rückgängig",
      run: async () => {
        const res = await runOwnChange((id) => toggleTaskAction(taskId, false, id)).catch(() => ({ ok: false, error: "Keine Verbindung — Rückgängig ging nicht." }));
        // Fehler etwas länger zeigen: Man soll ihn lesen können.
        // Neu laden nur dann: Bei Erfolg bringt die Antwort der Action die neue Seite mit.
        if (!res.ok) {
          showToast({ message: res.error ?? "Rückgängig ging nicht.", durationMs: TOAST_DURATION_MS * 1.5 });
          refresh();
        }
      },
    },
  });
  last = { taskId, toastId };
}

/** Wieder geöffnet (z. B. über die Checkbox selbst): passende Meldung schließen. */
export function dismissTaskDone(taskId: string) {
  if (last?.taskId !== taskId) return;
  dismissToast(last.toastId);
  last = null;
}
