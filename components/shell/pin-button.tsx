"use client";

import { useTransition } from "react";

import { setPinAction } from "@/app/(app)/navigation-actions";
import { useLeaveGuard } from "@/components/leave-guard";

import { PinIcon } from "./icons";

/** „Anheften“ im Projektkopf — dieselbe Aktion wie am Eintrag der Seitenleiste. */
export function PinButton({ projectId, pinned }: { projectId: string; pinned: boolean }) {
  const [pending, start] = useTransition();
  useLeaveGuard(pending);
  return (
    <button
      type="button"
      aria-pressed={pinned}
      disabled={pending}
      onClick={() => start(async () => void (await setPinAction(projectId, !pinned)))}
      className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-surface-2 px-2.5 text-xs text-muted hover:text-ink aria-pressed:text-accent-700 max-sm:min-h-11"
      data-testid="project-pin"
    >
      <PinIcon size={14} />
      {pinned ? "Angeheftet" : "Anheften"}
    </button>
  );
}
