/** Filter der Nutzerliste (Benutzerverwaltung), rein — für die Liste und Tests. */
import type { UserStatus } from "@/lib/generated/prisma/client";

/** Suchtext einer Zeile: E-Mail und Name, klein geschrieben. */
export function userSearchText(u: { email: string; name: string | null }): string {
  return `${u.email} ${u.name ?? ""}`.toLowerCase();
}

/** Passt die Zeile zum Filter? Suche: alle Wörter müssen in E-Mail oder Name vorkommen. */
export function matchesUserFilter(row: { search: string; status: UserStatus }, query: string, status: UserStatus | ""): boolean {
  if (status && row.status !== status) return false;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((w) => row.search.includes(w));
}
