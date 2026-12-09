import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

/**
 * Flat-Config für ESLint 9. eslint-config-next liefert ab Version 16 selbst
 * Flat-Configs (vorher über FlatCompat aus @eslint/eslintrc).
 */
const config = [
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      ".next-*/**",
      "dist/**",
      "data/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "next-env.d.ts",
      // Prisma-Client (prisma generate)
      "lib/generated/**",
    ],
  },
  ...nextVitals,
  ...nextTypescript,
  {
    rules: {
      // Die Regeln für den React Compiler aus eslint-plugin-react-hooks 7
      // (set-state-in-effect, refs, immutability, rules-of-hooks) gelten
      // überall — Ausnahmen nur gezielt an der Zeile mit Begründung.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
];

export default config;
