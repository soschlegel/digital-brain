"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { toggleTaskAction } from "@/app/(app)/projekte/task-actions";
import { actionFailure } from "@/components/connection";
import { useLeaveGuard } from "@/components/leave-guard";
import { runOwnChange } from "@/components/realtime/own-changes";

import { announceTaskDone, dismissTaskDone } from "./task-undo";

/** Schmal ab dieser Breite nicht mehr (Tailwind `sm`). */
const WIDE = "(min-width: 640px)";

/**
 * Checkbox einer Aufgabe (Liste und gelesene Notiz). Ändert über die Server
 * Action genau die Zeile in der Notiz; bis zur Antwort zeigt sie den neuen
 * Stand, bei einem Fehler (z. B. Zeile inzwischen geändert) wieder den alten
 * samt Meldung. Reißt die Verbindung ab, ist ungewiss, ob gespeichert wurde:
 * Den wahren Stand bringt dann LiveRefresh. Am Handy ist die Trefferfläche
 * 44 × 44 px (das Kästchen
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
  useLeaveGuard(pending);
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Neuer Stand vom Server (z. B. Live-Aktualisierung) gewinnt gegen den vorläufigen.
  const [seen, setSeen] = useState(checked);
  if (seen !== checked) {
    setSeen(checked);
    setOptimistic(null);
    setError(null);
  }
  const shown = optimistic ?? checked;
  return (
    <>
    <span className="mr-1 inline-flex items-center align-middle">
      <label
        className={`inline-flex shrink-0 items-center justify-center max-sm:-my-3 max-sm:-ml-3 max-sm:-mr-2 max-sm:h-11 max-sm:w-11 ${disabled ? "" : "cursor-pointer"}`}
        title={title}
        data-testid="task-checkbox-target"
      >
        <input
          type="checkbox"
          id={inputId}
          className="h-5 w-5 cursor-pointer disabled:cursor-default sm:h-4 sm:w-4"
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
              let res;
              try {
                res = await runOwnChange((id) => toggleTaskAction(taskId, next, id));
              } catch (err) {
                setError(actionFailure(err));
                setOptimistic(null);
                return;
              }
              if (!res.ok) {
                setError(res.error ?? "Fehler.");
                setOptimistic(null);
                // Bei Erfolg bringt die Antwort der Action die neue Seite mit; nach
                // einem Fehler (z. B. Zeile inzwischen geändert) den Stand holen.
                router.refresh();
              } else if (next && undo !== undefined) {
                announceTaskDone(taskId, undo, () => router.refresh());
              }
            });
          }}
        />
      </label>
    </span>
    {/* In einer Zeile (flex-wrap) steht die Meldung darunter, sonst drückte sie am
        Handy den Aufgabentext weg; im Fließtext der Notiz direkt am Kästchen. */}
    {error && (
      <span role="alert" className="order-last mr-2 basis-full text-xs text-danger max-sm:pb-3" data-testid="task-error">
        {error}
      </span>
    )}
    </>
  );
}

/**
 * Zeilentext einer Aufgabe in Listen. Am Handy hakt ein Tipp darauf ab (wie
 * die Checkbox, deren Beschriftung er ist) — der Text ist dort kein Link.
 * Breit öffnet ein Klick die Detailansicht (`href`), hakt aber nie ab; wer
 * den Text markiert, bleibt auf der Seite. Ohne Schreibrecht gibt es nichts
 * abzuhaken, dann ist der Text überall ein Link. Per Tastatur führt der
 * eigene Link der Zeile dorthin (TaskRow).
 */
export function TaskTextToggle({ htmlFor, href, disabled, className, children }: { htmlFor: string; href: string; disabled?: boolean; className?: string; children: React.ReactNode }) {
  const router = useRouter();
  if (disabled) {
    return (
      <Link href={href} className={`hover:underline ${className ?? ""}`}>
        {children}
      </Link>
    );
  }
  return (
    <label
      htmlFor={htmlFor}
      className={`cursor-pointer sm:hover:underline ${className ?? ""}`}
      onClick={(e) => {
        if (!window.matchMedia(WIDE).matches) return;
        e.preventDefault();
        if (window.getSelection()?.toString()) return;
        if (e.ctrlKey || e.metaKey) window.open(href, "_blank", "noopener");
        else router.push(href);
      }}
    >
      {children}
    </label>
  );
}
