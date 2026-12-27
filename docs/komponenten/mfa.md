# MFA (TOTP)

**Zweck:** Zweiter Faktor nach der Anmeldung über GitHub/Google (und
Dev-Login): Authenticator-App mit 6-stelligem Code, Wiederherstellungscodes.
Freiwillig pro Nutzer; ein Admin kann ihn für alle zur Pflicht machen.
Gilt **nicht** für API-Keys (MCP, Git).

**Verhalten**
- **Halbe Sitzung:** Nach der Anmeldung ist eine Sitzung erst vollwertig,
  wenn `Session.mfaVerifiedAt` gesetzt ist und nach `User.totpEnabledAt`
  liegt (`sessionGate` in `lib/auth/mfa-policy.ts`). Zustände: `ok`,
  `verify` (MFA eingerichtet, Code fehlt → nur `/mfa` und Abmelden),
  `setup` (Pflicht, noch keine MFA → nur `/mfa/einrichten` und Abmelden).
  Wer MFA (neu) einrichtet, bestätigt damit die aktuelle Sitzung; alle
  anderen Sitzungen fragen beim nächsten Aufruf nach dem Code.
- **Durchsetzung an einer Stelle:** `sessionStateFromToken`
  (`lib/auth/session-token.ts`) wertet jede Web-Sitzung aus. Darauf bauen
  `requirePageActor`/`requireAdminPage` (leiten um), `requireActor`/
  `requireAdmin` (werfen 401 „Zweiter Faktor erforderlich.“) und
  `actorFromSessionToken` (WebSocket, liefert null). Nur die MFA-Seiten
  nutzen `requirePendingSession`. Der Auth.js-`session`-Callback gibt halben
  Sitzungen keinen Nutzer heraus (`/api/auth/session`).
- **Einrichten** (Einstellungen → Sicherheit oder Pflicht-Seite): Secret
  erzeugen (20 Byte, Base32), QR-Code (otpauth-URI, serverseitig als
  SVG-Data-URL, Paket `qrcode`) plus Secret zum Abtippen; mit gültigem Code
  bestätigen; danach 10 Wiederherstellungscodes einmalig anzeigen.
- **Abfrage:** `/mfa` mit TOTP-Code oder Wiederherstellungscode (je Code
  einmal, gehasht gespeichert). `?ziel=` (geprüft mit `safeInternalPath`)
  ist die ursprünglich aufgerufene Seite; nach dem Code geht es dorthin, sonst
  zur Übersicht. Ebenso `/mfa/einrichten?ziel=` (Pflicht-Einrichtung).
- **Verwalten:** neue Wiederherstellungscodes (alte ungültig) und Abschalten
  jeweils nur mit gültigem Code; Abschalten nicht, solange Pflicht gilt.
- **Verwaltung (Admin):** Schalter „Zwei-Faktor-Anmeldung (MFA) für alle Pflicht“ im Reiter
  Administration (`InstanceSetting` `mfa.required`), nur einschaltbar, wenn
  der Admin selbst MFA hat; MFA-Status in der Benutzerverwaltung (Liste und
  Detailseite); „MFA zurücksetzen“ löscht Secret und
  Codes und beendet alle Sitzungen des Nutzers (nicht für sich selbst).

**Regeln**
- TOTP nach RFC 6238 mit `node:crypto` (`lib/auth/totp.ts`): SHA-1,
  6 Stellen, 30 s, Fenster ±1, Vergleich in konstanter Zeit.
- **Wiederverwendung:** `User.totpLastStep` — nur jüngere Zeitschritte
  gelten, gesetzt per bedingtem Update (gleichzeitige Anfragen: eine gewinnt).
- **Fehlversuche** (TOTP und Wiederherstellungscodes gemeinsam) zählen in
  `User.mfaFailedAttempts`; ab dem 5. Sperre (`mfaLockedUntil`) 30 s, je
  weiterem Fehlversuch doppelt so lang, höchstens 1 h. Erfolg setzt zurück.
  Während der Sperre wird kein Code geprüft.
- **Gezählt wird vor der Prüfung** (`reserveAttempt` in `lib/auth/mfa.ts`),
  damit gleichzeitige Anfragen nicht mehr Codes ausprobieren als erlaubt:
  erst im Speicher (Topf `mfa` in `lib/rate-limit.ts`, 10 in 15 min je
  Nutzer, synchron gezählt), dann in der Datenbank per
  Vergleichen-und-Setzen — der Zähler steigt nur vom gelesenen Stand aus und
  nur ohne laufende Sperre; erreicht er die Grenze, setzt derselbe
  Schreibvorgang die Sperre. Ein Erfolg setzt Zähler und Sperre zurück und
  gibt die Zählung im Speicher zurück. Gilt für alle Stellen mit Code:
  Abfrage nach der Anmeldung (TOTP und Wiederherstellungscode), Bestätigen
  der Einrichtung, neue Wiederherstellungscodes, Abschalten. Die Grenze im
  Speicher gilt nur für den einen Server-Prozess; die Sperre in der
  Datenbank bleibt auch nach einem Neustart.
- Secret nur verschlüsselt (`lib/crypto/secret-box.ts`, Zweck `mfa.totp`).
  Wer `AUTH_SECRET` ändert, macht alle Secrets unlesbar → MFA zurücksetzen.
- Wiederherstellungscodes: `xxxxx-xxxxx` (31 Zeichen ohne Verwechsler,
  ~49 Bit), gespeichert als SHA-256.
- AuditLog: `mfa.enable`, `mfa.disable`, `mfa.reset`, `mfa.required`,
  `mfa.lockout`, `mfa.recovery_used`, `mfa.recovery_regenerate` — nie
  Secrets oder Codes.

**Secret-Box** (`lib/crypto/secret-box.ts`, auch für Git-Token gedacht):
`sealSecret(plaintext, purpose)` → `"v1.<base64url(IV‖Tag‖Chiffrat)>"`,
`openSecret(sealed, purpose)` → Klartext, sonst `SecretBoxError`.
AES-256-GCM, Schlüssel per HKDF-SHA256 aus `AUTH_SECRET` mit Zweck-Label
(z. B. `"git.token"`), Zweck zusätzlich als AAD; Versionspräfix für spätere
Wechsel.

**Dateien:** `lib/auth/{totp,mfa-policy,mfa-settings,mfa}.ts`,
`lib/auth/session.ts`, `lib/auth/session-token.ts`, `app/mfa/`,
`app/(app)/einstellungen/sicherheit/`, `app/(app)/verwaltung/`,
`components/mfa-setup.tsx`.

**Tests:** `tests/auth/totp.test.ts` (RFC-4226/6238-Vektoren, Fenster,
Wiederverwendung, Sperrdauer, Codes, Sitzungszustand),
`tests/crypto/secret-box.test.ts`, `tests/db/mfa.db.test.ts` (auch viele
gleichzeitige Fehlversuche: höchstens 5 Prüfungen, dann gesperrt; Grenze im
Speicher),
`tests/db/session-gate.db.test.ts` (requireActor & Co. mit halber Sitzung),
`e2e/mfa.spec.ts` (der Pflicht-Test trägt `@pflicht` und läuft im
Playwright-Projekt `instanzweit` nach allen anderen Specs).
