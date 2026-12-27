/**
 * Platz für ein Aufklappmenü (components/menu-details.tsx, `fitWindow`):
 * nach unten, wenn es dort ganz hinpasst, sonst zur Seite mit mehr Platz —
 * dort auf den Platz begrenzt, gescrollt wird dann im Menü. Rein
 * (tests/misc/menu-fit.test.ts).
 */

/** Abstand zum Knopf (wie `mt-2`) und zum Fensterrand. */
export const MENU_GAP = 8;
/** Kleiner wird das Menü nie; in noch niedrigeren Fenstern scrollt die Seite mit. Klein genug für ein Handy im Querformat. */
export const MENU_MIN_HEIGHT = 160;

export type MenuFit = {
  up: boolean;
  /** null = passt ganz, keine Grenze (und kein Beschnitt). */
  maxHeight: number | null;
  /** Selbst mit Mindesthöhe ragt es über den Rand: Dann muss die Seite scrollen dürfen, sonst wäre das Ende unerreichbar. */
  beyond: boolean;
};

/** `top`/`bottom`: Grenzen des freien Bereichs — am Handy ohne Kopfzeile, untere Leiste und Tastatur. */
export function fitMenu({ buttonTop, buttonBottom, top = 0, bottom, menuHeight }: { buttonTop: number; buttonBottom: number; top?: number; bottom: number; menuHeight: number }): MenuFit {
  const below = Math.floor(bottom - buttonBottom - 2 * MENU_GAP);
  const above = Math.floor(buttonTop - top - 2 * MENU_GAP);
  if (menuHeight <= below) return { up: false, maxHeight: null, beyond: false };
  // Nach oben nur, wenn auch die Mindesthöhe hineinpasst: Über den Seitenanfang hinaus ließe sich nicht scrollen.
  const up = above > below && above >= Math.min(menuHeight, MENU_MIN_HEIGHT);
  const space = up ? above : below;
  if (menuHeight <= space) return { up, maxHeight: null, beyond: false };
  return { up, maxHeight: Math.max(space, MENU_MIN_HEIGHT), beyond: space < MENU_MIN_HEIGHT };
}

/**
 * Wie weit ein begrenztes Menü rollen muss, damit ein darin aufgeklapptes
 * Feld (Ortswahl) ganz zu sehen ist. Der Knopf des Felds bleibt dabei
 * sichtbar — ist das Menü niedriger als das Feld, steht der Knopf oben und
 * der Rest ist über die Scrollleiste erreichbar.
 */
export function revealScroll({ boxTop, boxBottom, buttonTop, fieldBottom }: { boxTop: number; boxBottom: number; buttonTop: number; fieldBottom: number }): number {
  return Math.max(0, Math.ceil(Math.min(fieldBottom + MENU_GAP - boxBottom, buttonTop - MENU_GAP - boxTop)));
}
