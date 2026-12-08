import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

import { PROJECT_COLOR_INFO, PROJECT_COLORS, rgbTriplet, textOn } from "./lib/projects/palette";

/**
 * Farbwelt (docs/komponenten/oberflaeche.md): neutrale Flächenstufen plus ein
 * Akzent. Die Werte stehen als CSS-Variablen in app/globals.css (hell und
 * dunkel); hier werden sie nur benannt, damit `bg-accent-600` & Co. in beiden
 * Farbschemata stimmen.
 *
 * Flächenstufen von hinten nach vorn: `bg` (Seite) → `sidebar` (Leiste) →
 * `surface` (Karten, Zeilenlisten) → `surface-2` (Kacheln, Hover, Auswahl).
 */
const scale = (name: string, steps: number[]) =>
  Object.fromEntries(steps.map((s) => [s, `rgb(var(--${name}-${s}) / <alpha-value>)`]));

/** Projektfarben: `bg-pc-gruen` (Kachel) und `text-pc-gruen-fg` (Buchstabe darauf). */
const projectColors = Object.fromEntries(
  PROJECT_COLORS.flatMap((c) => [
    [c, `rgb(var(--pc-${c}) / <alpha-value>)`],
    [`${c}-fg`, `rgb(var(--pc-${c}-fg) / <alpha-value>)`],
  ]),
);

/** Die CSS-Variablen der Projektfarben je Farbschema — eine Quelle (lib/projects/colors.ts). */
const projectColorVars = plugin(({ addBase }) => {
  const vars = (tone: "light" | "dark") =>
    Object.fromEntries(
      PROJECT_COLORS.flatMap((c) => {
        const hex = PROJECT_COLOR_INFO[c][tone];
        return [
          [`--pc-${c}`, rgbTriplet(hex)],
          [`--pc-${c}-fg`, rgbTriplet(textOn(hex))],
        ];
      }),
    );
  addBase({
    ":root": vars("light"),
    "@media (prefers-color-scheme: dark)": { ':root:not([data-theme="hell"])': vars("dark") },
    ':root[data-theme="dunkel"]': vars("dark"),
  });
});

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  /**
   * Dunkel nach dem System, außer die Person hat fest „Hell“ gewählt, oder
   * fest „Dunkel“ (Attribut data-theme an <html>, lib/preferences/theme.ts).
   */
  darkMode: [
    "variant",
    ['@media (prefers-color-scheme: dark) { &:not(:where([data-theme="hell"], [data-theme="hell"] *)) }', '&:where([data-theme="dunkel"], [data-theme="dunkel"] *)'],
  ],
  theme: {
    extend: {
      colors: {
        bg: "rgb(var(--bg) / <alpha-value>)",
        sidebar: "rgb(var(--sidebar) / <alpha-value>)",
        surface: "rgb(var(--surface) / <alpha-value>)",
        "surface-2": "rgb(var(--surface-2) / <alpha-value>)",
        line: "rgb(var(--line) / <alpha-value>)",
        ink: "rgb(var(--ink) / <alpha-value>)",
        muted: "rgb(var(--muted) / <alpha-value>)",
        accent: scale("accent", [50, 100, 500, 600, 700]),
        danger: "rgb(var(--danger) / <alpha-value>)",
        pc: projectColors,
      },
    },
  },
  plugins: [projectColorVars],
} satisfies Config;
