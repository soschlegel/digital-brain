"use client";

import { useTransition } from "react";

import { setHiddenAction } from "@/app/(app)/navigation-actions";

import { EyeOffIcon } from "./icons";

/**
 * „Ausblenden“ im Projektkopf — dieselbe Aktion wie am Eintrag der
 * Seitenleiste. Rein persönlich; für alle anderen ändert sich nichts.
 */
export function HideButton({ projectId, hidden }: { projectId: string; hidden: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      aria-pressed={hidden}
      disabled={pending}
      title={hidden ? "Wieder in Seitenleiste, Listen und „Heute“ zeigen" : "Nur für dich: aus Seitenleiste, Listen, „Heute“ und Erinnerungen nehmen"}
      onClick={() => start(async () => void (await setHiddenAction(projectId, !hidden)))}
      className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-surface-2 px-2.5 text-xs text-muted hover:text-ink aria-pressed:text-accent-700 max-sm:min-h-11"
      data-testid="project-hide"
    >
      <EyeOffIcon size={14} />
      {hidden ? "Ausgeblendet · Einblenden" : "Ausblenden"}
    </button>
  );
}
