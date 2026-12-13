# Skills für den Paket-Ablauf (KI-Agenten)

**Zweck:** Wiederkehrende Abläufe der KI-Agenten (AGENTS.md, „Arbeitsweise“)
laufen als Skript statt von Hand, und in den Kontext eines Agenten kommt nur
gefilterte Ausgabe. Nichts davon ist für Anwender sichtbar; die Skills
gehören nicht ins Image (`.dockerignore`).

## Aufbau

- `.claude/skills/<name>/SKILL.md`: Kurzanleitung, die Claude Code als Skill
  lädt (Frontmatter `name`, `description`).
- `.claude/skills/<name>/*.mjs`: das Skript, reines Node ohne Build und
  ohne neue Abhängigkeiten. `pg` und Playwright kommen aus dem
  `node_modules` des Repos.
- `.claude/skills/_gemeinsam/logik.mjs`: reine Logik (Namen, Datenbanken,
  Prozessauswahl, `.env`, Ausgabefilter), ohne Seiteneffekte.
  `ablauf.mjs`: Schritte ausführen, Git, Prozesse, Datenbank.

## Skills

| Skill | Aufruf | Tut |
|---|---|---|
| `paket-einrichten` | `<paket> [--port N]` | Worktree `..\digital-brain-<paket>` mit Branch `paket/<paket>` von `origin/aufbau`, `.env` mit Datenbank `digitalbrain_<paket>` (Test/E2E: `_test`/`_e2e`), Port und `AUTH_URL`, Abhängigkeiten, Datenbank, Migrationen, Seed |
| `paket-pruefen` | `[--nur tests/<pfad>]` | typecheck, lint, vitest (`--maxWorkers=4`) nacheinander; kein E2E |
| `ansehen` | `<pfad…> [--als admin\|<E-Mail>]` | Entwicklungsserver auf dem Port der `.env`, Dev-Login, Bilder in 390/900/1440 px nach `.agent-bilder/`, Server samt Kindprozessen beenden |
| `paket-abschliessen` | `<paket> [--trocken] [--verwerfen]` | Prozesse des Worktrees beenden, Datenbanken `digitalbrain_<paket>[_*]`, Worktree und Branch löschen |

**Ausgabe:** je Schritt eine Zeile `ok`/`FEHLER` mit Dauer. Alles
Ausführliche geht in `.agent-run.log` des aufrufenden Worktrees; bei einem
Fehler kommen nur die letzten ~30 relevanten Zeilen (ohne Farbcodes,
npm-Kopfzeilen, bestandene Tests) und der Pfad zum Log. Exit-Code 1 bei
Fehler.

**Abhängigkeiten im Worktree:** `npm ci --prefer-offline` je Worktree,
danach `prisma generate`. Eine Verknüpfung (Junction) auf das
`node_modules` des Hauptrepos wäre billiger, aber dessen Stand passt nicht
zwingend zur `package-lock.json` von `origin/aufbau`, und Next.js
(Turbopack) lehnt ein `node_modules` außerhalb des Projektordners ab;
Kopieren spart nur etwa 1,5 Minuten und hängt vom Zustand eines anderen
Worktrees ab. Mit warmem npm-Cache dauert `npm ci` etwa 3 Minuten.

## Sicherungen

- Paketname nur `^[a-z][a-z0-9]{1,20}$`, nicht `e2e`, `test`, `main`,
  `aufbau`. Pfade entstehen nur aus diesem Namen, nie direkt aus Eingaben;
  Seitenpfade für `ansehen` müssen mit genau einem `/` beginnen,
  `--nur` muss unter `tests/` liegen (beides ohne `..`).
- Einrichten bricht ab, wenn Verzeichnis, Branch, eine Datenbank des
  Pakets oder der Port (auch der E2E-Port, auch in der `.env` eines anderen
  Worktrees) schon vergeben sind.
- Abschließen löscht nie `digitalbrain`, `digitalbrain_e2e`,
  `digitalbrain_test` oder Systemdatenbanken, nur Namen nach dem Muster
  `digitalbrain_<paket>` und `digitalbrain_<paket>_*` (vor dem Löschen
  erneut geprüft). Nie das Hauptrepo oder ein Verzeichnis darüber, nie
  `main`/`aufbau`, nie ein Verzeichnis, das als Worktree eines anderen
  Branches eingetragen ist, nie den Worktree, aus dem es aufgerufen wird.
- Abbruch bei Commits, die weder in `aufbau` noch in `origin/aufbau`
  stecken, und bei nicht eingecheckten Änderungen — außer mit
  `--verwerfen`. Nach einem Squash-Merge schlägt die Prüfung an, obwohl
  nichts verloren geht.
- Beendet werden nur Prozesse, deren Kommandozeile den Worktree-Pfad als
  ganzen Pfad nennt (`…\digital-brain` trifft nicht `…\digital-brain-x`),
  nie das Skript selbst und seine Vorfahren (aufrufende Shell).
  Prozesse, die nur ihr Arbeitsverzeichnis dort haben, erkennt das Skript
  nicht.
- `--trocken` zeigt den Plan, ohne etwas zu ändern (holt nur
  `origin/aufbau`).
- `ansehen` beendet den Server über `taskkill /T` (Windows) bzw. die
  Prozessgruppe auch bei Ausnahmen, Abbruch oder Signal und prüft, dass der
  Port wieder frei ist.

## Tests

`tests/agent-skills.test.ts`: Paketname, Schutz der Datenbanknamen,
`.env`-Aufbau, Ports, Pfadprüfungen, Prozessauswahl, Ausgabefilter,
Argumente. Die Skripte selbst sind von Hand gegen die lokale Umgebung
geprüft (Einrichten, Ansehen, Abschließen eines Test-Pakets).
