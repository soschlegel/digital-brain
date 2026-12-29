# Skills für den Paket-Ablauf (KI-Agenten)

**Zweck:** Wiederkehrende Abläufe der KI-Agenten (AGENTS.md, „Arbeitsweise“)
laufen als Skript statt von Hand, und in den Kontext eines Agenten kommt nur
gefilterte Ausgabe. Nichts davon ist für Anwender sichtbar; die Skills
gehören nicht ins Image (`.dockerignore`).

## Herkunft: Skills-Vorlage

Die Skripte und `SKILL.md` stammen **unverändert** aus der gemeinsamen
Skills-Vorlage (Repo „Skills“ im Brain-Topic „Allgemeine Vorgaben“), die auch
andere Projekte nutzen. Die übernommene Version steht in
`.claude/skills/VORLAGE_VERSION`. Projektwerte stehen ausschließlich in
`.claude/skills/projekt.json`; die Felder erklärt das README der Vorlage.

- **Änderungen an den Skripten** zuerst in der Vorlage (Tests, Version,
  Changelog dort), dann hier mit dem Abgleich der Vorlage übernehmen
  (`abgleich.mjs <projekt> --uebernehmen`).
- **Vor jedem Commit einer Skill-Änderung** läuft der Abgleich ohne
  `--uebernehmen`; er muss „keine Abweichung“ melden. `projekt.json` wird
  dabei nie verglichen.
- Fehlt ein Projektwert als Feld, kommt er als neues Feld in die Vorlage,
  nicht als Änderung der Kopie hier.

## Aufbau

- `.claude/skills/<name>/SKILL.md`: Kurzanleitung, die Claude Code als Skill
  lädt.
- `.claude/skills/<name>/*.mjs`: das Skript, reines Node ohne Build und
  ohne neue Abhängigkeiten. `pg` und Playwright (`@playwright/test`) kommen
  aus dem `node_modules` des Repos.
- `.claude/skills/_gemeinsam/`: reine Logik (`logik.mjs`, `meldungen.mjs`),
  Prüfung der `projekt.json` (`konfiguration.mjs`), Seiteneffekte
  (`ablauf.mjs`: Schritte, Git, Prozesse, Datenbank), dazu die Tests der
  Vorlage.

## Werte des Brain (`projekt.json`)

- Datenbanken `digitalbrain_<paket>`; Einrichten legt nur diese an
  (migrieren, Seed). Die Testdatenbank `digitalbrain_<paket>_test` legt der
  Vitest-Lauf selbst an, die E2E-Datenbank `digitalbrain_<paket>_e2e` der
  E2E-Lauf; die `.env` des Pakets benennt beide.
- `.env` des Pakets: `DATABASE_URL`, `PORT`, `AUTH_URL`,
  `ENABLE_DEV_LOGIN=true`, `TEST_DATABASE_URL`, `E2E_DATABASE_NAME`,
  `E2E_PORT` (Port + 200), Werte in Anführungszeichen; ein `AUTH_SECRET`
  mit Platzhalter (leer oder `bitte-ersetzen`) wird durch ein zufälliges
  ersetzt. Alle übrigen Zeilen kommen aus der `.env` des Hauptrepos.
- Ports ab 3010 in Zehnerschritten bis unter 3200; Port und E2E-Port
  müssen frei sein. 3000/3200 gehören dem Hauptrepo.
- Prüfen: `prisma generate` nur, wenn der Client fehlt, dann typecheck,
  lint, vitest (`--maxWorkers=4`); `--nur` nur unter `tests/`. Kein E2E.
