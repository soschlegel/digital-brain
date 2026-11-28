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
    ],
  },
  ...nextVitals,
  ...nextTypescript,
  {
    rules: {
      // Neu mit eslint-plugin-react-hooks 7 (über eslint-config-next 16):
      // Regeln für den React Compiler, den die App nicht nutzt. Sie melden
      // bestehenden, geprüften Code (u. a. Git-„ref“-Parameter als React-Ref).
      // Bewusst aus, damit das Next-16-Update ohne Codeänderungen bleibt;
      // Umstellung wäre ein eigenes Paket.
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/refs": "off",
      "react-hooks/immutability": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
  {
    // Playwright-Fixtures heißen `use(...)` und träfen sonst die Hook-Regeln.
    files: ["e2e/**/*.ts", "playwright.config.ts"],
    rules: {
      "react-hooks/rules-of-hooks": "off",
    },
  },
];

export default config;
