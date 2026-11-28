import type { Config } from "tailwindcss";

/**
 * Schlichte Farbwelt: neutrale Grautöne plus ein Akzent. Die Werte stehen als
 * CSS-Variablen in app/globals.css (hell und dunkel); hier werden sie nur
 * benannt, damit `bg-accent-600` & Co. in beiden Farbschemata stimmen.
 */
const scale = (name: string, steps: number[]) =>
  Object.fromEntries(steps.map((s) => [s, `rgb(var(--${name}-${s}) / <alpha-value>)`]));

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  darkMode: "media",
  theme: {
    extend: {
      colors: {
        bg: "rgb(var(--bg) / <alpha-value>)",
        surface: "rgb(var(--surface) / <alpha-value>)",
        line: "rgb(var(--line) / <alpha-value>)",
        ink: "rgb(var(--ink) / <alpha-value>)",
        muted: "rgb(var(--muted) / <alpha-value>)",
        accent: scale("accent", [50, 100, 500, 600, 700]),
        danger: "rgb(var(--danger) / <alpha-value>)",
      },
    },
  },
  plugins: [],
} satisfies Config;
