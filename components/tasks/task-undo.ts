"use client";

import { toggleTaskAction } from "@/app/(app)/projekte/task-actions";
import { actionFailure } from "@/components/connection";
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
 * lib/access); scheitert es, steht der Fehler in einer neuen Meldung — nach
 * einem Verbindungsabbruch wieder mit „Rückgängig“.
 */

/** Längere Texte gekürzt, damit die Meldung am Handy nicht mehrzeilig wird. */
const TEXT_MAX = 60;

let last: { taskId: string; toastId: number } | null = null;

export function announceTaskDone(taskId: string, text: string, refresh: () => void) {
  const short = text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1).trimEnd()}…` : text;
  // Fehler etwas länger zeigen: Man soll ihn lesen können.
  const durationMs = TOAST_DURATION_MS * 1.5;
  const undo = async () => {
    try {
      const res = await runOwnChange((id) => toggleTaskAction(taskId, false, id));
      if (res.ok) return; // Die Antwort der Action hat die neue Seite mitgebracht.
      showToast({ message: res.error ?? "Rückgängig ging nicht.", durationMs });
      refresh();
    } catch (err) {
      // Kein Neuladen ohne Verbindung (components/connection.ts). Die Zeile ist
      // schon weg: Ein zweiter Versuch geht am schnellsten über diese Meldung.
      const message = actionFailure(err, { result: "nicht rückgängig gemacht" });
      last = { taskId, toastId: showToast({ message, action: { label: "Rückgängig", run: undo }, durationMs }) };
    }
  };
  last = { taskId, toastId: showToast({ message: `Erledigt · ${short}`, action: { label: "Rückgängig", run: undo } }) };
}

/** Wieder geöffnet (z. B. über die Checkbox selbst): passende Meldung schließen. */
export function dismissTaskDone(taskId: string) {
  if (last?.taskId !== taskId) return;
  dismissToast(last.toastId);
  last = null;
}
