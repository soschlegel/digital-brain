import { Badge } from "@/components/ui/badge";

/**
 * Kennzeichen „Checkliste“ an einer Notiz, deren Kästchen nicht unter
 * „Aufgaben“ erscheinen (lib/tasks, `Note.checklist`). Text statt Farbe
 * allein; `title` erklärt kurz, was es bedeutet.
 */
export function ChecklistBadge({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  return (
    <Badge
      size={compact ? "sm" : "md"}
      className={className}
      title="Checkliste: Die Kästchen sind hier abhakbar, stehen aber nicht unter „Aufgaben“, in „Heute“ und in Erinnerungen."
      data-testid="checklist-badge"
    >
      Checkliste
    </Badge>
  );
}
