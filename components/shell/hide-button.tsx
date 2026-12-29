"use client";

import { useTransition } from "react";

import { setHiddenAction } from "@/app/(app)/navigation-actions";
import { useLeaveGuard } from "@/components/leave-guard";
import { showToast } from "@/components/ui/toast";

import { EyeOffIcon } from "./icons";

/**
 * Projekt aus- bzw. einblenden; nach dem Ausblenden die Meldung
 * „‚Name‘ ausgeblendet · Rückgängig“ — das Projekt verschwindet dabei aus
 * der Seitenleiste, und ohne Meldung wüsste niemand, wohin (zurück ginge es
 * sonst nur über Einstellungen → Navigation). Was erlaubt ist, entscheidet
 * die Action (nur die eigene Einstellung, lib/navigation/hidden).
 */
export async function toggleProjectHidden(project: { id: string; name: string }, hide: boolean): Promise<void> {
  const res = await setHiddenAction(project.id, hide);
  if (!res.ok) {
    showToast({ message: hide ? "Ausblenden hat nicht geklappt." : "Einblenden hat nicht geklappt." });
    return;
  }
  if (!hide) return;
  showToast({
    message: `„${project.name}“ ausgeblendet`,
    action: {
      label: "Rückgängig",
      run: async () => {
        const undo = await setHiddenAction(project.id, false);
        showToast({ message: undo.ok ? `„${project.name}“ wieder eingeblendet` : "Rückgängig hat nicht geklappt." });
      },
    },
  });
}

/**
 * „Ausblenden“ im Projektkopf — dieselbe Aktion wie am Eintrag der
 * Seitenleiste. Rein persönlich; für alle anderen ändert sich nichts.
 */
export function HideButton({ projectId, projectName, hidden }: { projectId: string; projectName: string; hidden: boolean }) {
  const [pending, start] = useTransition();
  useLeaveGuard(pending);
  return (
    <button
      type="button"
      aria-pressed={hidden}
      disabled={pending}
      title={hidden ? "Wieder in Seitenleiste, Listen und „Heute“ zeigen" : "Nur für dich: aus Seitenleiste, Listen, „Heute“ und Erinnerungen nehmen"}
      onClick={() => start(() => toggleProjectHidden({ id: projectId, name: projectName }, !hidden))}
      className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-surface-2 px-2.5 text-xs text-muted hover:text-ink aria-pressed:text-accent-700 max-sm:min-h-11"
      data-testid="project-hide"
    >
      <EyeOffIcon size={14} />
      {hidden ? "Ausgeblendet · Einblenden" : "Ausblenden"}
    </button>
  );
}
