/**
 * Kennzeichen „Checkliste“ an einer Notiz, deren Kästchen nicht unter
 * „Aufgaben“ erscheinen (lib/tasks, `Note.checklist`). Text statt Farbe
 * allein; `title` erklärt kurz, was es bedeutet.
 */
export function ChecklistBadge({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-line ${compact ? "px-1.5 py-0 text-[0.6875rem]" : ""} ${className}`}
      title="Checkliste: Die Kästchen sind hier abhakbar, stehen aber nicht unter „Aufgaben“, in „Heute“ und in Erinnerungen."
      data-testid="checklist-badge"
    >
      Checkliste
    </span>
  );
}
