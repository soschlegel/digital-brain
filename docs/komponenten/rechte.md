# Rechte (`lib/access`)

**Zweck:** Einzige Stelle, die Rechte entscheidet. Seiten, Actions, MCP,
Git-HTTP, WebSocket und Suche fragen hier.

**Akteur** (`Actor`, `lib/access/types.ts`): Web-Sitzung
(`{ kind: "session", userId, userRole }`) oder API-Key
(`{ kind: "apiKey", userId, userRole, apiKeyId, scopes }`).

**Regeln** (reine Funktionen, `lib/access/rules.ts`), Rollen
`NONE < VIEWER < EDITOR < MANAGER`:
1. Projekteigentümer: überall `MANAGER`. `ADMIN` ebenso, aber **nur in nicht
   privaten Projekten** (`Project.isPrivate`, Kontextfeld `isPrivate`,
   `isSuperior`). In einem privaten Projekt zählt ein Admin wie jeder
   andere Nutzer: nur Eigentum bzw. eingetragene Projekt-/Topic-Rolle. Weil
   alles über diese Regeln läuft, fallen Seiten, Suche (`readableScope`),
   MCP, Git-HTTP, WebSocket, Export und Übersicht für ihn ohne weitere
   Stelle weg; das Projekt antwortet ihm 404.
2. Topic: Topic-Rolle, falls gesetzt (auch niedriger, auch `NONE`), sonst
   Projekt-Rolle. Damit gilt eine Projekt-Rolle auch in jedem später
   angelegten Topic (Topics anlegen setzt keine Topic-Rollen).
3. Inhalte direkt am Projekt: Projekt-Rolle.
4. Nur Topic-Rechte: Projekt sichtbar (Name), dazu genau diese Topics.
5. API-Key: Minimum aus Nutzerrecht und Scope (`READ`→`VIEWER`,
   `WRITE`→`EDITOR`); Projekt-Scope gilt für alle Topics; ohne Scope kein
   Zugriff. Verwaltung (Mitglieder, Keys, Projekte anlegen/löschen,
   Instanzverwaltung) nur über Web-Sitzung.
   **Enge Ausnahme 5a — Topics anlegen per Key** (`canCreateTopic`,
   `requireTopicCreator`; MCP `create_topic`): nur wenn (a) der Key den
   eigenen Schalter `topicCreate` hat (Standard aus, Migration
   `20261210100000_api_key_topic_create`), (b) der Key am **Projekt** einen
   `WRITE`-Scope hat (Topic-Scopes reichen nicht) und (c) der Nutzer das
   Projekt verwalten darf (MANAGER nach Regel 1 — in privaten Projekten also
   kein Admin ohne Mitgliedschaft). Umbenennen, Löschen, Mitglieder,
   Projekte und Keys bleiben über Keys gesperrt.
6. Transfer-Ablage (persönlich): Web-Sitzung alles mit den eigenen
   Einträgen; API-Key nach seinem Transfer-Recht (`canUseTransfer`,
   `transferAccessOf`; `requireTransferAccess` in `db.ts`): ablegen ab
   `SEND`, lesen nur `READ_SEND`, verlängern/löschen/übernehmen nie.

Festlegungen darüber hinaus:
- Topics anlegen/löschen ist Projektverwaltung (Projekt-`MANAGER`).
  Topic bearbeiten und Topic-Mitglieder verwalten braucht die wirksame
  Topic-Rolle `MANAGER` (ein Projekt-Manager mit Topic-Rolle `NONE` kann das
  Topic also löschen, aber nicht ansehen oder verwalten).
