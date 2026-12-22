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
- `tests/support/abap.ts`: erfundene abapGit-Projekte (`demoAbapProject`,
  optional zweite Fassung; `deepAbapProject("PREFIX" | "FULL")` mit fünf
  Ebenen unter dem Startordner, Namensraum, Übersetzung und CDS-Basisinfo)
  und `zipFiles` (ZIP mit yazl, optional mit Wurzelordner) — für
  `tests/db/git-import.db.test.ts`, `tests/db/mcp-abap.db.test.ts`,
  `tests/git/abap-packages.test.ts` und `e2e/abap.spec.ts`.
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
- Rückfragen per `window.confirm` (z. B. Verschieben in ein anderes
  Projekt, `e2e/verschieben.spec.ts`) fängt eine Spec mit
  `page.once("dialog", …)` ab, prüft den Text und nimmt an.
- Specs je Bereich in `e2e/<bereich>.spec.ts`; Hilfen in
  `e2e/support/helpers.ts` (`devLogin`, `loginAsAdmin`, `inviteUser`,
  `createProject`, `createTopic`, `formAlert`, `uid`, `HOME_URL` = Übersicht,
  das Ziel nach der Anmeldung; `expand(page, testId)` klappt ein
  `<details>` auf, falls es zu ist — eingeklappte Anlege-Formulare
  `new-project`/`new-topic`/`new-task`/`new-bookmark`/`new-diagram`,
  `date-suggestions`; `openMoreMenu` für „Mehr“ auf Notiz/Link,
  `settingsNav` für die Leiste der Einstellungen und Verwaltung (`nav`
  „Einstellungen“), `freshUser` (neue Person einladen und in eigenem
  Kontext anmelden — für Specs, die persönliche Einstellungen ändern; der
  geteilte Admin bleibt beim Standard),
  `openAccountMenu` und `signOut` für das Konto-Menü unten in der
  Seitenleiste — die Test-IDs `account-menu`, `current-user`, `nav-badge`
  und das Navigations-Label „Hauptnavigation“ blieben beim Umbau auf die
  Seitenleiste gleich, [oberflaeche.md](oberflaeche.md)), `e2e/support/editor.ts` (Eingaben in den
  Notiz-Editor: `fillNote`, `typeInNote`, `expectNoteText`), `e2e/support/git.ts` (git-Client mit leerer
  Konfiguration in einem Temp-Ordner). Jede Spec legt ihre Daten mit
  eindeutigen Namen selbst an.
- Tests mit instanzweiten Schaltern (z. B. MFA-Pflicht) tragen `@pflicht` im
  Titel und laufen im Playwright-Projekt `instanzweit` erst nach allen
  anderen Specs (`playwright.config.ts`) und untereinander nacheinander
  (`workers: 1`) — parallel schaltete die MFA-Spec die Pflicht ein, während
  die Connector-Spec als Admin ohne MFA speicherte.
