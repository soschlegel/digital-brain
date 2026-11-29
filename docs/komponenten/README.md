# Komponenten

Je Bereich eine kurze Beschreibung (Zweck, Verhalten, Regeln, Rechte,
Abhängigkeiten, Tests). Nach jeder Änderung im selben Commit fortschreiben.

| Bereich | Datei | Stand |
|---|---|---|
| Übersicht (Startseite) | [uebersicht.md](uebersicht.md) | fertig |
| Anmeldung | [anmeldung.md](anmeldung.md) | fertig |
| MFA (TOTP) | [mfa.md](mfa.md) | fertig |
| Rechte | [rechte.md](rechte.md) | fertig |
| API-Keys | [api-keys.md](api-keys.md) | fertig |
| Projekte und Topics | [projekte-topics.md](projekte-topics.md) | fertig |
| Server, Worker, Ereignisse, Echtzeit | [server-worker-ereignisse.md](server-worker-ereignisse.md) | fertig (WebSocket `/api/ws`) |
| Transfer | [transfer.md](transfer.md) | fertig |
| Betrieb | [betrieb.md](betrieb.md) | fertig |
| Sicherheits-Kopfzeilen (CSP) | [sicherheit.md](sicherheit.md) | fertig |
| Tests | [tests.md](tests.md) | fertig |
| Notizen | [notizen.md](notizen.md) | fertig |
| Verweise aus Notizen („Verwendet in“) | [verweise.md](verweise.md) | fertig |
| Aufgaben (Checkboxen in Notizen) | [aufgaben.md](aufgaben.md) | fertig |
| Termine und Kalender (Zeit-Erkennung, Google Kalender) | [kalender.md](kalender.md) | fertig (direktes Eintragen ohne echtes Google-Konto nur gegen Schein-Server geprüft) |
| Links (gesammelte Adressen) | [links.md](links.md) | fertig (Zielseiten auswerten: nur vorbereitet) |
| Dateien | [dateien.md](dateien.md) | fertig |
| RAG und Suche | [rag-suche.md](rag-suche.md) | fertig (Notizen, Dateien, Grafiken, Repos, Links) |
| Grafiken (Mermaid, Excalidraw) | [grafiken.md](grafiken.md) | fertig |
| Git (Repos, Spiegel) | [git.md](git.md) | fertig |
| MCP (KI-Assistenten) | [mcp.md](mcp.md) | fertig |
| Mobil und installierbare App (PWA, Teilen-Ziel) | [mobil-pwa.md](mobil-pwa.md) | fertig |
| Anwender-Hilfe, Kontextlinks und „Was ist neu?“ | [hilfe.md](hilfe.md) | fertig |

## Andockstellen für die Fachbereiche

Die Fachbereiche ersetzen vor allem Dateien in **ihren** Ordnern; gemeinsame
Dateien (Navigation, Schema, server.ts) sind schon vorbereitet.

| Bereich | Seiten (Platzhalter) | Andockstellen |
|---|---|---|
| Notizen/Dateien | fertig ([notizen.md](notizen.md), [dateien.md](dateien.md)) | Dienste `lib/content/notes.ts`, `lib/content/files.ts` (`createFile` nimmt Buffer/Stream — für MCP und Transfer-Übernahme) |
| Links | fertig ([links.md](links.md)) | Dienste `lib/bookmarks/service.ts` (für MCP, Übersicht, Teilen-Ziel); Zielseiten auswerten: Job-Typ `bookmark.fetch` in `lib/bookmarks/fetch.ts` (noch ohne Handler) |
| Grafiken | fertig ([grafiken.md](grafiken.md)) | Dienste in `lib/diagrams/service.ts` (für MCP); Suche über `diagramIndexText` und `afterDiagramChange` |
| Repos/Git | fertig ([git.md](git.md)) | Dienste `lib/git/service.ts` (Sammelexport `@/lib/git`) — Signaturen für MCP in git.md |
| RAG/Suche | fertig ([rag-suche.md](rag-suche.md)) | Neue Quellart: `SourceProvider` in `lib/rag/sources.ts` (`BUILTIN_SOURCES`), dazu `requestIndex`/`removeIndex`/`moveIndex` aus `lib/rag/indexing.ts`; Suche: `search(actor, …)` |
| Transfer/Echtzeit | fertig ([transfer.md](transfer.md), [server-worker-ereignisse.md](server-worker-ereignisse.md)) | Dienste `lib/drops/service.ts` (für MCP: `createTextDrop`, `createFileDrop`, `listDrops`, `readDropContent`); Ereignisse an den Browser: `publish(…)` mit `projectId`/`topicId` bzw. `userId` in den Daten, im Browser `useRealtime(type, handler)` |
| MCP | fertig ([mcp.md](mcp.md)) | Neue Werkzeuggruppe: Datei `mcp/tools/<gruppe>.ts` (`ToolGroup`) + eine Zeile in `TOOL_GROUPS` |

Laden mit Rechteprüfung für Fachseiten: `loadProjectContent(slug)` bzw.
`loadTopicContent(slug, topicSlug)` aus `app/(app)/projekte/[projectSlug]/load.ts`.
