/** Kennzeichen „Privat“ an Projekten (Liste, Projektkopf, Verwaltung). */
export function PrivateBadge({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium text-accent-700 ring-1 ring-line ${className}`}
      title="Privates Projekt: Admins sehen keine Inhalte"
      data-testid="private-badge"
    >
      Privat
    </span>
  );
}
