"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { dismissCalendarAction } from "@/app/(app)/projekte/calendar-actions";

/** „Kein Termin“: blendet den Vorschlag für alle aus, die die Notiz sehen. */
export function DismissButton({ noteId, suggestionKey }: { noteId: string; suggestionKey: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="link inline-flex min-h-11 items-center text-xs sm:min-h-0"
      disabled={pending}
      data-testid="date-suggestion-dismiss"
      onClick={() =>
        start(async () => {
          await dismissCalendarAction(noteId, suggestionKey, false);
          router.refresh();
        })
      }
    >
      Kein Termin
    </button>
  );
}
