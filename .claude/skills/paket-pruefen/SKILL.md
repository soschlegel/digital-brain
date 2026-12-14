---
name: paket-pruefen
description: Typprüfung, Lint und Vitest im aktuellen Worktree nacheinander laufen lassen (vor PR oder Abgabe).
---

# Paket prüfen

Im Worktree des Pakets aufrufen:

```powershell
node .claude/skills/paket-pruefen/pruefen.mjs [--nur tests/<pfad>]
```

Läuft streng nacheinander: `npm run typecheck`, `npm run lint`,
`vitest run --maxWorkers=4` (mit `--nur` nur dieser Pfad unter `tests/`).
Fehlt `lib/generated/prisma`, kommt vorher `prisma generate`. Kein E2E.
Voller Lauf dauert mehrere Minuten — im Hintergrund starten.

Ausgabe: je Prüfung eine Zeile `ok`/`FEHLER` mit Dauer. Bei `FEHLER` die
letzten ~30 relevanten Zeilen und der Pfad zu `.agent-run.log`; Exit-Code 1.
Mehr Kontext nur gezielt aus dem Log holen (Suche nach Dateiname oder
Fehlertext), nicht das ganze Log lesen.
