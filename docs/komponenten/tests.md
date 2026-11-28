# Tests

- **Vitest** (`npm test`): `tests/**/*.test.ts`. Reine Logik immer;
  DB-Tests (`*.db.test.ts`) nur mit `TEST_DATABASE_URL` (Name `*_test`).
  `tests/setup/db-global.ts` legt die Datenbank bei Bedarf an und wendet
  fehlende Migrationen an (setzt sie nie zurück — Tests legen eindeutige
  Datensätze an). Ohne Variable (CI) überspringen sich DB-Tests.
- **Playwright** (`npm run test:e2e`, nur Chromium): `scripts/e2e.mjs` legt
  die E2E-Datenbank (`E2E_DATABASE_NAME`, Standard `digitalbrain_e2e`, muss
  auf `_e2e`/`_test` enden) frisch an, migriert, legt den Admin
  (`E2E_ADMIN_EMAIL`) an, baut bei Bedarf nach `.next-e2e`, startet einen
  Produktionsserver auf `E2E_PORT` (Standard 3200) mit Dev-Login, führt die
  Specs aus und beendet den Server. Optionen `--rebuild`, `--no-build`,
  sonst Playwright-Argumente (z. B. eine Datei).
- Specs je Bereich in `e2e/<bereich>.spec.ts`; Hilfen in
  `e2e/support/helpers.ts` (`devLogin`, `loginAsAdmin`, `inviteUser`,
  `createProject`, `createTopic`, `formAlert`, `uid`). Jede Spec legt ihre
  Daten mit eindeutigen Namen selbst an.
- Tests mit instanzweiten Schaltern (z. B. MFA-Pflicht) tragen `@pflicht` im
  Titel und laufen im Playwright-Projekt `instanzweit` erst nach allen
  anderen Specs (`playwright.config.ts`).
