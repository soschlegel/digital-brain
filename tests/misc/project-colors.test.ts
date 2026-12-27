import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  PROJECT_COLOR_INFO,
  PROJECT_COLORS,
  contrastRatio,
  defaultProjectColor,
  isProjectColor,
  leastUsedColor,
  hexToRgb,
  projectColorField,
  projectColorOf,
  rgbTriplet,
  textOn,
} from "@/lib/projects/colors";

/** Farbabstand CIE76 in Lab (D65) — grob, aber genug, um Verwechslungen zu erkennen. */
function deltaE(a: string, b: string): number {
  const lab = (hex: string) => {
    const [r, g, bl] = hexToRgb(hex).map((c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((r * 0.4124 + g * 0.3576 + bl * 0.1805) / 0.95047);
    const y = f(r * 0.2126 + g * 0.7152 + bl * 0.0722);
    const z = f((r * 0.0193 + g * 0.1192 + bl * 0.9505) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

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
    expect(new Set(ids.map(defaultProjectColor)).size).toBe(PROJECT_COLORS.length);
    expect(projectColorOf({ id: "abc", color: null })).toBe(defaultProjectColor("abc"));
    expect(projectColorOf({ id: "abc", color: "rot" })).toBe("rot");
    // Unbekannter Wert in der Datenbank (z. B. aus einer späteren Version) → Standard statt Fehler.
    expect(projectColorOf({ id: "abc", color: "magenta" })).toBe(defaultProjectColor("abc"));
  });

  it("Neue Projekte: seltenste Farbe, bei Gleichstand Palettenreihenfolge", () => {
    expect(leastUsedColor(new Map())).toBe(PROJECT_COLORS[0]);
    const counts = new Map<string, number>(PROJECT_COLORS.map((c) => [c, 2]));
    counts.set("tuerkis", 1);
    counts.set("rot", 1);
    expect(leastUsedColor(counts)).toBe("tuerkis");
    // Reihum: nach jedem Anlegen die nächste Farbe.
    const used = new Map<string, number>();
    const order = Array.from({ length: PROJECT_COLORS.length + 2 }, () => {
      const c = leastUsedColor(used);
      used.set(c, (used.get(c) ?? 0) + 1);
      return c;
    });
    expect(order).toEqual([...PROJECT_COLORS, PROJECT_COLORS[0], PROJECT_COLORS[1]]);
  });

  it("Farben klar unterscheidbar: Abstand jedes Paars, Nachbarn in der Palette besonders weit", () => {
    for (const tone of ["light", "dark"] as const) {
      for (let i = 0; i < PROJECT_COLORS.length; i++) {
        for (let j = i + 1; j < PROJECT_COLORS.length; j++) {
          const d = deltaE(PROJECT_COLOR_INFO[PROJECT_COLORS[i]][tone], PROJECT_COLOR_INFO[PROJECT_COLORS[j]][tone]);
          expect(d, `${PROJECT_COLORS[i]}/${PROJECT_COLORS[j]} ${tone}`).toBeGreaterThanOrEqual(20);
          if (j === i + 1) expect(d, `Nachbarn ${PROJECT_COLORS[i]}/${PROJECT_COLORS[j]} ${tone}`).toBeGreaterThanOrEqual(45);
        }
      }
    }
  });

  it("Migration verteilt in derselben Reihenfolge wie die Palette", () => {
    const sql = readFileSync(path.join(process.cwd(), "prisma/migrations/20261216100000_oberflaeche/migration.sql"), "utf8");
    const arr = /ARRAY\[([^\]]+)\]/.exec(sql)![1].split(",").map((x) => x.trim().replace(/'/g, ""));
    expect(arr).toEqual([...PROJECT_COLORS]);
    expect(sql).toContain(`% ${PROJECT_COLORS.length}) + 1`);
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

  it("Editor: jede Textfarbe der Hervorhebung auf der Editorfläche", () => {
    const src = readFileSync(path.join(process.cwd(), "components/content/editor/codemirror.ts"), "utf8");
    const styles = src.slice(src.indexOf("HighlightStyle.define("), src.indexOf("function toTransaction"));
    const colors = [...styles.matchAll(/color: "rgb\(var\(--([a-z0-9-]+)\)\)"/g)].map((m) => m[1]);
    expect(colors).toContain("accent-700");
    for (const tone of ["light", "dark"] as const) {
      for (const c of colors) expect(contrastRatio(t[tone][c], t[tone].surface), `${c} (${tone})`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
