# Anmeldung

**Zweck:** Nur eingeladene Nutzer melden sich mit GitHub oder Google an.

**Verhalten**
- Auth.js v5 (`lib/auth/auth.ts`) mit Prisma-Adapter und
  **Datenbank-Sitzungen** (Tabelle `Session`, 30 Tage). Abmelden und Sperren
  wirken sofort.
- Einladung = Admin legt unter „Verwaltung → Benutzerverwaltung“ einen `User` mit E-Mail an
  (Status `INVITED`). Beim ersten Login verknüpft Auth.js das OAuth-Konto über
  die E-Mail mit diesem Nutzer, Status wird `ACTIVE`.
- `signIn`-Callback lehnt ab, wenn keine E-Mail, Adresse nicht bestätigt
  (Google `email_verified`; GitHub liefert nur bestätigte), kein Nutzer
  oder gesperrt (`decideSignIn` in `lib/auth/invite.ts`). Dadurch legt
  Auth.js nie selbst Nutzer an.
- Erster Admin aus `INITIAL_ADMIN_EMAIL`: `npm run db:seed` lokal,
  `docker/seed-admin.ts` (gebündelt nach `dist/seed-admin.js`) beim
  Containerstart (idempotent).
- **Dev-Login** (`app/api/dev-login/route.ts`): nur E-Mail, legt eine echte
  DB-Sitzung an, gleiche Einladungsregeln. Nur mit `ENABLE_DEV_LOGIN=true`
  und außerhalb von Produktion; Ausnahme E2E (`E2E_PRODUCTION_DEV_LOGIN=e2e-only`
  und Datenbank `*_e2e`/`*_test`, `lib/auth/dev-login.ts`).
- Schutz: `proxy.ts` schickt Seiten ohne Sitzungs-Cookie zur
  Anmeldung (grob). Verbindlich prüfen `requirePageActor()` (Layout, Seiten)
  und `requireActor()`/`requireAdmin()` (Actions, Route-Handler) in
  `lib/auth/session.ts`. Sie lesen das Sitzungs-Cookie selbst und werten es
  über `sessionStateFromToken` (`lib/auth/session-token.ts`) gegen die DB aus
  — inklusive **MFA**: eine Sitzung ohne bestätigten zweiten Faktor bekommt
  keinen Akteur (siehe [mfa.md](mfa.md)). `auth()` von Auth.js nicht für
  Rechteentscheidungen verwenden.
- **Rücksprung zur ursprünglichen Seite:** `proxy.ts` hängt die
  aufgerufene Adresse als `callbackUrl` an `/login`. Nach der Anmeldung
  (OAuth: `redirectTo`, Dev-Login: Weiterleitung) geht es über die Weiche
  `/login/weiter?ziel=…` (`app/login/weiter/route.ts`): erst dort steht
  fest, ob die Sitzung noch MFA braucht — dann `/mfa?ziel=…` bzw.
  `/mfa/einrichten?ziel=…`, sonst direkt zum Ziel. Standardziel ist die
  Übersicht `/`. Ziele prüft `safeInternalPath` (`lib/auth/redirect.ts`):
  nur Pfade mit genau einem führenden `/`, kein `//`, kein Backslash, kein
  Schema, keine Steuerzeichen/Leerraum, gleiche Herkunft nach dem Auflösen —
  alles andere fällt auf `/` zurück (kein Open Redirect).
- **Auch mit ungültigem Cookie oder halber Sitzung:** Der Proxy (`proxy.ts`) gibt
  jeder Seitenanfrage die aufgerufene Adresse (Pfad + Query, ohne `_rsc`) als
  interne Anfrage-Kopfzeile `x-digitalbrain-path` mit (`REQUEST_PATH_HEADER`,
  `requestTarget` in `lib/auth/redirect.ts`); eine vom Client mitgeschickte
  wird immer entfernt. `requirePageActor` leitet damit bei ungültigem
  Cookie (abgemeldet, gesperrt, abgelaufen) zu `/login?callbackUrl=…`
  (`loginHref`) und bei halber Sitzung zu `/mfa?ziel=…` bzw.
  `/mfa/einrichten?ziel=…` um — gelesen wird die Kopfzeile nur über
  `isSafeInternalPath`. Vorab-Ladeanfragen (`next-router-prefetch`) laufen
  nicht durch den Proxy; dort fehlt die Kopfzeile bzw. ist nur ein
  geprüftes internes Ziel möglich.
- Außerhalb von Next (WebSocket): `sessionTokenFromCookieHeader` +
  `actorFromSessionToken` (`lib/auth/session-token.ts`, gleiche Prüfung).
- Der `session`-Callback gibt nur `id`, `email`, `name`, `image`, `role`,
  `status` heraus (Auth.js reicht sonst die ganze DB-Zeile samt
  Sitzungs-Token bis `/api/auth/session` durch), halben Sitzungen gar
  keinen Nutzer.
- Ablauf: die Sitzung gilt 30 Tage ab Anmeldung (Cookie und DB). Da die
  Seiten `auth()` nicht mehr aufrufen, verlängert nur noch
  `/api/auth/session` die DB-Sitzung.

**Tests:** `tests/auth/redirect.test.ts` (Open-Redirect-Prüfung, Ziel aus
der Anfrage, Proxy setzt/ersetzt die Kopfzeile),
`e2e/rueckkehr.spec.ts` (Rücksprung nach Anmeldung, mit ungültigem Cookie
und durch MFA auch bei direktem Aufruf in halber Sitzung, fremde Ziele und
mitgeschickte Kopfzeile ignoriert), `tests/auth/auth-pure.test.ts`, `tests/db/session-gate.db.test.ts`,
`e2e/auth.spec.ts`, `e2e/mfa.spec.ts`.
