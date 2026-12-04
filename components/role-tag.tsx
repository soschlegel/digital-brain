import type { MemberRole } from "@prisma/client";

import { MEMBER_ROLE_LABEL } from "./labels";

/**
 * Eigenes Recht an einem Projekt oder Topic als Etikett („Deine Rolle:
 * Verwalten“) — als bloßes Wort las es sich wie ein Link. `NONE` am Projekt
 * heißt: Zugriff nur über einzelne Topics. `compact` für Karten in Listen
 * (Übersicht, Projektliste): „Rolle: Verwalten“, etwas schmaler.
 */
export function RoleTag({
  role,
  className = "",
  testId,
  compact = false,
}: {
  role: MemberRole;
  className?: string;
  testId?: string;
  compact?: boolean;
}) {
  return (
    <span
      className={`inline-flex w-fit items-center gap-1 rounded-full border border-line bg-bg text-xs text-muted ${compact ? "px-1.5" : "px-2 py-0.5"} ${className}`}
      data-testid={testId}
      data-role={role}
    >
      {compact ? "Rolle:" : "Deine Rolle:"}{" "}
      <span className="font-medium text-ink">{role === "NONE" ? (compact ? "einzelne Topics" : "nur einzelne Topics") : MEMBER_ROLE_LABEL[role]}</span>
    </span>
  );
}
