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
- Keine Formatierer über ganze Dateien. Das Repo ist nicht einheitlich
  formatiert; nur gezielte Änderungen.

## Dokumentation

**Zu jedem Paket gehört die fortgeschriebene Doku — ohne sie kein Release:**

- [README.md](README.md): Funktionsüberblick für Leser des öffentlichen
  Repos (was die App kann), Einstieg, Verweise. Neue oder geänderte
  Funktionen dort nachziehen.
- `CHANGELOG.md`: je Release ein Eintrag ganz oben in Anwendersprache.
  Betreiberhinweise nur als Stichpunkt „- Für den Betrieb: …“, ohne Fettdruck
  direkt dahinter; sonst nirgends „für den Betrieb“ schreiben, das sähen alle
  Nutzer (prüft `tests/release-notes.test.ts`).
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
- Einrichten, Prüfen, Ansehen und Abschließen eines Pakets laufen über die
  Skills unter `.claude/skills/` (`paket-einrichten`, `paket-pruefen`,
  `ansehen`, `paket-abschliessen`), nicht von Hand. Beschreibung:
  [docs/komponenten/agenten-skills.md](docs/komponenten/agenten-skills.md).
  Die Skills stammen unverändert aus der Skills-Vorlage (Repo „Skills“ im
  Brain-Topic „Allgemeine Vorgaben“); Projektwerte nur in
  `.claude/skills/projekt.json`. Änderungen an den Skripten zuerst in der
  Vorlage, dann übernehmen; vor dem Commit einer Skill-Änderung läuft der
  Abgleich der Vorlage und meldet „keine Abweichung“.
- Geprüft wird nach der Tabelle unter „Prüfungen: was wann läuft“, dazu das
  tatsächliche Verhalten des geänderten Bereichs (Server starten, aufrufen).
  Berichte nennen ehrlich, was geprüft wurde und was nicht.
- Berichte von Sub-Agenten sind Behauptungen: Die Hauptsitzung prüft die
  Kernaussagen nach, bevor zusammengeführt wird.
- Integrationsbranch ist `aufbau`; nach `main` nur per Pull Request.

## Prüfungen: was wann läuft

Umgebung: Windows, PowerShell, Docker Desktop mit WSL2-Backend.

| Anlass | Was läuft |
|---|---|
| Während der Arbeit | nur die betroffenen Tests (`npx vitest run <pfad>`), `npm run typecheck` |
| Vor jedem PR | `npm run typecheck`, `npm run lint`, `npx vitest run --maxWorkers=4` |
| Nur wenn Dockerfile, native Abhängigkeiten oder Programme im Image (ffmpeg, Whisper) betroffen sind | Docker-Bau + Prüfung, dass die Programme im Image starten |
| **Nur vor dem Ausrollen eines kompletten Releases** | E2E-Gesamtlauf |

- **Keine E2E-Tests pro PR**, auch nicht „zur Sicherheit“. E2E läuft nur vor
  einem Release: im Arbeitszyklus (siehe „Git, PRs und Releases“) einmal je
  Zyklus, sonst nur, wenn der Eigentümer es ausdrücklich sagt.
- Während ein E2E-Gesamtlauf läuft, arbeitet kein Sub-Agent auf demselben
  Rechner, auch nicht mit der Typprüfung.
- Nie mehrere schwere Läufe parallel (z. B. Vitest + E2E + Docker-Bau
  gleichzeitig). Immer nacheinander.
