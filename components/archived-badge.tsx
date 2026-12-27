import { Badge } from "@/components/ui/badge";

/**
 * Kennzeichen „Archiviert“ (für alle schreibgeschützt, lib/access Regel 7)
 * bzw. „Ausgeblendet“ (nur für mich) neben dem Projektnamen — überall, wo
 * der Name steht. Text statt Farbe allein; `title` erklärt kurz.
 */
export function ArchivedBadge({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  return (
    <Badge
      size={compact ? "sm" : "md"}
      className={className}
      title="Archiviert: für alle schreibgeschützt"
      data-testid="archived-badge"
    >
      Archiviert
    </Badge>
  );
}

export function HiddenBadge({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  return (
    <Badge
      tone="outline"
      size={compact ? "sm" : "md"}
      className={className}
      title="Ausgeblendet: nur für dich, alle anderen sehen das Projekt wie bisher"
      data-testid="hidden-badge"
    >
      Ausgeblendet
    </Badge>
  );
}