- Ansehen: Server `tsx server.ts` mit `NODE_ENV=development` und
  `ENABLE_DEV_LOGIN=true`, bereit bei `/api/health`, Anmeldung über das Feld
  „Dev-Login (nur lokal)“ auf `/login` mit `INITIAL_ADMIN_EMAIL`. Hängt die
  Anmeldung, weil `/login` ständig neu lädt:
  [entwickeln.md](entwickeln.md#entwicklungsserver-lädt-neu-oder-antwortet-mit-500).

## Skills

| Skill | Aufruf | Tut |
|---|---|---|
| `paket-einrichten` | `<paket> [--port N]` | Worktree `..\digital-brain-<paket>` mit Branch `paket/<paket>` von `origin/aufbau`, eigene `.env`, Abhängigkeiten, Datenbank, Migrationen, Seed |
| `paket-pruefen` | `[--nur tests/<pfad>]` | Prüfschritte nacheinander; übersprungene Tests ergeben eine `WARNUNG` |
| `ansehen` | `<pfad…> [--dunkel] [--streng] [--als nutzer]` | Entwicklungsserver auf dem Port der `.env`, Dev-Login, Bilder in 390/900/1440 px nach `.agent-bilder/`, CSP-Verstöße und Konsolenfehler je Seite, Server samt Kindprozessen beenden |
| `paket-abschliessen` | `<paket> [--trocken] [--verwerfen]` | Prozesse des Worktrees beenden, Datenbanken `digitalbrain_<paket>[_*]`, Worktree und Branch löschen |

`ansehen`-Optionen:

- `--dunkel`: Bilder im Dunkelmodus.
- `--streng`: CSP-Verstöße und Konsolenfehler sind Fehler statt Warnung.
- `--als nutzer`: Anmeldung als Konto **ohne** Admin-Rechte
  (`dev-nutzer@example.com`), um Rechte aus Sicht eines normalen Nutzers zu
  prüfen. Vorher legt `scripts/dev-nutzer.ts` das Konto an bzw. stuft es
  zurück (nur mit `ENABLE_DEV_LOGIN=true` außerhalb von Produktion und nur
  für Adressen auf `example.com`). Bildnamen tragen dann `_nutzer`. Das
  frühere `--als <E-Mail>` gibt es nicht mehr; weitere Rollen kommen als
  benannte Anmeldung in `projekt.json`.

**Ausgabe:** je Schritt eine Zeile `ok`/`WARNUNG`/`FEHLER` mit Dauer. Alles
Ausführliche geht in `.agent-run.log` des aufrufenden Worktrees; bei einem
Fehler kommen nur die letzten ~30 relevanten Zeilen und der Pfad zum Log.

**Abhängigkeiten im Worktree:** `npm ci --prefer-offline` je Worktree,
danach `prisma generate`. Eine Verknüpfung (Junction) auf das
`node_modules` des Hauptrepos wäre billiger, aber dessen Stand passt nicht
zwingend zur `package-lock.json` von `origin/aufbau`, und Next.js
(Turbopack) lehnt ein `node_modules` außerhalb des Projektordners ab.

## Sicherungen

- Paketname nur `^[a-z][a-z0-9]{1,20}$`, nicht `e2e`, `test`, `main`,
  `aufbau`. Pfade entstehen nur aus diesem Namen; Seitenpfade für `ansehen`
  beginnen mit genau einem `/`, `--nur` liegt unter `tests/` (ohne `..`).
- Einrichten bricht ab, wenn Verzeichnis, Branch, eine Datenbank des
  Pakets oder der Port (auch der E2E-Port, auch in der `.env` eines anderen
  Worktrees) schon vergeben sind.
- Abschließen löscht nie `digitalbrain`, `digitalbrain_e2e`,
  `digitalbrain_test` oder Systemdatenbanken, nur Namen nach dem Muster
  `digitalbrain_<paket>` und `digitalbrain_<paket>_*`. Nie das Hauptrepo
  oder ein Verzeichnis darüber, nie andere Branches als `paket/<paket>`.
  Abbruch bei Commits, die nicht in `aufbau`/`origin/aufbau` stecken, und
  bei nicht eingecheckten Änderungen — außer mit `--verwerfen`.
- Beendet werden nur Prozesse, deren Kommandozeile den Worktree-Pfad als
  ganzen Pfad nennt, nie das Skript selbst und seine Vorfahren.
- `--trocken` zeigt den Plan, ohne etwas zu ändern.
- `ansehen` beendet den Server auch bei Ausnahmen, Abbruch oder Signal und
  prüft, dass der Port wieder frei ist.

## Tests

- `.claude/skills/**/*.test.ts` (aus der Vorlage): Logik, Prüfung der
  `projekt.json`, Meldungen; ein Test prüft die `projekt.json` des Brain auf
  Gültigkeit. Vitest schließt das Muster ein.
- `tests/agent-skills.test.ts`: dass die Werte des Brain das gewohnte
  Verhalten ergeben (Datenbanknamen und Schutz, `.env`, Ports, Pfade,
  Anmeldungen von `ansehen`).
- Die Skripte selbst sind von Hand gegen die lokale Umgebung geprüft.
