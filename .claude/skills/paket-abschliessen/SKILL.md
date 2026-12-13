---
name: paket-abschliessen
description: Fertiges oder verworfenes Paket aufräumen — Prozesse, Worktree, Branch paket/<paket> und Datenbanken entfernen.
---

# Paket abschließen

Aus dem Hauptrepo oder einem anderen Worktree aufrufen (nie aus dem zu
entfernenden):

```powershell
node .claude/skills/paket-abschliessen/abschliessen.mjs <paket> --trocken
node .claude/skills/paket-abschliessen/abschliessen.mjs <paket> [--verwerfen]
```

Immer erst `--trocken`: zeigt Prozesse, Worktree, Branch und Datenbanken,
ohne etwas zu ändern. Danach ohne `--trocken`:

1. beendet Prozesse, deren Kommandozeile den Worktree-Pfad nennt (samt
   Kindprozessen; nie das Skript selbst und seine aufrufende Shell),
2. löscht `digitalbrain_<paket>` und `digitalbrain_<paket>_*`,
3. entfernt den Worktree (auch ein übrig gebliebenes Verzeichnis),
4. löscht den lokalen Branch `paket/<paket>`.

Sicherungen: bricht ab bei Commits, die weder in `aufbau` noch in
`origin/aufbau` stecken, oder bei nicht eingecheckten Änderungen — außer
mit `--verwerfen` (nur auf ausdrückliche Ansage: die Arbeit ist dann weg).
`digitalbrain`, `digitalbrain_e2e`, `digitalbrain_test`, das Hauptrepo und
`main`/`aufbau` werden nie angefasst.

Ausgabe: Plan, dann je Schritt eine Zeile `ok`/`FEHLER`; Details in
`.agent-run.log` des aufrufenden Worktrees. Nach einem Squash-Merge meldet
das Skript die Commits als „nicht in aufbau“ — prüfen, dann `--verwerfen`.