- Vitest immer mit `--maxWorkers=4`: begrenzt die Tests ohne Datenbank, die
  parallel laufen. Datenbanktests und Tests mit Zeitmessung laufen danach
  unabhängig davon einzeln. Ein Test, der die Datenbank nutzt, heißt
  `*.db.test.ts` ([tests.md](docs/komponenten/tests.md#zwei-vitest-projekte)).
- Bei Pull Requests gegen `aufbau` und `main` prüft GitHub Actions dasselbe
  noch einmal (`.github/workflows/pruefen.yml`, ohne E2E); das ersetzt den
  lokalen Lauf nicht, weil dort die Tests mit Sprachmodell fehlen.
- `npm ci` nur, wenn sich `package-lock.json` geändert hat.
- Jedes Paket bringt weiterhin E2E-Specs für seine eigenen Abläufe mit
  (`e2e/<bereich>.spec.ts`); sie laufen im Gesamtlauf vor dem Release.

## Lange Läufe (> ca. 2 Minuten)

- Im Hintergrund starten, kurz sagen, **was** läuft und **wie lange** es
  ungefähr dauert, dann den Turn **sofort beenden**.
- **Nicht blockierend warten**: kein `sleep`, kein Polling-Loop, kein Warten
  auf die Task-Ausgabe mit langem Timeout. Die Fertig-Meldung des
  Hintergrund-Tasks kommt von selbst.
- Ausgabe fortlaufend in eine Logdatei schreiben, z. B.:
  ```powershell
  npm run typecheck 2>&1 | Tee-Object -FilePath .\.agent-run.log -Append
  ```
  **Nie** `Select-Object -Last N` über einen langen Lauf. Das puffert alles
  bis zum Ende, und man sieht keinen Fortschritt.
- Auf „status?“: nur die letzten ~20 Zeilen des Logs zeigen und sagen, in
  welchem Schritt der Lauf ist. Keinen neuen Lauf starten.
- Wenn ein Lauf hängt oder der Rechner spürbar langsam wird: Lauf abbrechen,
  Bescheid geben, nicht einfach neu starten.

## Docker

- Docker-Bau nur nach den Regeln oben, nie parallel zu Tests.
- Sprachmodelle (Whisper) kommen **nicht** ins Image.
- Testcode gehört in `.dockerignore`, sonst scheitert die Typprüfung im Image.
- Keine `docker system prune` / `builder prune` ohne Rückfrage.

## Git, PRs und Releases

- Auf `aufbau` arbeiten bzw. von dort abzweigen; PRs gegen `aufbau`.
- PR-Beschreibung: was geändert, was geprüft (welche der Prüfungen oben),
  was offen ist.
- Fertige, von der Hauptsitzung nachgeprüfte Pakete darf die Hauptsitzung
  selbst nach `aufbau` zusammenführen (löst kein Ausrollen aus; Klarstellung
  des Eigentümers vom 08.12.2026).
- **Arbeitszyklus beim Abarbeiten offener Issues** (Vorgabe des Eigentümers
  vom 29.12.2026): Die Hauptsitzung wählt **zwei Issues**, lässt sie umsetzen,
  prüft nach und führt nach `aufbau` zusammen. Dann läuft der E2E-Gesamtlauf;
  ist er grün und die Prüfung auf GitHub ebenfalls, mergt die Hauptsitzung
  den Release-PR selbst nach `main`. Erst danach beginnen die nächsten zwei
  Issues. Bei rotem Lauf wird nicht gemergt: Ursache beheben, Lauf
  wiederholen. Neue Wünsche kommen als Issue in einen späteren Zyklus. Sagt
  der Eigentümer „Feierabend“, „stopp“ oder „pausieren“, endet die Arbeit
  nach dem laufenden Schritt.
- **Außerhalb dieses Zyklus nicht selbst nach `main` mergen oder ausrollen
  ohne ausdrückliche Freigabe** des Eigentümers. Die Freigabe des Zyklus
  deckt nur das Release geprüfter Pakete; alles andere an der Produktion
  (Daten, Einstellungen, Docker aufräumen) bleibt Rückfrage.
  Sub-Agenten mergen und pushen nie.
- Ein **Release** bündelt fertige Pakete von `aufbau` und geht als Pull
  Request nach `main`. Vorher läuft der E2E-Gesamtlauf auf dem
  zusammengeführten Stand: im Arbeitszyklus von selbst, sonst auf
  ausdrückliche Ansage. Ohne grünen Gesamtlauf kein Release.
- `main` ist Produktion: Ein Merge baut das Image, Portainer zieht es.
  Migrationen müssen deshalb auf vorhandenen Daten durchlaufen.
- `gh` liegt unter `C:\Program Files\GitHub CLI\gh.exe`.
- **GitHub Project „Digital Brain“** (github.com/users/soschlegel/projects/3)
  pflegt die Hauptsitzung: jeder Release-PR kommt als „Done“ hinein,
  bekannte Lücken und nächste Schritte als Issues („Todo“ / „In Progress“);
  erledigte Issues schließen.

## Kommunikation

- Antworten auf Deutsch.
- Nach Abschluss kurz: Ergebnis, was geprüft wurde, was der Eigentümer noch
  tun muss (z. B. Einstellungen in der Administration). Keine
  Schritt-für-Schritt-Nacherzählung.

## Lokale Umgebung (Windows)

- Datenbank: `docker compose -f docker-compose.dev.yml up -d` (Port 5433 —
  5432 ist auf diesem Rechner durch ein anderes Projekt belegt).
- Anmeldung lokal über `ENABLE_DEV_LOGIN=true` (nie in Produktion).
