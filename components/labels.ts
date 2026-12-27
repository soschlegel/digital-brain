import type { MemberRole, UserRole, UserStatus } from "@/lib/generated/prisma/client";

export const MEMBER_ROLE_LABEL: Record<MemberRole, string> = {
  NONE: "Kein Zugriff",
  VIEWER: "Lesen",
  EDITOR: "Bearbeiten",
  MANAGER: "Verwalten",
};

export const USER_ROLE_LABEL: Record<UserRole, string> = { ADMIN: "Admin", USER: "Nutzer" };

export const USER_STATUS_LABEL: Record<UserStatus, string> = {
  INVITED: "Eingeladen",
  ACTIVE: "Aktiv",
  BLOCKED: "Gesperrt",
};

const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" });

export function formatDateTime(d: Date | null | undefined): string {
  return d ? dateFmt.format(d) : "—";
}

/** Person für „geändert … von …“: Name, sonst E-Mail; „—“, wenn es sie nicht (mehr) gibt. */
export function who(u: { email: string; name: string | null } | null | undefined): string {
  return u ? (u.name ?? u.email) : "—";
}
