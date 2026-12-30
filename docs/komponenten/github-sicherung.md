# Sicherung nach GitHub

**Zweck:** Eine laufend aktualisierte Kopie eines Projekts oder Topics in
einem **privaten** GitHub-Repo — derselbe Inhalt wie der
[ZIP-Export](export.md), aber als Commit-Verlauf, auf Knopfdruck oder per
KI-Assistent. Nur in eine Richtung: Es gibt keine Wiederherstellung aus
GitHub in die App. Issue #69. Ersetzt **nicht** die Sicherung der Instanz
([../betrieb/sicherung.md](../betrieb/sicherung.md)): Versionen, Rechte,
Repos und Einstellungen fehlen.

**Nicht enthalten (bewusst):** Zeitpläne (automatisches Sichern), Rückweg
GitHub → App, andere Anbieter (GitLab, Gitea …).

**Abgrenzung:** Git-Repos der App überträgt das *Push-Ziel* eines Repos
([git.md](git.md#push-ziel)); die Sicherung betrifft nur Notizen, Dateien,
Grafiken und Links eines Orts.

## Ziel (`GithubBackupTarget`)

Je Ort **ein** Ziel (`placeKey` eindeutig: Projekt-Id bzw. `<projekt>:<topic>`,
wie bei den LLM-Zuordnungen):

- Repo als `besitzer/name` oder `https://github.com/besitzer/name`
  (`parseGithubRepo` in `lib/github-backup/repo.ts`: nur github.com, nur
  https, keine Zugangsdaten, kein Port, keine Abfrage; Besitzer und Name nach
  den Regeln von GitHub). Branch frei wählbar (Standard `main`, geprüft mit
  `isValidRefName`).
- **Token** verschlüsselt mit `lib/crypto/secret-box` (Zweck
  `github.backup`). Es geht nie an den Browser, in Logs, das AuditLog oder
  Fehlermeldungen. Beim Ändern bleibt ein leeres Token-Feld = bisheriges
  Token.
- Einrichtende Person (`configuredById`), Status (`NEVER`/`OK`/`FAILED`),
  letzter Lauf (Zeit, Commit, geändert ja/nein, Fehler, ausgelassene Dateien).
  Wechseln Repo oder Branch, beginnt der Stand von vorn.

Löschen des Projekts/Topics löscht das Ziel mit (Cascade); das Repo auf
GitHub bleibt unberührt.

## Inhalt

`buildExportPlan` mit den Rechten der **einrichtenden** Person zum Zeitpunkt
des Laufs (`readableWhere`), dann dieselben Einträge wie im ZIP
(`exportEntries` in `lib/export/entries.ts`, gemeinsame Quelle für ZIP und
Git). Unterschiede:

- `README.md` ohne Zeitstempel (den nennt der Commit) — sonst gäbe jeder Lauf
  einen neuen Commit, auch ohne Änderung.
- Dateien über **100 MB** (Grenze von GitHub) werden ausgelassen und in
  `ausgelassene-dateien.md` im Repo sowie im Ergebnis des Laufs genannt (die
  ersten 50 Pfade, dazu die Anzahl).
- Grenzen: höchstens **2 GB** Inhalt (statt 20 GiB beim ZIP — GitHub nimmt
  je Push höchstens 2 GB an) und 100 000 Einträge; sonst Fehler vor dem
  Start, beim Projekt mit dem Hinweis, Topics einzeln zu sichern.

Das Ziel hängt am Ort, nicht am Inhalt: Wird ein Inhalt in ein anderes
Projekt oder Topic verschoben ([projekte-topics.md](projekte-topics.md#verschieben)),
fehlt er beim nächsten Lauf im Stand der Sicherung des alten Orts (im
Verlauf bleibt er dort) und erscheint
in der des neuen (falls dort eine eingerichtet ist).

## Lauf (Worker, Job `github.backup`)

`lib/github-backup/run.ts`, Handler `worker/handlers/github-backup.ts`:

1. Akteur = einrichtende Person mit ihren Rechten **jetzt**
   (`githubBackupRunActor` in `lib/access`). Gesperrt, gelöscht oder ohne
   Verwaltungsrecht → Fehler, nichts wird gesichert.
2. Plan wie oben; Grenzen prüfen.
3. **Nur privat:** `GET https://api.github.com/repos/<besitzer>/<name>`
   (fester Host, 15 s Zeitlimit, keine Weiterleitungen) — Repo vorhanden,
   `private: true`, nicht archiviert, Token darf schreiben
   (`permissions.push`). Sonst kein Push. Dieselbe Prüfung beim Einrichten.
4. Frischer Arbeitsordner `DATA_DIR/github-sicherung/<ziel-id>` (Name nur aus
   der Id, nie aus Titeln), `git init`, `ls-remote` auf den Branch.
   - Branch fehlt (leeres Repo, neuer Branch) → erster Commit ohne Vorgänger.
   - Branch weicht vom zuletzt gepushten Commit ab (dort wurde etwas
     geändert) → Fehler, **nichts überschrieben**. Abhilfe: Änderungen auf
     GitHub zurücknehmen oder das Ziel entfernen und neu einrichten.
   - Sonst `fetch --depth=1` des Branches.
5. Jeder Eintrag als Blob (`hash-object -w --stdin`, Daten über stdin), der
   Index wird **vollständig** aus dem Export gebaut (`update-index
   --index-info`). Pfade gehen nur als Daten an git, nie als Dateisystempfade
   — kein Verzeichnisdurchlauf möglich. Gelöschtes verschwindet aus dem
   Stand (bleibt im Verlauf).
6. Baum gleich dem des letzten Commits → kein Commit, Ergebnis „keine
   Änderungen“. Sonst `commit-tree` mit festem Autor
   `Digital Brain <sicherung@digital-brain.invalid>` und einer Nachricht mit
   dem Datum, dann `push` **ohne Force** (`<commit>:refs/heads/<branch>`);
   ist GitHub inzwischen weiter, lehnt git ab.
7. Ergebnis am Ziel speichern (nur, wenn Repo/Branch inzwischen nicht
   geändert wurden), AuditLog `github_backup.run` (System), Ereignis
   `github.backup` (`state: done`), Arbeitsordner **immer** löschen.

Lange Läufe: Der Handler frischt `lockedAt` alle 5 Minuten auf, damit die
Wiederaufnahme hängengebliebener Jobs (30 Minuten) keinen zweiten Lauf
startet. Endet der Worker hart, löscht sein nächster Start bzw. der
Aufräumlauf den Arbeitsordner, sobald der Auftrag nicht mehr als laufend gilt.
`maxAttempts` 1 — ein fehlgeschlagener Lauf wird nicht von selbst
wiederholt.

**Token im Lauf:** Kopfzeile `Authorization: Bearer …` an die API;
für git `http.extraHeader` (Basic mit `x-access-token`) über
`GIT_CONFIG_COUNT` in der Umgebung des einzelnen Aufrufs (wie beim Spiegel,
`lib/git/exec.ts`) — nie in URL, `.git/config` oder Argumenten. Meldungen von
git laufen durch `redactToken` (Token, `x-access-token:<token>` und dessen
Base64-Form) und werden auf einen verständlichen Satz gekürzt.
`http.followRedirects=false`, nur das Protokoll `https`.

## Auslösen

- Knopf „Jetzt sichern“ (ab `EDITOR` am Ort) oder MCP `backup_to_github`.
- **Entprellt:** Job mit `dedupeKey` `github-backup:<ziel-id>` — solange ein
  Lauf eingereiht ist oder läuft, entsteht kein zweiter.
- AuditLog `github_backup.trigger` (mit `alreadyQueued`), Ereignis
  `github.backup` (`state: queued`).

## Rechte (`lib/access`)

| Aktion | Wer |
|---|---|
| Stand sehen (Ziel, letzter Lauf) | Leserecht am Ort (`VIEWER`) |
| Jetzt sichern (Web, MCP) | wirksame Rolle ab `EDITOR`; MCP zusätzlich Key mit `WRITE` |
| Einrichten, ändern, entfernen | nur **Web-Sitzung**, Rolle `MANAGER` am Ort; in privaten Projekten nur der Eigentümer |

`canConfigureGithubBackup`, `canRunGithubBackup`, `requireGithubBackupView`,
`requireGithubBackupConfig`, `requireGithubBackupRun`,
`githubBackupRunActor`. Einrichten nie per API-Key oder MCP: Das Ziel
bestimmt, wohin Inhalte die Instanz verlassen. AuditLog
`github_backup.create`/`update` (mit `tokenChanged`, ohne Token)/`delete`.

## Oberfläche

`components/github-backup/github-backup-section.tsx` auf der Übersicht eines
Projekts bzw. Topics (Server Actions in
`app/(app)/projekte/github-backup-actions.ts`): Hinweis, dass Inhalte die
Instanz verlassen und es keine Wiederherstellung gibt; Ziel, Branch,
einrichtende Person, letzter Lauf (Commit oder „keine Änderungen“, Fehler,
ausgelassene Dateien); „Jetzt sichern“; für Verwalter „Ziel einrichten/ändern“
mit Anleitung (privates Repo, fein abgestuftes Token nur für dieses Repo,
„Contents: Read and write“) und „Ziel entfernen“. Ohne Ziel sehen nur
Verwalter den Abschnitt. Aktualisiert sich über `LiveRefresh` beim Ereignis
`github.backup`. Hilfe: [Sicherung nach GitHub](../anwender/19-sicherung-nach-github.md).

## MCP

`get_github_backup_status` (lesen) und `backup_to_github` (schreiben,
`openWorldHint`) in `mcp/tools/github-backup.ts` — Ort als `project`, optional
`topic`; Antwort ohne Token. Siehe [mcp.md](mcp.md).

## Tests ohne GitHub

Produktion spricht nur `api.github.com` und `github.com`. Für Tests
(`lib/github-backup/config.ts`), wirksam **nur** mit einer Datenbank auf
`_e2e`/`_test`:

- `GITHUB_BACKUP_TEST_API_URL=http://127.0.0.1:<port>` — Schein-API
  (`scripts/github-fake.mjs`; Besitzer `oeffentlich…` → öffentlich,
  `lesend…` → ohne Schreibrecht, `fehlt…` → 404).
- `GITHUB_BACKUP_TEST_GIT_ROOT=<absoluter Ordner>` — lokale Bare-Repos
  `<ordner>/<besitzer>/<name>.git` statt github.com.

Vitest ersetzt API und Ziel direkt über die Optionen von `runGithubBackup`.

**Tests:** `tests/github-backup/pure.test.ts` (Repo-Angaben, Eingaben,
Schwärzen des Tokens, Prüfung mit Schein-API, Freischaltung der
Test-Ziele, große Dateien), `tests/access/rules.test.ts` (Regeln),
`tests/db/github-backup.db.test.ts` (gegen lokales Bare-Repo: Einrichten mit
Rechten, Entprellen, erster Lauf, unveränderter Lauf, gelöschte Notiz,
abweichender Branch, öffentliches Repo, Rechteverlust, große Dateien, keine
Token-Spuren, Ändern/Entfernen, private Projekte), `tests/db/mcp.db.test.ts`
(Werkzeuge), `e2e/github-sicherung.spec.ts` (Einrichten mit Fehlern, Sichern
in ein Bare-Repo, unveränderter zweiter Lauf, Bearbeiter und Leser,
Entfernen).

**Nicht automatisch geprüft:** ein echter Push zu github.com und die
Bedeutung von `permissions.push` für fein abgestufte Tokens.

Oberfläche: Der Abschnitt steht am Ende der Übersicht als eingeklappte Zeile
(`<details>`, Kurzstand in der Zeile); nur ein fehlgeschlagener Lauf klappt ihn
von selbst auf.

## Archivierte Projekte

Einrichten, Ändern, Entfernen und Auslösen sind gesperrt
(`canConfigureGithubBackup`, wirksame Rolle; `requireGithubBackupConfig`/
`…Run` melden `ArchivedProjectError`). Ein schon eingereihter Lauf endet in
`runGithubBackup` ohne Push und ohne Fehler am Ziel (`skipped`).
