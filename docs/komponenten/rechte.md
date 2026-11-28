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
   Projekt-Rolle.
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
- `readableScope(actor, { projectId? })` (Listen für Raw-SQL) und
  `readableWhere(actor, { projectId? })` (Prisma-Bedingung für Modelle mit
  `projectId`/`topicId`) — Lesefilter für Listen und Suche.

**Tests:** `tests/access/rules.test.ts` (alle Regeln und Grenzfälle),
`tests/db/access.db.test.ts`, `e2e/access.spec.ts`.
