"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { resolveDueAction } from "@/app/(app)/projekte/task-actions";
import { actionFailure } from "@/components/connection";
import { useLeaveGuard } from "@/components/leave-guard";
import { runOwnChange } from "@/components/realtime/own-changes";
import type { DueSuggestionItem } from "@/lib/tasks/due-suggestions";

type Decision = "accept" | "dismiss";

function useResolve() {
  const router = useRouter();
  const [pending, start] = useTransition();
  useLeaveGuard(pending);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const resolve = (decision: Decision, items: DueSuggestionItem[]) => {
    setError(null);
    setMessage(null);
    start(async () => {
      try {
        const res = await runOwnChange((id) => resolveDueAction(decision, items, id));
        if (res.ok) setMessage(res.message ?? null);
        else {
          setError(res.error ?? "Fehler.");
          // Zeile inzwischen geändert: den aktuellen Stand holen.
          router.refresh();
        }
      } catch (err) {
        setError(actionFailure(err));
      }
    });
  };
  return { pending, error, message, resolve };
}

const BUTTON = "link inline-flex min-h-11 items-center disabled:opacity-50 sm:min-h-6";

/**
 * Vorschlag an einer Aufgabe: ein Datum ohne `@` in ihrer Zeile. Nur
 * `<span>`s, damit er auch im Fließtext der gelesenen Notiz stehen darf. Ohne
 * Schreibrecht bleibt der Hinweis ohne Knöpfe.
 */
export function DueSuggestion({ taskId, date, label, canEdit, className = "" }: { taskId: string; date: string; label: string; canEdit: boolean; className?: string }) {
  const { pending, error, resolve } = useResolve();
  const items = [{ taskId, date }];
  return (
    <span className={`flex flex-wrap items-center gap-x-3 text-xs text-muted ${className}`} data-testid="due-suggestion">
      <span>
        Datum erkannt: <span className="font-medium text-ink">{label}</span>
        {canEdit && <span className="max-sm:hidden"> – als Fälligkeit übernehmen?</span>}
      </span>
      {canEdit && (
        <span className="flex flex-wrap items-center gap-x-4">
          <button type="button" className={BUTTON} disabled={pending} onClick={() => resolve("accept", items)} aria-label={`${label} als Fälligkeit übernehmen`} data-testid="due-suggestion-accept">
            Übernehmen
          </button>
          <button type="button" className={BUTTON} disabled={pending} onClick={() => resolve("dismiss", items)} data-testid="due-suggestion-dismiss">
            Kein Fälligkeitsdatum
          </button>
        </span>
      )}
      {error && (
        <span role="alert" className="basis-full text-danger" data-testid="due-suggestion-error">
          {error}
        </span>
      )}
    </span>
  );
}

/** „Alle übernehmen“ / „Alle verwerfen“ für die Vorschläge der gezeigten Seite. */
export function DueSuggestionBulk({ items }: { items: DueSuggestionItem[] }) {
  const { pending, error, message, resolve } = useResolve();
  const ask = (decision: Decision) => {
    const n = items.length === 1 ? "1 Vorschlag" : `${items.length} Vorschläge`;
    const question = decision === "accept" ? `${n} dieser Seite als Fälligkeit übernehmen? In den Notizen kommt ein @ vor das Datum.` : `${n} dieser Seite verwerfen? Die Aufgaben bleiben ohne Fälligkeit.`;
    if (window.confirm(question)) resolve(decision, items);
  };
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="due-suggestion-bulk">
      {items.length > 0 && (
        <>
          <button type="button" className="btn" disabled={pending} onClick={() => ask("accept")} data-testid="due-suggestion-accept-all">
            Alle übernehmen
          </button>
          <button type="button" className="btn" disabled={pending} onClick={() => ask("dismiss")} data-testid="due-suggestion-dismiss-all">
            Alle verwerfen
          </button>
        </>
      )}
      <span role="status" className="text-sm text-muted">
        {pending ? "Einen Moment …" : message}
      </span>
      {error && (
        <span role="alert" className="text-sm text-danger">
          {error}
        </span>
      )}
    </div>
  );
}
