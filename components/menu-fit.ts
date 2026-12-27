/**
 * Platz für ein Aufklappmenü (components/menu-details.tsx, `fitWindow`):
 * nach unten, wenn es dort ganz hinpasst, sonst zur Seite mit mehr Platz —
 * dort auf den Platz begrenzt, gescrollt wird dann im Menü. Rein
 * (tests/misc/menu-fit.test.ts).
 */

/** Abstand zum Knopf (wie `mt-2`) und zum Fensterrand. */
export const MENU_GAP = 8;
/** Kleiner wird das Menü nie; in noch niedrigeren Fenstern scrollt die Seite mit. */
export const MENU_MIN_HEIGHT = 240;

export type MenuFit = { up: boolean; /** null = passt ganz, keine Grenze (und kein Beschnitt). */ maxHeight: number | null };

export function fitMenu({ buttonTop, buttonBottom, windowHeight, menuHeight }: { buttonTop: number; buttonBottom: number; windowHeight: number; menuHeight: number }): MenuFit {
  const below = Math.floor(windowHeight - buttonBottom - 2 * MENU_GAP);
  const above = Math.floor(buttonTop - 2 * MENU_GAP);
  if (menuHeight <= below) return { up: false, maxHeight: null };
  // Nach oben nur, wenn auch die Mindesthöhe hineinpasst: Über den Seitenanfang hinaus ließe sich nicht scrollen.
  const up = above > below && above >= Math.min(menuHeight, MENU_MIN_HEIGHT);
  const space = up ? above : below;
  return { up, maxHeight: menuHeight <= space ? null : Math.max(space, MENU_MIN_HEIGHT) };
}
