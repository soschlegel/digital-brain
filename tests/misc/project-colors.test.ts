import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  PROJECT_COLOR_INFO,
  PROJECT_COLORS,
  contrastRatio,
  defaultProjectColor,
  isProjectColor,
  projectColorField,
  projectColorOf,
  rgbTriplet,
  textOn,
} from "@/lib/projects/colors";

/** Liest die Design-Tokens (hell und dunkel) aus app/globals.css. */
function tokens(): Record<"light" | "dark", Record<string, string>> {
  const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
  const block = (src: string) =>
    Object.fromEntries(
      [...src.matchAll(/--([a-z0-9-]+):\s*(\d+)\s+(\d+)\s+(\d+);/g)].map((m) => [m[1], `#${[m[2], m[3], m[4]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`]),
    );
  const light = css.slice(css.indexOf(":root {"), css.indexOf("@media (prefers-color-scheme: dark)"));
  const darkStart = css.indexOf("@media (prefers-color-scheme: dark)");
  const dark = css.slice(darkStart, css.indexOf("html {", darkStart));
  return { light: block(light), dark: block(dark) };
}

describe("Projektfarben", () => {
  it("Eingabe nur aus der Palette, leer = Standardfarbe", () => {
    expect(projectColorField.parse("gruen")).toBe("gruen");
    expect(projectColorField.parse(" blau ")).toBe("blau");
    expect(projectColorField.parse("")).toBeNull();
    expect(projectColorField.parse("auto")).toBeNull();
    for (const bad of ["#ff0000", "red", "gruen;background:url(x)", "Grün", "rgb(0 0 0)"]) {
      expect(projectColorField.safeParse(bad).success, bad).toBe(false);
    }
    expect(isProjectColor("violett")).toBe(true);
    expect(isProjectColor("lila")).toBe(false);
  });

  it("Standardfarbe aus der Id: stabil, aus der Palette, gestreut", () => {
    const ids = Array.from({ length: 200 }, (_, i) => `c${i.toString(36)}x${(i * 7919).toString(36)}`);
    for (const id of ids) {
      expect(defaultProjectColor(id)).toBe(defaultProjectColor(id));
      expect(PROJECT_COLORS).toContain(defaultProjectColor(id));
    }
    // Bestehende Projekte sollen sofort unterschiedlich aussehen: alle acht Grundfarben kommen vor.
    expect(new Set(ids.map(defaultProjectColor)).size).toBe(8);
    expect(projectColorOf({ id: "abc", color: null })).toBe(defaultProjectColor("abc"));
    expect(projectColorOf({ id: "abc", color: "rot" })).toBe("rot");
    // Unbekannter Wert in der Datenbank (z. B. aus einer späteren Version) → Standard statt Fehler.
    expect(projectColorOf({ id: "abc", color: "magenta" })).toBe(defaultProjectColor("abc"));
  });

  it("Buchstabe auf der Kachel ≥ 4,5:1, Kachel auf den Flächen ≥ 3:1 — in beiden Designs", () => {
    const t = tokens();
    for (const c of PROJECT_COLORS) {
      for (const tone of ["light", "dark"] as const) {
        const hex = PROJECT_COLOR_INFO[c][tone];
        expect(contrastRatio(hex, textOn(hex)), `${c} ${tone} Buchstabe`).toBeGreaterThanOrEqual(4.5);
        for (const surface of ["bg", "sidebar", "surface"]) {
          expect(contrastRatio(hex, t[tone][surface]), `${c} ${tone} auf ${surface}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
    expect(rgbTriplet("#3fa66b")).toBe("63 166 107");
  });
});

describe("Design-Tokens: Textkontrast ≥ 4,5:1", () => {
  const t = tokens();
  for (const tone of ["light", "dark"] as const) {
    it(`${tone === "light" ? "helles" : "dunkles"} Design`, () => {
      const v = t[tone];
      for (const surface of ["bg", "sidebar", "surface", "surface-2", "accent-50"]) {
        for (const text of ["ink", "muted", "accent-700", "danger"]) {
          expect(contrastRatio(v[text], v[surface]), `${text} auf ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      // Weißer Text auf dem Hauptknopf.
      expect(contrastRatio("#ffffff", v["accent-600"])).toBeGreaterThanOrEqual(4.5);
    });
  }
});