- Projekte anlegen darf jeder angemeldete Nutzer; er wird Eigentümer.
- **Nutzer löschen** (`canDeleteUser`): Admin über Web, nie sich selbst;
  ob die Person noch keine Spuren hat und nicht der letzte aktive Admin
  ist, prüft der Dienst in seiner Transaktion ([benutzerverwaltung.md](benutzerverwaltung.md#nutzer-löschen)).
- Unsichtbares liefert 404 (`NotFoundError`), sichtbar aber zu wenig Recht 403.
- **Privat schalten** (`canSetProjectPrivacy`): nur der Eigentümer über die
  Web-Sitzung, ein und aus — kein Manager, kein Admin, kein API-Key.
- **Private Projekte beaufsichtigen** (`canOverseePrivateProjects`,
  `canDeletePrivateProjectAsAdmin`): Admin über Web darf private Projekte,
  die er nicht ohnehin sieht, nur mit Id, Name, Eigentümer und Anlagedatum
  auflisten und ohne Einblick löschen (Bestätigung durch den Namen im
  Dienst). Ein Eigentümerwechsel oder ein Ändern der E-Mail-Adresse eines
  Nutzers ist in der App nicht vorgesehen; Mitgliedschaften setzen nur
  Projekt-/Topic-Verwalter — so kann sich ein Admin in private Projekte
  nicht hineinschreiben.
- **Grenze:** Der Schutz gilt in der Anwendung, nicht gegen den Betreiber
  des Servers (Datenbank, `DATA_DIR`, Sicherungen) oder eines zugewiesenen
  KI-Endpunkts; es ist keine Verschlüsselung ([sicherheit.md](sicherheit.md)).

**DB-Helfer** (`lib/access/db.ts`):
- `loadProjectContext(actor, projectId)` — Kontext für die Regeln.
- `getProjectRole(actor, projectId)`, `getTopicRole(actor, topicId)` → `MemberRole`.
- `listVisibleProjects(actor)` → `ProjectView[]` (Projekt, sichtbare Topics,
  Rollen, `canManage`).
- `requireProjectView(actor, projectId)`, `requireProjectViewBySlug(actor, slug)`,
  `requireTopicView(actor, projectId, topicSlug)`.
- `requireContentRole(actor, { projectId, topicId? }, min)` — für Inhalte.
- `requireProjectManager(actor, projectId)`, `requireTopicManager(actor, topicId)`.
- `requireMoveTarget(actor, { projectId, topicId })` — Ziel eines
  Verschiebens in ein anderes Projekt: `EDITOR` wie beim Anlegen; jeder
  Fehlschlag (unbekannt, unsichtbar, nur lesbar) → `NotFoundError`, damit
  eine Id nichts über fremde Orte verrät. `listWritablePlaces(actor)` —
  alle Orte mit `EDITOR` (Auswahl „Verschieben“), nach denselben Regeln
  inkl. privater Projekte und Key-Scopes. Verschieben verlangt `EDITOR` am
  Ursprung (wie Löschen) **und** am Ziel ([projekte-topics.md](projekte-topics.md#verschieben)).
- `describeUserAccess(viewer, { userId, userRole })` — Rechte EINES anderen
  Nutzers in allen Projekten (eingetragene und wirksame Rolle samt Herkunft)
  für die Benutzerverwaltung; bewertet mit denselben Regeln, Aufruf nur nach
  Admin-Prüfung im Dienst ([benutzerverwaltung.md](benutzerverwaltung.md)).
  Private Projekte nur, wenn der Handelnde (`viewer`) sie selbst verwalten
  darf (darin nur seine sichtbaren Topics); sonst nur als Zahl
  (`hiddenPrivateCount`). Herkunft „admin“ nie in privaten Projekten.
- `requireProjectPrivacyOwner(actor, projectId)` — Privat-Schalter.
- `listHiddenPrivateProjects(actor)` — private Projekte, die der Admin nicht
  sieht: nur `id`, `name`, `owner` (Name, E-Mail), `createdAt`.
- `requirePrivateProjectAdminDelete(actor, projectId)` — Admin-Löschung;
  nicht private oder unbekannte Projekte → 404.
- `requireExportAccess(actor)` (Regel `canExportContent`) — Export als ZIP
  nur über die Web-Sitzung, nie mit API-Key ([export.md](export.md)).
- Sicherung nach GitHub ([github-sicherung.md](github-sicherung.md)):
  Regeln `canConfigureGithubBackup` (nur Web-Sitzung, `MANAGER` am Ort, in
  privaten Projekten nur der Eigentümer) und `canRunGithubBackup` (ab
  `EDITOR`); Helfer `requireGithubBackupView` (ab `VIEWER`, liefert, was der
  Akteur darf), `requireGithubBackupConfig`, `requireGithubBackupRun` und
  `githubBackupRunActor` — der Worker handelt mit den Rechten der
  einrichtenden Person **zum Zeitpunkt des Laufs**; gesperrt, gelöscht oder
  ohne Verwaltungsrecht → Abbruch.
- `readableScope(actor, { projectId? })` (Listen für Raw-SQL) und
  `readableWhere(actor, { projectId? })` (Prisma-Bedingung für Modelle mit
  `projectId`/`topicId`) — Lesefilter für Listen und Suche.

## Was darf welche Rolle?

Wirksame Rolle am Ort (Projekt ohne Topic bzw. Topic). Die Spalte „Admin“
gilt nur für nicht private Projekte; in privaten hat ein Admin die Rechte
seiner eingetragenen Rolle (oder keine).

| Aktion | `VIEWER` | `EDITOR` | `MANAGER` | Admin |
|---|---|---|---|---|
| Inhalte sehen, suchen, herunterladen, Git clone/fetch | ja | ja | ja | ja |
| Projekt/Topic als ZIP exportieren (nur Lesbares, nur Web-Sitzung) | ja | ja | ja | ja |
| Notizen, Aufgaben (abhaken), Links, Dateien, Grafiken anlegen, ändern, verschieben, löschen | — | ja | ja | ja |
| Inhalt in ein anderes Projekt verschieben (Bearbeiten am alten **und** am neuen Ort) | — | ja | ja | ja |
| Repos anlegen, pushen | — | ja | ja | ja |
| Sicherung nach GitHub: Stand sehen / „Jetzt sichern“ | ja / — | ja / ja | ja / ja | ja / ja |
| Mitglieder des Ortes verwalten | — | — | ja | ja |
| Sicherung nach GitHub einrichten, ändern, entfernen (nur Web-Sitzung; privat: nur Eigentümer) | — | — | ja | ja |
| KI-Auswertung des Ortes einstellen (allgemein wählbare Endpunkte; [llm.md](llm.md)) | — | — | ja | ja (jeder eingeschaltete Endpunkt) |
| Automatische Kurzfassung löschen / neu erzeugen | — | ja | ja | ja |
| Topic bearbeiten | — | — | ja (Topic-Rolle) | ja |
| Topics anlegen/löschen, Projekt bearbeiten/löschen | — | — | ja (Projekt-Rolle) | ja |
| Nutzer einladen, sperren, MFA-Pflicht, Instanz-Einstellungen, Rechte je Nutzer (Benutzerverwaltung), KI-Endpunkte | — | — | — | ja |
| Projekt privat schalten / wieder öffnen | — | — | nur Eigentümer | — |
| Privates Projekt ohne Einblick sehen (Name, Eigentümer, Datum) und löschen | — | — | — | ja (auch privat) |

Über einen API-Key gilt höchstens `READ` → `VIEWER` bzw. `WRITE` →
`EDITOR`, und nie die Zeilen ab „Mitglieder“. „Jetzt sichern“ geht per
MCP (`backup_to_github`) mit wirksamem `EDITOR`.

## Wo geprüft wird

| Eingang | Akteur entsteht in | Prüfung |
|---|---|---|
| Seiten, Layouts | `requirePageActor` (`lib/auth/session.ts`: Sitzung in der Datenbank, Sperre, MFA) | `loadProjectContent`/`loadTopicContent`, `require…`-Helfer |
| Server Actions | wie Seiten | in den Diensten (`lib/<bereich>/service.ts`) |
| Route-Handler `/api/…` | Sitzung bzw. API-Key | in den Diensten bzw. `require…`-Helfern |
| MCP `/api/mcp` | `actorFromApiKey` je Anfrage | Werkzeugliste nach wirksamem `EDITOR`, Ziel in den Diensten |
| Git `/git/…` | Basic-Auth mit API-Key | Lesen ab `VIEWER`, Push ab `EDITOR` ([git.md](git.md)) |
| WebSocket `/api/ws` | Sitzungs-Cookie (volle Sitzung inkl. MFA) | Ereignisse nur an Verbindungen mit Leserecht ([server-worker-ereignisse.md](server-worker-ereignisse.md)) |
| Suche | Sitzung bzw. API-Key | `readableScope` direkt im SQL beider Abfragen ([rag-suche.md](rag-suche.md)) |

Wirkung sofort: Rollen und Scopes werden bei jeder Anfrage neu gelesen; es
gibt keinen Zwischenspeicher über eine Anfrage hinaus.

## Abhängigkeiten

Datenbank (`ProjectMember`, `TopicMember`, `ApiKeyScope`), `lib/auth`
(Akteur), `lib/errors.ts` (`NotFoundError` → 404, `AccessDeniedError` →
403). Alle Fachbereiche hängen hiervon ab, nicht umgekehrt.

**Tests:** `tests/access/rules.test.ts` (alle Regeln und Grenzfälle),
`tests/db/access.db.test.ts` (Vererbung auf neue Topics zusätzlich in
`tests/db/user-assignments.db.test.ts`), `tests/db/private-projects.db.test.ts`
(private Projekte: Listen, Lesefilter, Suche, Admin-Liste, Löschen,
Benutzerverwaltung, KI-Endpunkt), `e2e/access.spec.ts`,
`e2e/private-projekte.spec.ts`; Verschieben über Projektgrenzen (Ursprung,
Ziel, Viewer, privat, Key-Scopes) `tests/db/move-cross.db.test.ts`.
