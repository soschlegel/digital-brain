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

**Zu jedem Release gehört die fortgeschriebene Doku — ohne sie kein Release:**

- [README.md](README.md): Funktionsüberblick für Leser des öffentlichen
  Repos (was die App kann), Einstieg, Verweise. Neue oder geänderte
  Funktionen dort nachziehen.
- `CHANGELOG.md`: je Release ein Eintrag ganz oben in Anwendersprache.
- **Anwender-Hilfe** (`docs/anwender/`, Beschreibung in
  [docs/komponenten/hilfe.md](docs/komponenten/hilfe.md)): bei **jeder für
  Anwender sichtbaren Änderung** im selben Commit die passende Hilfedatei
  und, wo nötig, die Kontextlinks (`lib/help/links.ts`, `HelpLink`)
  fortschreiben. Regeln und erlaubtes Markdown: `docs/anwender/README.md`.
  Das Format von `CHANGELOG.md` (`## JJJJ-MM-TT.N — Kurztitel`) prüft
  `tests/release-notes.test.ts`, die Links der Kontexthilfe
  `tests/help.test.ts`.
- `docs/betrieb/`: Anleitungen für den Eigentümer (Portainer, Sicherung,
  Reverse-Proxy, Variablen) — bei jeder neuen Variable oder geändertem
  Start-/Update-Verhalten.
- `stack.env.example` und `.env.example`: jede neue Variable mit Erklärung.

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

## Releases: früh und oft

- **Früh und oft ausrollen:** Jedes fertige, geprüfte Paket geht als
  eigener Pull Request nach `main` — nicht erst, wenn alles steht.
  Unfertige Bereiche bleiben als Platzhalter sichtbar oder ausgeblendet,
  dürfen aber nichts Bestehendes brechen.
- **Vor jedem Release der vollständige E2E-Lauf** (`npm run test:e2e`,
  Playwright) auf dem zusammengeführten Stand von `aufbau`, dazu
  Typecheck, Lint, Vitest und Build. Ohne grünen Gesamtlauf kein Release.
- Der lokale Gesamtlauf deckt den Docker-Bau nicht ab. Kommen neue
  Verzeichnisse oder Konfigurationsdateien auf oberster Ebene dazu oder
  ändern sich `Dockerfile`/`.dockerignore`, vor dem Release zusätzlich
  `docker build --target runner .` (Testcode gehört in `.dockerignore`,
  sonst scheitert die Typprüfung im Image).
- Jedes Paket bringt E2E-Specs für seine eigenen Abläufe mit
  (`e2e/<bereich>.spec.ts`). Sub-Agenten lassen nur ihre eigenen Specs
  laufen; den Gesamtlauf startet die Hauptsitzung vor dem Release.
- **Mergen:** Die Hauptsitzung darf den Pull Request nach grünem
  Gesamtlauf selbst nach `main` mergen (Erlaubnis des Eigentümers vom
  28.11.2026). Sub-Agenten mergen nie. `gh` liegt unter
  `C:\Program Files\GitHub CLI\gh.exe`.
- **GitHub Project „Digital Brain“** (github.com/users/soschlegel/projects/3)
  pflegt die Hauptsitzung: jeder Release-PR kommt als „Done“ hinein,
  bekannte Lücken und nächste Schritte als Issues („Todo“ / „In Progress“);
  erledigte Issues schließen.
- `main` ist Produktion: Ein Merge baut das Image, Portainer zieht es.
  Migrationen müssen deshalb auf vorhandenen Daten durchlaufen.

## Lokale Umgebung (Windows)

- Datenbank: `docker compose -f docker-compose.dev.yml up -d` (Port 5433 —
  5432 ist auf diesem Rechner durch ein anderes Projekt belegt).
- Anmeldung lokal über `ENABLE_DEV_LOGIN=true` (nie in Produktion).
