# Tests

- **Vitest** (`npm test`): `tests/**/*.test.ts`. Reine Logik immer;
  DB-Tests (`*.db.test.ts`) nur mit `TEST_DATABASE_URL` (Name `*_test`).
  `tests/setup/db-global.ts` legt die Datenbank bei Bedarf an und wendet
  fehlende Migrationen an (setzt sie nie zurück — Tests legen eindeutige
  Datensätze an). Ohne Variable (CI) überspringen sich DB-Tests. Parallele
  Worktrees setzen in ihrer `.env` einen eigenen Namen (z. B.
  `digitalbrain_rag_test`).
- Testdateien ohne Zusatzpakete: `tests/support/fixtures.ts` (`makePdf`
  mit beliebig vielen Seiten, optional Link-Anmerkungen, gut sichtbarer
  Kopfzeile und JavaScript beim Öffnen; `makeDocx`, `makeZip`), auch von
  E2E-Specs genutzt.
- **Playwright** (`npm run test:e2e`, nur Chromium): `scripts/e2e.mjs` legt
  die E2E-Datenbank (`E2E_DATABASE_NAME`, Standard `digitalbrain_e2e`, muss
  auf `_e2e`/`_test` enden) frisch an, migriert, legt den Admin
  (`E2E_ADMIN_EMAIL`) an, baut bei Bedarf nach `.next-e2e`, startet einen
  Produktionsserver auf `E2E_PORT` (Standard 3200) mit Dev-Login und einen
  Worker (`dist/worker.js`, Indexierung für die Such-Specs; Modell aus
  `TRANSFORMERS_CACHE_DIR`), führt die Specs aus und beendet beide. Optionen `--rebuild`, `--no-build`,
  sonst Playwright-Argumente (z. B. eine Datei).
- `scripts/e2e.mjs` setzt `CSP_REPORT=log` und lässt den Lauf scheitern,
  wenn der Server unerwartete CSP-Verstöße meldet
  ([sicherheit.md](sicherheit.md)); er bricht ab, wenn `E2E_PORT` schon
  belegt ist, und startet Playwright asynchron (sonst blockiert unter
  Windows ein voller Ausgabepuffer den Server).
- `scripts/e2e.mjs` setzt für Server und Worker `GIT_MIRROR_ALLOW_LOCAL=e2e-only`
  (Git-Spiegel lokaler Test-Repos; wirkt nur mit `_e2e`/`_test`-Datenbank).
  `e2e/git.spec.ts` braucht `git` im PATH.
- Specs je Bereich in `e2e/<bereich>.spec.ts`; Hilfen in
  `e2e/support/helpers.ts` (`devLogin`, `loginAsAdmin`, `inviteUser`,
  `createProject`, `createTopic`, `formAlert`, `uid`, `HOME_URL` = Übersicht,
  das Ziel nach der Anmeldung), `e2e/support/editor.ts` (Eingaben in den
  Notiz-Editor: `fillNote`, `typeInNote`, `expectNoteText`), `e2e/support/git.ts` (git-Client mit leerer
  Konfiguration in einem Temp-Ordner). Jede Spec legt ihre Daten mit
  eindeutigen Namen selbst an.
- Tests mit instanzweiten Schaltern (z. B. MFA-Pflicht) tragen `@pflicht` im
  Titel und laufen im Playwright-Projekt `instanzweit` erst nach allen
  anderen Specs (`playwright.config.ts`) und untereinander nacheinander
  (`workers: 1`) — parallel schaltete die MFA-Spec die Pflicht ein, während
  die Connector-Spec als Admin ohne MFA speicherte.
- Unit-Tests, die von Umgebungsvariablen abhängen (z. B. `AUTH_URL` für
  die Weiterleitung der Middleware), setzen sie selbst (`vi.stubEnv`) und
  hängen nicht an der `.env` des Rechners.
- Mobil: `e2e/mobil.spec.ts` setzt per `test.use` ein Handy-Profil
  (360 × 740, Touch, Pixel-User-Agent). Der Service Worker ist in allen
  Specs aktiv wie in Produktion; jeder Test hat einen eigenen
  Browser-Kontext, der Worker startet also frisch und cacht keine Seiten
  ([mobil-pwa.md](mobil-pwa.md)).

**Google-Schein-Server** (`scripts/google-calendar-fake.mjs`): bildet
OAuth (Zustimmung, Token mit PKCE-Prüfung, Erneuern, Widerruf), die
Kalenderliste und das Anlegen von Terminen nach. Vitest startet ihn im Test
(`tests/db/google-calendar.db.test.ts`), `scripts/e2e.mjs` auf einem freien
Port und gibt die Adresse als `GOOGLE_CALENDAR_TEST_BASE_URL` an Server und
Worker, als `GOOGLE_FAKE_URL` an Playwright. Zeitabhängiges in E2E-Specs
(„vor einem Tag geschrieben“, überfällig) stellt `e2e/support/db.ts` direkt
in der E2E-Datenbank her.
