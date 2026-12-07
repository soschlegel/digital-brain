/**
 * Kennzeichen „Archiviert“ (für alle schreibgeschützt, lib/access Regel 7)
 * bzw. „Ausgeblendet“ (nur für mich) neben dem Projektnamen — überall, wo
 * der Name steht. Text statt Farbe allein; `title` erklärt kurz.
 */
export function ArchivedBadge({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-line ${compact ? "px-1.5 py-0 text-[0.6875rem]" : ""} ${className}`}
      title="Archiviert: für alle schreibgeschützt"
      data-testid="archived-badge"
    >
      Archiviert
    </span>
  );
}

export function HiddenBadge({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs text-muted ring-1 ring-line ${compact ? "px-1.5 py-0 text-[0.6875rem]" : ""} ${className}`}
      title="Ausgeblendet: nur für dich, alle anderen sehen das Projekt wie bisher"
      data-testid="hidden-badge"
    >
      Ausgeblendet
    </span>
  );
}
