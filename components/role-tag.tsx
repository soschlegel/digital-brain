import type { MemberRole } from "@/lib/generated/prisma/client";

import { MEMBER_ROLE_LABEL } from "./labels";

/**
 * Am Handy im Kopf eines Orts ausblenden, sobald darunter eine Detailseite
 * steht (`data-compact-head`, Gruppe `group/place` im Layout) — reines CSS
 * (:has), damit nichts flackert. Ab Tablet-Breite bleibt das Etikett.
 */
export const COMPACT_HIDE = "max-sm:group-has-[[data-compact-head]]/place:hidden";

/** Etikett für Verwalter eines archivierten Projekts (Rolle ist dort gedeckelt). */
export const ARCHIVED_MANAGER_LABEL = "Verwalten (archiviert)";

/**
 * Eigenes Recht an einem Projekt oder Topic als Etikett („Deine Rolle:
 * Verwalten“) — als bloßes Wort las es sich wie ein Link. `NONE` am Projekt
 * heißt: Zugriff nur über einzelne Topics. `compact` für Karten in Listen
 * (Übersicht, Projektliste): „Rolle: Verwalten“, etwas schmaler.
 *
 * `archivedManager`: Verwalter eines archivierten Projekts. Die wirksame Rolle
 * ist dort auf Lesen gedeckelt (lib/access, Regel 7), Wiederherstellen und
 * Löschen bleiben aber erlaubt — das Etikett sagt es („Verwalten (archiviert)“).
 * Nur Anzeige, die Rechte entscheidet lib/access.
 */
export function RoleTag({
  role,
  className = "",
  testId,
  compact = false,
  archivedManager = false,
}: {
  role: MemberRole;
  className?: string;
  testId?: string;
  compact?: boolean;
  archivedManager?: boolean;
}) {
  return (
    <span
      className={`inline-flex w-fit items-center gap-1 rounded-full bg-surface-2 text-xs text-muted ${compact ? "px-2" : "px-2.5 py-0.5"} ${className}`}
      data-testid={testId}
      data-role={role}
    >
      {compact ? "Rolle:" : "Deine Rolle:"}{" "}
      <span className="font-medium text-ink">
        {archivedManager ? ARCHIVED_MANAGER_LABEL : role === "NONE" ? (compact ? "einzelne Topics" : "nur einzelne Topics") : MEMBER_ROLE_LABEL[role]}
      </span>
    </span>
  );
}
