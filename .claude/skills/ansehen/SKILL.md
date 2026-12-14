---
name: ansehen
description: Seiten des aktuellen Worktrees angemeldet in drei Breiten fotografieren, um Oberflächen-Änderungen zu prüfen.
---

# Seiten ansehen

Im Worktree aufrufen (braucht dessen `.env` mit `PORT`, eingerichtete
Datenbank und `node_modules`):

```powershell
node .claude/skills/ansehen/ansehen.mjs / /verwaltung [--als admin|<E-Mail>]
```

- Pfade beginnen mit `/`; Abfrageteil erlaubt (`/suche?q=test`).
- `--als`: Standard `admin` = `INITIAL_ADMIN_EMAIL` aus `.env`; eine andere
  Adresse muss als Nutzer existieren.

Ablauf: Entwicklungsserver (`tsx server.ts`) auf dem Port der `.env`,
Warten auf `/api/health`, Dev-Login, je Seite Bilder in 390, 900 und
1440 px Breite (ganze Seite) nach `.agent-bilder/` (ignoriert), dann wird
der Server samt Kindprozessen beendet — auch bei Fehlern. Erster Start
übersetzt die Seiten, 1–3 Minuten sind normal.

Ausgabe: je Schritt bzw. Seite eine Zeile `ok`/`FEHLER`, am Ende die Liste
der Bilddateien. Die Bilder mit dem Read-Werkzeug ansehen.

Fehler: „Port belegt“ — ein Server dieses Worktrees läuft noch (beenden).
HTTP ≥ 400 oder Umleitung nach `/login` meldet die Seite als `FEHLER`, das
Bild entsteht trotzdem. Server-Ausgabe steht in `.agent-run.log`.
