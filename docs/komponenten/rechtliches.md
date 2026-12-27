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
  eingerichteten Anmeldewegen, davon, ob das direkte Eintragen in Google
  Kalender verfügbar ist, und davon, ob der Server die Zielseiten
  gespeicherter Links abruft (`linkFetch`, `lib/legal/context.ts`).
- Abschnitt „Empfänger“: Ist der Abruf **aus**, steht dort „Die App selbst
  lädt nichts aus dem Internet nach und ruft keine gespeicherten Links ab“.
  Ist er **an**, nennt ein eigener Punkt die Betreiber der Zielseiten als
  Empfänger: Sie sehen IP-Adresse des Servers, Zeitpunkt und abgerufene
  Adresse; von der Person wird nichts mitgeschickt (kein Cookie, keine
  Anmeldung, kein Name), Folgeseiten und eingebettete Inhalte werden nicht
  geladen ([links.md](links.md#zielseiten-abrufen)). Derselbe Punkt nennt,
  dass der Server auf Bitte eines KI-Assistenten mit eigens freigeschaltetem
  Key eine einzelne Datei von einer Adresse lädt ([mcp.md](mcp.md#binärdateien)).
- Push-Erinnerungen: Ein Punkt unter „Empfänger“ nennt den **Push-Dienst
  des Browsers** (zum Beispiel Google, Mozilla, Apple, Microsoft) — er erhält
  Geräteadresse und verschlüsselte Mitteilung, nicht den lesbaren Inhalt,
  und nur, wenn die Person Push eingeschaltet hat; dazu, was die App
  speichert. **Fester Bestandteil** des Textes (nicht abhängig davon, ob es
  Abos gibt): Jede eingeladene Person kann Push jederzeit selbst
  einschalten, es gibt keinen Schalter des Betreibers — der Text muss also
  vorher stimmen. Seit Fassung 3 vom 29.11.2026
  ([erinnerungen.md](erinnerungen.md)).
- **KI-Auswertung** (`llm`, aus `llmLegalState` in `lib/llm/endpoints.ts`:
  gibt es eingeschaltete Endpunkte „im eigenen Netz“ bzw. „fremder
  Dienst“?): Je Art ein Punkt unter „Empfänger“. Fremder Dienst: Inhalte der
  Orte, denen er ausdrücklich zugewiesen ist, werden übertragen (Frage und
  Ausschnitte für Antworten, Text für Kurzfassungen), es gelten die
  Bedingungen des Anbieters. Lokal: Verarbeitung im Netz des Betreibers.
  **Namen der Endpunkte werden nicht veröffentlicht**, nur die Art. Ohne
  Endpunkte fehlt der Punkt ganz ([llm.md](llm.md)). Seit Fassung 4.
- **Posteingang** (`mailInbox`, aus `isMailInboxEnabled`): Nur eingeschaltet ein
  Punkt unter „Empfänger“ (der E-Mail-Anbieter der Person: IP-Adresse des
  Servers und Zeitpunkt, die App ändert dort nichts) und ein eigener Abschnitt
  „Posteingang (E-Mail)“ (was gespeichert wird — Zugangsdaten verschlüsselt,
  Liste nur Minuten im Arbeitsspeicher, Übernommenes als Notiz, Prüfwert der
  Message-ID —, wer es sieht, Löschen;
  [posteingang.md](posteingang.md)). Seit Fassung 5 vom 07.12.2026.
- **Öffentliche Teilen-Links** (`publicShares`, aus `isPublicSharingEnabled`):
  Nur eingeschaltet ein eigener Abschnitt — was je Link gespeichert wird
  (Inhalt, Ersteller, Zeiten, Passwort nur als Prüfwert; die Adresse seit
  Fassung 11 vom 15.12.2026 verschlüsselt, nur für den Ersteller sichtbar
  und mit dem Ende des Links gelöscht),
  was Abrufende hinterlassen (Zeitpunkt und Zähler, keine IP beim Link; IP nur
  kurz für Begrenzungen und in technischen Protokollen von Server bzw.
  Reverse-Proxy; Zugangs-Cookie höchstens zwei Stunden), keine Inhalte
  Dritter, wann ein Link endet, Löschen 30 Tage nach Ende. Dazu ein Punkt in
  den Nutzungsbedingungen („Deine Inhalte“). Die Seite `/s/…` verlinkt die
  Datenschutzerklärung ([teilen-links.md](teilen-links.md)). Seit Fassung 7
  vom 08.12.2026; seit Fassung 12 vom 27.12.2026 auch Dateien, Grafiken und
  ganze Topics.
- **Transkription** (`transcription`, aus `transcriptionLegalState` in
  `lib/transcription/settings.ts`: eingeschaltete OpenAI-kompatible
  Endpunkte mit Fähigkeit nach Art, ohne Namen, und ob der Server selbst
  transkribiert): je ein Punkt unter „Empfänger“ für fremden Dienst bzw.
  eigenes Netz (die Tonspur geht dorthin) und für „auf diesem Server“
  (nichts verlässt den Server; das Modell wurde einmalig von Hugging Face
  geladen, ohne Inhalte). Ohne Einrichtung fehlt alles
  ([transkription.md](transkription.md)). Seit Fassung 8 vom 08.12.2026.
- **YouTube-Untertitel** (mit dem Schalter „Links abrufen“): ein Punkt unter
  „Empfänger“ — auf Knopfdruck fragt der Server mit der Video-Adresse bei
  YouTube (Google) die vorhandenen Untertitel ab, von der Server-Adresse aus,
  ohne Cookie/Anmeldung, ohne das Video zu laden
  ([links.md](links.md#youtube-untertitel)). Seit Fassung 9 vom 10.12.2026.
- **KI-Auswertung Stufe 2** (im Punkt „KI-Auswertung“ unter „Empfänger“):
  Termin- und Aufgabenvorschläge (Text der Quellen) und, nur wo
  eingeschaltet, die Seitenbilder gescannter Dokumente und Fotos; gespeichert
  wird gekennzeichnet, übernommen nur nach Bestätigung
  ([llm.md](llm.md#funktion-d-termine-und-aufgaben-vorschlagen)). Seit
  Fassung 10 vom 11.12.2026.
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
`lib/bookmarks/fetch-settings.ts` (`isBookmarkFetchEnabled`),
`lib/mail/settings.ts` (`isMailInboxEnabled`), `lib/shares/settings.ts` (`isPublicSharingEnabled`),
`components/legal/legal-page.tsx`. Der Schalter für den Link-Abruf
revalidiert das ganze Layout, die Seiten zeigen den neuen Stand sofort.

## Tests

- `tests/misc/legal.test.ts`: Betreiberangaben und neutrale Formulierung,
  Google-Abschnitt nur bei eingeschaltetem Eintragen, Anmeldewege,
  Empfänger „Zielseiten gespeicherter Links“ nur bei eingeschaltetem Abruf,
  Push-Dienst des Browsers immer genannt.
  Empfänger „KI-Auswertung“ nur mit Endpunkten, lokal und fremd getrennt.
  Posteingang (Empfänger und Abschnitt) nur bei eingeschaltetem Schalter.
  Öffentliche Teilen-Links (Abschnitt, Nutzungsbedingungen) nur eingeschaltet.
- `e2e/teilen-link.spec.ts`: Datenschutzerklärung nennt die Teilen-Links, wenn eingeschaltet.
- `e2e/posteingang.spec.ts`: Datenschutzerklärung nennt den Posteingang nur eingeschaltet.
- `e2e/llm.spec.ts`: Datenschutzerklärung nennt die KI-Auswertung, solange
  Endpunkte eingerichtet sind, ohne ihre Namen.
- `e2e/links-abruf.spec.ts`: Datenschutzerklärung folgt dem Schalter (an/aus).
- `e2e/rechtliches.spec.ts`: ohne Anmeldung erreichbar und von der
  Anmeldeseite verlinkt, kein Überlauf am Handy; Angaben aus der Verwaltung
  erscheinen ohne Sitzung.
