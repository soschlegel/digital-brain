# Tests

- **Vitest** (`npm test`): `tests/**/*.test.ts`. Reine Logik immer;
  DB-Tests (`*.db.test.ts`) nur mit `TEST_DATABASE_URL` (Name `*_test`).
  `tests/setup/db-global.ts` legt die Datenbank bei Bedarf an und wendet
  fehlende Migrationen an (setzt sie nie zurück — Tests legen eindeutige
  Datensätze an). Ohne Variable überspringen sich DB-Tests. Parallele
  Worktrees setzen in ihrer `.env` einen eigenen Namen (z. B.
  `digitalbrain_rag_test`). Welche Dateien nebeneinander laufen:
  [Zwei Vitest-Projekte](#zwei-vitest-projekte).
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
- `tests/misc/route-guards.test.ts`: statische Prüfung, dass jeder ändernde
  Route-Handler zuerst die gemeinsame Herkunftsregel anwendet oder mit
  Grund ausgenommen ist ([http.md](http.md#grundregel)).
- `tests/misc/request-guards.test.ts`: Schutzhelfer der Route-Handler aus
  `lib/http` ([http.md](http.md)) — Herkunftsregeln als Tabelle,
  `readJsonLimited`, `apiError` (Fehlerklasse → Status), `rejectCrossSite`,
  `relativeRedirect` und `publicOrigin`: fremdes, fehlendes, kaputtes Origin,
  `x-forwarded-host`, falscher Inhaltstyp, Rumpf ohne Content-Length über der Grenze,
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

## Zwei Vitest-Projekte

`vitest.config.ts` teilt die Tests auf; `npx vitest run --maxWorkers=4` und
`npx vitest run <pfad>` funktionieren ohne weitere Angaben.

| Projekt | Dateien | Ablauf |
|---|---|---|
| `logik` | alles ohne Datenbank, dazu die Tests der Agenten-Skills | parallel, höchstens `--maxWorkers` Dateien zugleich |
| `nacheinander` | `tests/**/*.db.test.ts` und die Liste `EXKLUSIV` | nach `logik`, immer eine Datei nach der anderen |

- **Datenbanktests** teilen sich Testdatenbank, Job-Warteschlange,
  instanzweite Einstellungen und Datenordner (`data/test-app`), deshalb nie
  nebeneinander. `--maxWorkers` ändert daran nichts.
- Ein Test, der die Datenbank braucht, muss auf `.db.test.ts` enden. In
  `logik` zeigt `DATABASE_URL` ins Leere: Ein falsch benannter Test scheitert
  dort, statt andere zu stören. `logik` braucht keine laufende Datenbank und
  hat einen eigenen Datenordner (`data/test-logik`).
- **Fremde Daten in der Testdatenbank:** Wer viel lesen darf (Admin), bekommt
  auch die Daten anderer Tests. Eine leere Gesamtliste zu verlangen, gilt dann
  nur zufällig: Mit der Schein-Einbettung ist jedes Wort eines von 384 Fächern,
  ein Zufallswort trifft also gelegentlich fremde Texte als Bedeutungstreffer
  (Issue #147). Erwartungen auf den geprüften Ort beziehen (kein Treffer mit
  dessen `projectId`, Id, Titel, Text). „Gar kein Treffer“ nur, wo der Akteur
  nichts Fremdes liest. Vorbild: `tests/db/private-projects.db.test.ts`.
- **Tests mit Zeitmessung** (`EXKLUSIV`) messen nur für sich allein etwas
  Sinnvolles. Neue gehören in die Liste, wenn sie knapp messen; großzügige
  Grenzen gegen Ausreißer („unter 1,5 s“ bei wenigen Millisekunden) nicht.
- Nur ein Teil: `npx vitest run --project logik`.

**Zeitgrenzen unter Fremdlast:** Feste Millisekunden messen auf einem
ausgelasteten Rechner den Rechner. `tests/rag/compute-thread.test.ts`
vergleicht die Blockade der Ereignisschleife deshalb mit derselben Rechnung
ohne Auslagerung, direkt davor gemessen, und wiederholt das Messpaar bis zu
dreimal. `tests/db/worker-responsive.db.test.ts` prüft den Median der
Blockade und die Wartezeit von neun aus zehn Proben statt der einen längsten.
`tests/db/git-push-mirror.db.test.ts` hat 120 s Zeitlimit: Die Tests warten
nirgends fest, starten aber bis zu rund 80 git-Prozesse nacheinander.

**Speichergrenze der Rechen-Threads:** `--max-old-space-size` in
`NODE_OPTIONS` sticht `resourceLimits` jedes Threads. Der Test in
`compute-thread.test.ts` setzt den Schalter für seinen Prozess zurück und
prüft die Grenze damit unabhängig von der Umgebung.

**Modell-Tests im Worktree:** `TRANSFORMERS_CACHE_DIR="./data/models"` gilt ab
dem Arbeitsordner, und `data/` ist nicht eingecheckt. In einem frischen
Worktree fehlt das Modell, die beiden Modell-Tests (Tabelle unten)
überspringen sich. Damit sie laufen, in der `.env` des Worktrees den
absoluten Pfad zum Modellordner des Hauptrepos eintragen.

## Prüfung in GitHub Actions

`.github/workflows/pruefen.yml` läuft bei Pull Requests gegen `aufbau` und
`main` und als erster Schritt von `images.yml`: typecheck, lint, alle
Vitest-Tests mit einer frischen `pgvector/pgvector:pg17`. Der Lauf hat nur
Leserechte und kennt keine Geheimnisse; er baut kein Image. Kein E2E.

| Was Tests brauchen | In der CI |
|---|---|
| Datenbank | Service-Container; `TEST_DATABASE_URL` ist gesetzt. Fehlt sie in der CI, bricht der Lauf ab (`tests/setup/db-global.ts`), statt die Rechte-Tests still zu überspringen |
| `AUTH_SECRET`, `AUTH_URL` | ohne `.env` setzt `vitest.config.ts` Testwerte |
| `git` | auf dem Runner vorhanden |
| ffmpeg, whisper.cpp, tesseract, pdftoppm | nicht nötig, die Tests nutzen die Schein-Programme (`scripts/media-fake/`, `scripts/ocr-fake/`) |
| KI-Endpunkte, Google, GitHub, IMAP, Push | nicht nötig, Schein-Server |
| Sprachmodell `multilingual-e5-small` (`TRANSFORMERS_CACHE_DIR`) | fehlt; es wird nicht heruntergeladen. **Übersprungen:** `tests/db/worker-responsive.db.test.ts` und „Einbetten im Thread“ in `tests/rag/compute-thread.test.ts`. Der Lauf zeigt dazu einen Hinweis; beide laufen nur lokal |

## Befehle auf einen Blick

| Befehl | Was läuft | Braucht |
|---|---|---|
| `npm run typecheck` | TypeScript (`tsc --noEmit`) | — |
| `npm run lint` | ESLint | — |
| `npm test` | Vitest: reine Logik immer, `*.db.test.ts` nur mit `TEST_DATABASE_URL` ([Aufteilung](#zwei-vitest-projekte)) | Dev-Datenbank (Port 5433) für DB-Tests |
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