- **Keine festen Wartezeiten** auf Nebenläufiges: auf einen Zustand warten
  statt eine Pause zu raten — `expect.poll(…)` bzw. eine Schleife mit
  Abbruchgrenze, beim Ereignisbus `await sub.ready` (LISTEN steht,
  [server-worker-ereignisse.md](server-worker-ereignisse.md#ereignisse-librealtimeeventsts)),
  bei Sperren-Wettläufen die wartende Sitzung in `pg_locks` abfragen
  (`tests/db/maintenance.db.test.ts`). Feste Pausen nur, wo sie selbst
  Gegenstand sind (simulierte Arbeit, Taktung von Proben, unterschiedliche
  Zeitstempel).
- `tests/misc/request-guards.test.ts`: Schutzhelfer der Route-Handler —
  `checkWriteRequest`/`readJsonLimited` (Grafiken), `assertSameOrigin`
  (Inhalte), `rejectCrossSite` (Export), `relativeRedirect` und
  `publicOrigin`: fremdes, fehlendes, kaputtes Origin, `x-forwarded-host`,
  falscher Inhaltstyp, Rumpf ohne Content-Length über der Grenze,
  `Sec-Fetch-Site`, absolute und protokoll-relative Weiterleitungsziele,
  Steuerzeichen und Leerraum im Ziel (`relativeRedirect` nutzt dieselbe
  Prüfung `isSafeInternalPath` wie die Rücksprungziele der Anmeldung).
- Unit-Tests, die von Umgebungsvariablen abhängen (z. B. `AUTH_URL` für
  die Weiterleitung der Middleware), setzen sie selbst (`vi.stubEnv`) und
  hängen nicht an der `.env` des Rechners.
- Mobil: `e2e/mobil.spec.ts` setzt per `test.use` ein Handy-Profil
  (360 × 740, Touch, Pixel-User-Agent). Der Service Worker ist in allen
  Specs aktiv wie in Produktion; jeder Test hat einen eigenen
  Browser-Kontext, der Worker startet also frisch und cacht keine Seiten
  ([mobil-pwa.md](mobil-pwa.md)).

**Schein-Programme der Transkription** (`scripts/media-fake/`: `ffprobe.mjs`,
`ffmpeg.mjs`, `whisper.mjs`): stehen für ffmpeg und whisper.cpp, prüfen
die Pflicht-Argumente der App, schreiben stille WAV-Dateien bzw. ein festes
Transkript im Format von `whisper-cli -oj`. `scripts/e2e.mjs` setzt
`FFMPEG_BIN`/`FFPROBE_BIN`/`WHISPER_CPP_BIN` darauf, dazu
`TRANSCRIBE_TEST_WHISPER_DELAY_MS` (8 s, damit die Spec einen anderen Job
während der Transkription beobachten kann) und den Schein-Modellspeicher
(`TRANSCRIPTION_MODEL_TEST_*` auf `scripts/llm-fake.mjs`). `.mjs`-Pfade
startet die App über Node; `TRANSCRIBE_TEST_*` erreichen die Kindprozesse
nur mit Test-Datenbank ([transkription.md](transkription.md)).

**Google-Schein-Server** (`scripts/google-calendar-fake.mjs`): bildet
OAuth (Zustimmung, Token mit PKCE-Prüfung, Erneuern, Widerruf), die
Kalenderliste und das Anlegen von Terminen nach. Vitest startet ihn im Test
(`tests/db/google-calendar.db.test.ts`), `scripts/e2e.mjs` auf einem freien
Port und gibt die Adresse als `GOOGLE_CALENDAR_TEST_BASE_URL` an Server und
Worker, als `GOOGLE_FAKE_URL` an Playwright. Zeitabhängiges in E2E-Specs
(„vor einem Tag geschrieben“, überfällig) stellt `e2e/support/db.ts` direkt
in der E2E-Datenbank her.

**GitHub-Schein-API** (`scripts/github-fake.mjs`): beantwortet nur
`GET /repos/<besitzer>/<name>` (Besitzer `oeffentlich…` → öffentlich,
`lesend…` → ohne Schreibrecht, `fehlt…` → 404, sonst privat mit
Schreibrecht). `scripts/e2e.mjs` startet sie, legt einen leeren Ordner
`data/<e2e-datenbank>-github-remotes` an und gibt beides als
`GITHUB_BACKUP_TEST_API_URL`/`GITHUB_BACKUP_TEST_GIT_ROOT` an Server und
Worker, den Ordner als `GITHUB_FAKE_GIT_ROOT` an Playwright (dort legt die
Spec Bare-Repos an). Kein Test spricht github.com an
([github-sicherung.md](github-sicherung.md#tests-ohne-github)).

**IMAP-Schein-Server** (`scripts/imap-fake.mjs`): TLS mit einem beim Start
erzeugten, selbst ausgestellten Zertifikat (eigene kleine DER-Kodierung, kein
Zusatzpaket), versteht die Befehle, die imapflow für den Posteingang schickt
(LOGIN, LIST/LSUB mit `\Noselect` und verschachtelten Ordnern, EXAMINE, FETCH
mit PEEK), lehnt alles Ändernde ab und vermerkt es (`writes`, `seenCount`).
Vitest startet ihn im Test (`tests/mail/imap.test.ts`, `tests/db/mail.db.test.ts`)
und gibt die Test-Ausnahme direkt mit; `scripts/e2e.mjs` startet ihn mit festen
Testdaten (`e2eMailboxes`: „Brain“, „Brain/Rechnungen“ mit derselben Mail,
`[Gmail]`; dazu ein zweites Konto `e2eMailboxes2` für mehrere Postfächer, darin
ein Verlauf aus drei Mails mit wiederholter PDF aus `buildThreadMails`) und gibt `MAIL_IMAP_TEST_ORIGIN`/`MAIL_IMAP_TEST_CA` an Server und
Worker, `IMAP_FAKE_ORIGIN` an Playwright. Wirksam nur mit `_e2e`/`_test`-Datenbank.

## Befehle auf einen Blick

| Befehl | Was läuft | Braucht |
|---|---|---|
| `npm run typecheck` | TypeScript (`tsc --noEmit`) | — |
| `npm run lint` | ESLint | — |
| `npm test` | Vitest: reine Logik immer, `*.db.test.ts` nur mit `TEST_DATABASE_URL` | Dev-Datenbank (Port 5433) für DB-Tests |
| `npm run test:e2e` | alle Playwright-Specs in `e2e/` mit eigenem Server und Worker | Dev-Datenbank, Build (macht das Skript) |
| `npm run test:e2e -- e2e/links.spec.ts` | nur eine Spec | wie oben |
| `npm run test:e2e -- --rebuild e2e/hilfe.spec.ts` | neu bauen, dann eine Spec | wie oben |
| `npm run test:e2e -- --config=playwright.doku.config.ts` | Screenshots für Doku und Hilfe ([hilfe.md](hilfe.md#screenshots-neu-erzeugen)), kein Test im engeren Sinn | wie oben |

Parallele Worktrees setzen in ihrer `.env` eigene `E2E_DATABASE_NAME`
(endet auf `_e2e`) und `E2E_PORT`, für DB-Tests eine eigene
`TEST_DATABASE_URL` (endet auf `_test`).

## Doku-Tests

- `tests/help.test.ts`: Anwender-Hilfe (Themen, Anker, Kontextlinks,
  Bilder, keine echten Adressen) — [hilfe.md](hilfe.md).
- `tests/release-notes.test.ts`: Format von `CHANGELOG.md`.
- `tests/doc-links.test.ts`: Jeder relative Link in `README.md`,
  `AGENTS.md` und `docs/**` zeigt auf eine vorhandene Datei und einen
  vorhandenen Anker (in `docs/anwender/` nach der Ankerregel der App,
  sonst nach der von GitHub). Code und Codeblöcke zählen nicht.

Mermaid-Diagramme in der Doku prüft kein automatischer Test. Wer eines
ändert, sieht es sich in der Vorschau von GitHub oder VS Code an.

## Archiv, Ausblenden, Ortswahl

`tests/access/rules.test.ts` (Regel 7), `tests/db/archive.db.test.ts`
(jeder Schreibweg als Verwalter und per API-Key, MCP, Git-Push,
Hintergrundjobs, Ausblenden), `tests/misc/place-picker.test.ts`,
`e2e/archiv.spec.ts`, `e2e/ortswahl.spec.ts`. Ortswahl in E2E immer über
`pickPlace` aus `e2e/support/helpers.ts`.

## Öffentliche Teilen-Links

`tests/shares/shares.test.ts` (rein: Token, Passwort, Cookie, Gültigkeit,
Adressen, Regel 8), `tests/db/public-shares.db.test.ts` (schaltet den
Instanz-Schalter für die Datei ein und stellt ihn danach zurück; ruft die
Passwort-Route direkt auf und rendert die öffentliche Ansicht mit
`renderToStaticMarkup`), `e2e/teilen-link.spec.ts` (`@pflicht`: frischer
Browser-Kontext ohne Anmeldung, Kopfzeilen, Bild, Widerruf, Schalter).