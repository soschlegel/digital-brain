# AGENTS.md — Arbeitsanweisungen für KI-Agenten

Gilt für jede KI-Sitzung und jeden Sub-Agenten in diesem Repository.
Projekt: Digital Brain — Wissensablage mit RAG und MCP. Bauplan und alle
Entscheidungen des Eigentümers: [docs/architektur.md](docs/architektur.md).
**Vor jeder Arbeit lesen.**

## Grundregeln

- Oberfläche, Code-Kommentare, Commits und Doku **deutsch**; Bezeichner im
  Code englisch. TypeScript strict, kein `any` ohne Begründung.
- **Öffentliches Repository:** keine Zugangsdaten, Hostnamen, echten Namen
  oder privaten Inhalte einchecken. `.env` bleibt lokal.
- **Rechte** entscheidet ausschließlich `lib/access`. Kein Route-Handler,
  kein MCP-Werkzeug, kein Git- oder WebSocket-Zugang ohne Prüfung dort.
- Externe Programme (git) nur mit `execFile`/`spawn` und Argumentlisten.
  Dateipfade nie aus Nutzereingaben zusammensetzen.
- Eingaben an jeder Grenze mit `zod` prüfen.
- Veröffentlichte Migrationen nie ändern; neue sind rein ergänzend.
- Kommentare erklären das *Warum*, nicht das Offensichtliche.

## Dokumentation

Unter `docs/komponenten/` steht je Bereich eine kurze Beschreibung (Zweck,
Verhalten, Regeln, Rechte, Abhängigkeiten, Tests). Nach jeder Änderung im
selben Commit fortschreiben. Beschreiben, nicht Code abschreiben.

## Arbeitsweise

- Die **Hauptsitzung koordiniert** (schneidet Pakete, beauftragt, prüft
  Ergebnisse selbst, führt zusammen). Die **Umsetzung** übernehmen
  Sub-Agenten auf **Opus**; einfache Pakete (Doku, Konfiguration) auf einem
  kleineren Modell. **Höchstens zwei gleichzeitig.**
- Parallele Sub-Agenten arbeiten je in einem **eigenen Git-Worktree** mit
  eigenem Branch, eigener Datenbank (`digitalbrain_<paket>`) und eigenem
  Port. Sie pushen und mergen nicht und ändern nichts außerhalb ihres
  Worktrees.
- Geprüft wird gezielt: `npm run typecheck`, `npm run lint`, `npm test`,
  dazu das tatsächliche Verhalten des geänderten Bereichs (Server starten,
  aufrufen). Berichte nennen ehrlich, was geprüft wurde und was nicht.
- Berichte von Sub-Agenten sind Behauptungen: Die Hauptsitzung prüft die
  Kernaussagen nach, bevor zusammengeführt wird.
- Integrationsbranch ist `aufbau`; nach `main` nur per Pull Request.

## Lokale Umgebung (Windows)

- Datenbank: `docker compose -f docker-compose.dev.yml up -d` (Port 5433 —
  5432 ist auf diesem Rechner durch ein anderes Projekt belegt).
- Anmeldung lokal über `ENABLE_DEV_LOGIN=true` (nie in Produktion).
