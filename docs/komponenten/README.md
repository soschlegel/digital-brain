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
| Grafiken (Mermaid, Excalidraw) | [grafiken.md](grafiken.md) | fertig |
| Inhalte, RAG, Git, Transfer, MCP | — | Platzhalter, folgen |

## Andockstellen für die Fachbereiche

Die Fachbereiche ersetzen vor allem Dateien in **ihren** Ordnern; gemeinsame
Dateien (Navigation, Schema, server.ts) sind schon vorbereitet.

| Bereich | Seiten (Platzhalter) | Andockstellen |
|---|---|---|
| Notizen/Dateien | `app/(app)/projekte/[projectSlug]/(projekt)/{notizen,dateien}/page.tsx`, `…/topics/[topicSlug]/{notizen,dateien}/page.tsx` | `lib/content/`, `worker/handlers/content.ts`, `lib/data-dir.ts` |
| Grafiken (fertig) | — | Für RAG: `diagramIndexText` und `afterDiagramChange` (`lib/diagrams/`); für MCP: Dienste in `lib/diagrams/service.ts` (siehe [grafiken.md](grafiken.md)) |
| Repos/Git | `…/(projekt)/repos/page.tsx`, `…/topics/[topicSlug]/repos/page.tsx` | `lib/git/http.ts` (Smart-HTTP unter `/git/`), `worker/handlers/git.ts` |
| RAG/Suche | `app/(app)/suche/page.tsx` | `lib/rag/transformers-env.ts`, `worker/handlers/rag.ts`, `readableScope`/`readableWhere` aus `lib/access` |
| Transfer | `app/(app)/transfer/page.tsx` | `lib/realtime/upgrade.ts` (`/api/ws`), `lib/realtime/events.ts`, `worker/handlers/drops.ts` |
| MCP | — | `app/api/mcp/route.ts`, `bearerToken` + `actorFromApiKey` |

Laden mit Rechteprüfung für Fachseiten: `loadProjectContent(slug)` bzw.
`loadTopicContent(slug, topicSlug)` aus `app/(app)/projekte/[projectSlug]/load.ts`.
