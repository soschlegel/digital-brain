import type { MemberRole } from "@prisma/client";

import { MEMBER_ROLE_LABEL } from "./labels";

/**
 * Eigenes Recht an einem Projekt oder Topic als Etikett („Deine Rolle:
 * Verwalten“) — als bloßes Wort las es sich wie ein Link. `NONE` am Projekt
 * heißt: Zugriff nur über einzelne Topics.
 */
export function RoleTag({ role, className = "", testId }: { role: MemberRole; className?: string; testId?: string }) {
  return (
    <span
      className={`inline-flex w-fit items-center gap-1 rounded-full border border-line bg-bg px-2 py-0.5 text-xs text-muted ${className}`}
      data-testid={testId}
      data-role={role}
    >
      Deine Rolle:{" "}
      <span className="font-medium text-ink">{role === "NONE" ? "nur einzelne Topics" : MEMBER_ROLE_LABEL[role]}</span>
    </span>
  );
}
