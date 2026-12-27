/** Platz für Aufklappmenüs (components/menu-fit.ts): Richtung und Höhe. */
import { describe, expect, it } from "vitest";

import { fitMenu, MENU_MIN_HEIGHT } from "@/components/menu-fit";

describe("fitMenu", () => {
  it("passt das Menü nach unten, bleibt es unbegrenzt", () => {
    expect(fitMenu({ buttonTop: 104, buttonBottom: 138, windowHeight: 800, menuHeight: 400 })).toEqual({ up: false, maxHeight: null });
  });

  it("zu lang („Mehr“ an der Notiz, 1440×800 und 1280×720): bis zum Fensterrand begrenzt", () => {
    expect(fitMenu({ buttonTop: 104, buttonBottom: 138, windowHeight: 800, menuHeight: 1076 })).toEqual({ up: false, maxHeight: 646 });
    expect(fitMenu({ buttonTop: 104, buttonBottom: 138, windowHeight: 720, menuHeight: 1076 })).toEqual({ up: false, maxHeight: 566 });
  });

  it("Knopf weit unten: öffnet nach oben, dort nur bei Bedarf begrenzt", () => {
    expect(fitMenu({ buttonTop: 650, buttonBottom: 684, windowHeight: 720, menuHeight: 300 })).toEqual({ up: true, maxHeight: null });
    expect(fitMenu({ buttonTop: 650, buttonBottom: 684, windowHeight: 720, menuHeight: 1076 })).toEqual({ up: true, maxHeight: 634 });
  });

  it("sehr niedriges Fenster: Mindesthöhe nach unten, nie über den oberen Rand hinaus", () => {
    expect(fitMenu({ buttonTop: 180, buttonBottom: 214, windowHeight: 320, menuHeight: 1076 })).toEqual({ up: false, maxHeight: MENU_MIN_HEIGHT });
  });
});
