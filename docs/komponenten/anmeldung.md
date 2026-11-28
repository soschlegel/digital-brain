# Anmeldung

**Zweck:** Nur eingeladene Nutzer melden sich mit GitHub oder Google an.

**Verhalten**
- Auth.js v5 (`lib/auth/auth.ts`) mit Prisma-Adapter und
  **Datenbank-Sitzungen** (Tabelle `Session`, 30 Tage). Abmelden und Sperren
  wirken sofort.
- Einladung = Admin legt unter „Verwaltung“ einen `User` mit E-Mail an
  (Status `INVITED`). Beim ersten Login verknüpft Auth.js das OAuth-Konto über
  die E-Mail mit diesem Nutzer, Status wird `ACTIVE`.
- `signIn`-Callback lehnt ab, wenn keine E-Mail, Adresse nicht bestätigt
  (Google `email_verified`; GitHub liefert nur bestätigte), kein Nutzer
  oder gesperrt (`decideSignIn` in `lib/auth/invite.ts`). Dadurch legt
  Auth.js nie selbst Nutzer an.
- Erster Admin aus `INITIAL_ADMIN_EMAIL`: `npm run db:seed` lokal,
  `docker/seed-admin.mjs` beim Containerstart (idempotent).
- **Dev-Login** (`app/api/dev-login/route.ts`): nur E-Mail, legt eine echte
  DB-Sitzung an, gleiche Einladungsregeln. Nur mit `ENABLE_DEV_LOGIN=true`
  und außerhalb von Produktion; Ausnahme E2E (`E2E_PRODUCTION_DEV_LOGIN=e2e-only`
  und Datenbank `*_e2e`/`*_test`, `lib/auth/dev-login.ts`).
- Schutz: `middleware.ts` schickt Seiten ohne Sitzungs-Cookie zur
  Anmeldung (grob). Verbindlich prüfen `requirePageActor()` (Layout, Seiten)
  und `requireActor()` (Actions) in `lib/auth/session.ts` gegen die DB.
- Außerhalb von Next (WebSocket): `sessionTokenFromCookieHeader` +
  `actorFromSessionToken` (`lib/auth/session-token.ts`).

**Noch offen:** MFA (TOTP). Schema ist vorbereitet (`User.totpSecretEnc`,
`User.totpEnabledAt`, `Session.mfaVerifiedAt`, `RecoveryCode`,
`InstanceSetting`); die Prüfung gehört später in `lib/auth/session.ts`.

**Tests:** `tests/auth/auth-pure.test.ts`, `e2e/auth.spec.ts`.
