"use client";

import { ActionForm } from "@/components/action-form";
import { closingAction, type FormStateAction } from "@/components/menu-action";

/** Der Hinweis samt Knopf verschwindet: Fokus auf „Mehr“ des Eintrags, wo es nach dem Archivieren auch steht. */
function focusMore() {
  document.querySelector<HTMLElement>('[data-testid="content-more"] > summary')?.focus();
}

/** „Wiederherstellen“ im Hinweis über einem archivierten Eintrag — meldet das Ergebnis wie die Aktionen unter „Mehr“. */
export function RestoreEntryForm({ action }: { action: FormStateAction }) {
  return (
    <ActionForm action={closingAction(action, focusMore)} submitLabel="Wiederherstellen" submitClassName="btn self-start" resetOnSuccess={false}>
      {null}
    </ActionForm>
  );
}
