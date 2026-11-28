# Komponenten

Je Bereich eine kurze Beschreibung (Zweck, Verhalten, Regeln, Rechte,
Abhängigkeiten, Tests). Nach jeder Änderung im selben Commit fortschreiben.

| Bereich | Datei | Stand |
|---|---|---|
| Anmeldung | [anmeldung.md](anmeldung.md) | fertig |
| MFA (TOTP) | [mfa.md](mfa.md) | fertig |
| Rechte | [rechte.md](rechte.md) | fertig |
| API-Keys | [api-keys.md](api-keys.md) | fertig |
| Projekte und Topics | [projekte-topics.md](projekte-topics.md) | fertig |
| Server, Worker, Ereignisse | [server-worker-ereignisse.md](server-worker-ereignisse.md) | Gerüst mit Andockstellen |
| Betrieb | [betrieb.md](betrieb.md) | fertig |
| Tests | [tests.md](tests.md) | fertig |
| Notizen | [notizen.md](notizen.md) | fertig |
| Dateien | [dateien.md](dateien.md) | fertig |
| RAG und Suche | [rag-suche.md](rag-suche.md) | fertig (Notizen, Dateien, Grafiken, Repos) |
| Grafiken (Mermaid, Excalidraw) | [grafiken.md](grafiken.md) | fertig |
| Git (Repos, Spiegel) | [git.md](git.md) | fertig |
| MCP (KI-Assistenten) | [mcp.md](mcp.md) | fertig |
| Transfer | — | Platzhalter, folgt |

## Andockstellen für die Fachbereiche

Die Fachbereiche ersetzen vor allem Dateien in **ihren** Ordnern; gemeinsame
Dateien (Navigation, Schema, server.ts) sind schon vorbereitet.

| Bereich | Seiten (Platzhalter) | Andockstellen |
|---|---|---|
| Notizen/Dateien | fertig ([notizen.md](notizen.md), [dateien.md](dateien.md)) | Dienste `lib/content/notes.ts`, `lib/content/files.ts` (`createFile` nimmt Buffer/Stream — für MCP und Transfer-Übernahme) |
| Grafiken | fertig ([grafiken.md](grafiken.md)) | Dienste in `lib/diagrams/service.ts` (für MCP); Suche über `diagramIndexText` und `afterDiagramChange` |
| Repos/Git | fertig ([git.md](git.md)) | Dienste `lib/git/service.ts` (Sammelexport `@/lib/git`) — Signaturen für MCP in git.md |
| RAG/Suche | fertig ([rag-suche.md](rag-suche.md)) | Neue Quellart: `SourceProvider` in `lib/rag/sources.ts` (`BUILTIN_SOURCES`), dazu `requestIndex`/`removeIndex`/`moveIndex` aus `lib/rag/indexing.ts`; Suche: `search(actor, …)` |
| Transfer | `app/(app)/transfer/page.tsx` | `lib/realtime/upgrade.ts` (`/api/ws`), `lib/realtime/events.ts`, `worker/handlers/drops.ts` |
| MCP | fertig ([mcp.md](mcp.md)) | Neue Werkzeuggruppe: Datei `mcp/tools/<gruppe>.ts` (`ToolGroup`) + eine Zeile in `TOOL_GROUPS` |

Laden mit Rechteprüfung für Fachseiten: `loadProjectContent(slug)` bzw.
`loadTopicContent(slug, topicSlug)` aus `app/(app)/projekte/[projectSlug]/load.ts`.
