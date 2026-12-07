/**
 * Cookie „Seitenleiste eingeklappt“ je Person (Name mit Nutzer-Id, wie
 * `db_neu_<id>`): Der Browser setzt es beim Umschalten, das App-Layout liest
 * es beim Rendern — so steht die Leiste schon im ersten HTML richtig.
 */
export function sidebarCookieName(userId: string): string {
  return `db_leiste_${userId}`;
}

export const SIDEBAR_COLLAPSED = "schmal";
export const SIDEBAR_EXPANDED = "breit";
