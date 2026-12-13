---
name: paket-einrichten
description: Neues Paket anlegen — Worktree, Branch paket/<paket>, eigene .env, Datenbank, Port, Abhängigkeiten.
---

# Paket einrichten

Aus dem Hauptrepo oder einem beliebigen Worktree aufrufen:

```powershell
node .claude/skills/paket-einrichten/einrichten.mjs <paket> [--port N]
```

- `<paket>`: `^[a-z][a-z0-9]{1,20}$` (nicht `e2e`, `test`, `main`, `aufbau`).
- `--port`: sonst der erste freie Zehner ab 3010, dessen E2E-Port (+200)
  ebenfalls frei ist.

Ablauf: `git fetch`, Worktree `..\digital-brain-<paket>` von `origin/aufbau`,
`.env` aus der des Hauptrepos (fehlt sie: `.env.example`) mit Datenbank
`digitalbrain_<paket>`, Port, `AUTH_URL`, Test- und E2E-Datenbank, dann
`npm ci --prefer-offline`, `prisma generate`, Datenbank anlegen,
`db:deploy`, `db:seed`. Dauer etwa 3–5 Minuten — im Hintergrund starten.

Ausgabe: je Schritt eine Zeile `ok`/`FEHLER` mit Dauer, am Ende Pfad,
Branch, Datenbank, Port. Alles Ausführliche steht in `.agent-run.log` des
aufrufenden Worktrees.

Fehler:

- Bei „Vorbedingungen“ ist nichts angelegt (Worktree, Branch, Datenbank
  oder Port schon vergeben) — anderen Namen oder `--port` wählen.
- Später: Ausschnitt und Log lesen, dann mit
  `paket-abschliessen <paket> --verwerfen` aufräumen und neu einrichten.
