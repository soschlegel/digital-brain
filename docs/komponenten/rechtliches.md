# Datenschutz und Nutzungsbedingungen

## Zweck

Zwei öffentliche Textseiten, die ohne Anmeldung erreichbar sind:
`/datenschutz` und `/nutzungsbedingungen`. Google verlangt solche Adressen
für das Branding des OAuth-Zustimmungsbildschirms
([docs/betrieb/zugangsdaten.md](../betrieb/zugangsdaten.md), Abschnitt 9);
eingeladene Nutzer finden sie über die Anmeldeseite.

## Verhalten

- Die Texte entstehen in `lib/legal/text.ts` aus reinen Funktionen
  (`privacySections`, `termsSections`) und beschreiben, was die App
  tatsächlich tut. Sie hängen ab von: den Betreiberangaben, den
  eingerichteten Anmeldewegen und davon, ob das direkte Eintragen in Google
  Kalender verfügbar ist (`lib/legal/context.ts`).
- Der Abschnitt „Google Kalender“ erscheint nur, wenn das direkte Eintragen
  eingeschaltet ist. Er enthält die Zusage zur eingeschränkten Nutzung der
  über Google-Schnittstellen erhaltenen Daten (Limited Use), die Google für
  Kalender-Berechtigungen erwartet.
- Betreiberangaben (Name, Kontakt-E-Mail, optional Anschrift) pflegt ein
  Admin in der Verwaltung (`lib/settings/operator.ts`, InstanceSetting
  `legal.operator`). Ohne Angaben steht eine neutrale Formulierung da.
- `LEGAL_VERSION` nennt den Stand der Texte und steht auf beiden Seiten.

## Regeln

- **Texte und Verhalten gehören zusammen:** Verarbeitet die App neue Daten,
  kommt ein neuer Empfänger dazu oder ändern sich die Google-Bereiche,
  werden die Texte im selben Commit angepasst und `LEGAL_VERSION` erhöht.
- Die Betreiberangaben stehen bewusst nicht im Repository und nicht in
  Umgebungsvariablen (öffentliches Repo, persönliche Daten). Im AuditLog
  steht nur, welche Felder gesetzt sind, nicht ihr Inhalt.
- Die Seiten sind keine Rechtsberatung; darauf weisen Verwaltung und
  Betriebsdoku hin.

## Rechte

- Lesen: jeder, ohne Anmeldung (`PUBLIC_PATHS` in `proxy.ts`).
- Betreiberangaben ändern: nur Admins über die Web-Sitzung
  (`canAdministrate` aus `lib/access`).

## Abhängigkeiten

`lib/settings/operator.ts`, `lib/auth/auth.ts` (`configuredProviders`),
`lib/calendar/google/config.ts` (`googleCalendarAvailability`),
`components/legal/legal-page.tsx`.

## Tests

- `tests/misc/legal.test.ts`: Betreiberangaben und neutrale Formulierung,
  Google-Abschnitt nur bei eingeschaltetem Eintragen, Anmeldewege.
- `e2e/rechtliches.spec.ts`: ohne Anmeldung erreichbar und von der
  Anmeldeseite verlinkt, kein Überlauf am Handy; Angaben aus der Verwaltung
  erscheinen ohne Sitzung.
