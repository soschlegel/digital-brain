# Rechte (`lib/access`)

**Zweck:** Einzige Stelle, die Rechte entscheidet. Seiten, Actions, MCP,
Git-HTTP, WebSocket und Suche fragen hier.

**Akteur** (`Actor`, `lib/access/types.ts`): Web-Sitzung
(`{ kind: "session", userId, userRole }`) oder API-Key
(`{ kind: "apiKey", userId, userRole, apiKeyId, scopes }`).

**Regeln** (reine Funktionen, `lib/access/rules.ts`), Rollen
`NONE < VIEWER < EDITOR < MANAGER`:
1. `ADMIN` und Projekteigentümer: überall `MANAGER`.
2. Topic: Topic-Rolle, falls gesetzt (auch niedriger, auch `NONE`), sonst
   Projekt-Rolle. Damit gilt eine Projekt-Rolle auch in jedem später
   angelegten Topic (Topics anlegen setzt keine Topic-Rollen).
3. Inhalte direkt am Projekt: Projekt-Rolle.
4. Nur Topic-Rechte: Projekt sichtbar (Name), dazu genau diese Topics.
5. API-Key: Minimum aus Nutzerrecht und Scope (`READ`→`VIEWER`,
   `WRITE`→`EDITOR`); Projekt-Scope gilt für alle Topics; ohne Scope kein
   Zugriff. Verwaltung (Mitglieder, Keys, Projekte anlegen/löschen,
   Instanzverwaltung) nur über Web-Sitzung.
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
- Unsichtbares liefert 404 (`NotFoundError`), sichtbar aber zu wenig Recht 403.

**DB-Helfer** (`lib/access/db.ts`):
- `loadProjectContext(actor, projectId)` — Kontext für die Regeln.
- `getProjectRole(actor, projectId)`, `getTopicRole(actor, topicId)` → `MemberRole`.
- `listVisibleProjects(actor)` → `ProjectView[]` (Projekt, sichtbare Topics,
  Rollen, `canManage`).
- `requireProjectView(actor, projectId)`, `requireProjectViewBySlug(actor, slug)`,
  `requireTopicView(actor, projectId, topicSlug)`.
- `requireContentRole(actor, { projectId, topicId? }, min)` — für Inhalte.
- `requireProjectManager(actor, projectId)`, `requireTopicManager(actor, topicId)`.
- `describeUserAccess({ userId, userRole })` — Rechte EINES anderen Nutzers in
  allen Projekten (eingetragene und wirksame Rolle samt Herkunft) für die
  Benutzerverwaltung; bewertet mit denselben Regeln, Aufruf nur nach
  Admin-Prüfung im Dienst ([benutzerverwaltung.md](benutzerverwaltung.md)).
- `requireExportAccess(actor)` (Regel `canExportContent`) — Export als ZIP
  nur über die Web-Sitzung, nie mit API-Key ([export.md](export.md)).
- `readableScope(actor, { projectId? })` (Listen für Raw-SQL) und
  `readableWhere(actor, { projectId? })` (Prisma-Bedingung für Modelle mit
  `projectId`/`topicId`) — Lesefilter für Listen und Suche.

## Was darf welche Rolle?

Wirksame Rolle am Ort (Projekt ohne Topic bzw. Topic):

| Aktion | `VIEWER` | `EDITOR` | `MANAGER` | Admin |
|---|---|---|---|---|
| Inhalte sehen, suchen, herunterladen, Git clone/fetch | ja | ja | ja | ja |
| Projekt/Topic als ZIP exportieren (nur Lesbares, nur Web-Sitzung) | ja | ja | ja | ja |
| Notizen, Aufgaben (abhaken), Links, Dateien, Grafiken anlegen, ändern, verschieben, löschen | — | ja | ja | ja |
| Repos anlegen, pushen | — | ja | ja | ja |
| Mitglieder des Ortes verwalten | — | — | ja | ja |
| KI-Auswertung des Ortes einstellen (allgemein wählbare Endpunkte; [llm.md](llm.md)) | — | — | ja | ja (jeder eingeschaltete Endpunkt) |
| Automatische Kurzfassung löschen / neu erzeugen | — | ja | ja | ja |
| Topic bearbeiten | — | — | ja (Topic-Rolle) | ja |
| Topics anlegen/löschen, Projekt bearbeiten/löschen | — | — | ja (Projekt-Rolle) | ja |
| Nutzer einladen, sperren, MFA-Pflicht, Instanz-Einstellungen, Rechte je Nutzer (Benutzerverwaltung), KI-Endpunkte | — | — | — | ja |

Über einen API-Key gilt höchstens `READ` → `VIEWER` bzw. `WRITE` →
`EDITOR`, und nie die Zeilen ab „Mitglieder“.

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
`tests/db/user-assignments.db.test.ts`), `e2e/access.spec.ts`.
