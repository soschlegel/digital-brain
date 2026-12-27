import { Badge } from "@/components/ui/badge";

/** Kennzeichen „Privat“ an Projekten (Liste, Projektkopf, Verwaltung). */
export function PrivateBadge({ className = "" }: { className?: string }) {
  return (
    <Badge
      tone="accent"
      className={className}
      title="Privates Projekt: Admins sehen keine Inhalte"
      data-testid="private-badge"
    >
      Privat
    </Badge>
  );
}
