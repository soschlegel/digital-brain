"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { dismissAiTaskAction, takeAiTaskAction } from "@/app/(app)/projekte/llm-actions";
import type { SuggestSourceType } from "@/lib/llm/suggest";

/**
 * „Als Aufgabe übernehmen“ (Checkbox-Zeile in der Notiz bzw. in der Notiz
 * „Aufgaben“ am Ort) und „Verwerfen“ für einen KI-Aufgabenvorschlag. Rechte
 * prüft der Dienst (EDITOR).
 */
export function AiTaskButtons({ sourceType, sourceId, suggestionKey }: { sourceType: SuggestSourceType; sourceId: string; suggestionKey: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      const r = await fn();
      setMessage(r.ok ? (r.message ? { ok: true, text: r.message } : null) : { ok: false, text: r.error ?? "Fehler." });
      router.refresh();
    });
  return (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn" disabled={pending} data-testid="ai-task-take" onClick={() => run(() => takeAiTaskAction(sourceType, sourceId, suggestionKey))}>
        {pending ? "Übernimmt…" : "Als Aufgabe übernehmen"}
      </button>
      <button
        type="button"
        className="link inline-flex min-h-11 items-center text-xs sm:min-h-0"
        disabled={pending}
        data-testid="ai-task-dismiss"
        onClick={() => run(() => dismissAiTaskAction(sourceType, sourceId, suggestionKey))}
      >
        Verwerfen
      </button>
      {message && (
        <span role={message.ok ? "status" : "alert"} className={`text-xs ${message.ok ? "text-muted" : "text-danger"}`} data-testid="ai-task-message">
          {message.text}
        </span>
      )}
    </span>
  );
}
