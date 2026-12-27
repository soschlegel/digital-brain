# Komponenten

Je Bereich eine kurze Beschreibung (Zweck, Verhalten, Regeln, Rechte,
Abhängigkeiten, Tests). Nach jeder Änderung im selben Commit fortschreiben.
Neu hier? Erst [entwickeln.md](entwickeln.md), dann
[../architektur.md](../architektur.md) mit den Ablaufdiagrammen. Für den
Betrieb: [../betrieb/README.md](../betrieb/README.md); für Anwender:
[../anwender/](../anwender/README.md).

| Bereich | Datei | Stand |
|---|---|---|
| Übersicht (Startseite) | [uebersicht.md](uebersicht.md) | fertig |
| Oberfläche: Seitenleiste, Design-Tokens, Zeilenmuster, Projektfarben, „Neues seit Besuch“ | [oberflaeche.md](oberflaeche.md) | Paket A fertig (Notizen-Ansicht, Projektseite, Einstellungen folgen) |
| Anmeldung | [anmeldung.md](anmeldung.md) | fertig |
| MFA (TOTP) | [mfa.md](mfa.md) | fertig |
| Rechte | [rechte.md](rechte.md) | fertig |
| API-Keys | [api-keys.md](api-keys.md) | fertig |
| Projekte und Topics | [projekte-topics.md](projekte-topics.md) | fertig |
| Verwaltung: Administration und Benutzerverwaltung (Rechte je Nutzer) | [benutzerverwaltung.md](benutzerverwaltung.md) | fertig |
| Server, Worker, Ereignisse, Echtzeit | [server-worker-ereignisse.md](server-worker-ereignisse.md) | fertig (WebSocket `/api/ws`) |
| Transfer | [transfer.md](transfer.md) | fertig |
| Betrieb | [betrieb.md](betrieb.md) | fertig |
| Sicherheits-Kopfzeilen (CSP) | [sicherheit.md](sicherheit.md) | fertig |
| HTTP-Eingänge (Herkunftsprüfung, gemeinsame Helfer der Route-Handler) | [http.md](http.md) | fertig |
| Tests | [tests.md](tests.md) | fertig |
| Datenschutz und Nutzungsbedingungen | [rechtliches.md](rechtliches.md) | fertig |
| Notizen | [notizen.md](notizen.md) | fertig |
| Verweise aus Notizen („Verwendet in“) | [verweise.md](verweise.md) | fertig |
| Aufgaben (Checkboxen in Notizen) | [aufgaben.md](aufgaben.md) | fertig |
| Erinnerungen (Web-Push, „Heute“) | [erinnerungen.md](erinnerungen.md) | fertig (Zustellung durch echte Push-Dienste nur gegen Schein-Dienst geprüft) |
| Termine und Kalender (Zeit-Erkennung, Google Kalender) | [kalender.md](kalender.md) | fertig (direktes Eintragen ohne echtes Google-Konto nur gegen Schein-Server geprüft) |
| Stichworte an Notizen, Links und Dateien (über Projekte hinweg, nur Lesbares sichtbar) | [stichworte.md](stichworte.md) | fertig |
| Wiedervorlage „Später wieder zeigen“ (persönlich, „Wieder da“ auf der Übersicht) | [wiedervorlage.md](wiedervorlage.md) | fertig (Notizen, Links, Dateien) |
| Links (gesammelte Adressen) | [links.md](links.md) | fertig (Zielseiten auswerten: nur vorbereitet) |
| Dateien | [dateien.md](dateien.md) | fertig |
| Öffentliche Teilen-Links (Notiz, Link, Datei, Grafik, Topic ohne Anmeldung; Bedrohungsmodell) | [teilen-links.md](teilen-links.md) | fertig |
| Transkription von Audio und Video (Endpunkt oder whisper.cpp auf dem Server, eigene Worker-Bahn) | [transkription.md](transkription.md) | fertig (Endpunkt nur gegen Schein-Server, whisper.cpp einmal von Hand im Image geprüft) |
| Posteingang (E-Mail per IMAP als Notiz übernehmen) | [posteingang.md](posteingang.md) | fertig (nur gegen Schein-IMAP-Server geprüft) |
| RAG und Suche | [rag-suche.md](rag-suche.md) | fertig (Notizen, Dateien, Grafiken, Repos, Links) |
| Ähnliches (fast Doppeltes beim Öffnen und nach dem Sichern) | [aehnliches.md](aehnliches.md) | fertig (kein persönlicher Schalter) |
| Grafiken (Mermaid, Excalidraw) | [grafiken.md](grafiken.md) | fertig |
| Git (Repos, Spiegel) | [git.md](git.md) | fertig |
| Export als ZIP (Projekt, Topic) | [export.md](export.md) | fertig |
| Sicherung nach GitHub (privates Repo, Knopf und MCP) | [github-sicherung.md](github-sicherung.md) | fertig (Push zu github.com nur gegen lokale Bare-Repos und Schein-API geprüft) |
| MCP (KI-Assistenten) | [mcp.md](mcp.md) | fertig |
| KI-Auswertung mit eigenen LLM-Endpunkten (Antworten, Kurzfassungen) | [llm.md](llm.md) | Stufe 1 fertig (nur gegen Schein-Server geprüft) |
| Erstauswertung ohne KI (Kurzauszug, Eckdaten, Termine, Beträge) und Texterkennung; Rechen-Threads im Worker | [erstauswertung.md](erstauswertung.md) | fertig (Tesseract/pdftoppm nur mit Schein-Programmen geprüft) |
| Mobil und installierbare App (PWA, Teilen-Ziel) | [mobil-pwa.md](mobil-pwa.md) | fertig |
| Schnelleingang (fester Eingang, Teilen ohne Rückfrage, Diktieren) | [schnelleingang.md](schnelleingang.md) | fertig (Teilen-Kopfzeile und Diktieren auf Android nur auf echtem Gerät prüfbar) |
| Anwender-Hilfe, Kontextlinks und „Was ist neu?“, Screenshots | [hilfe.md](hilfe.md) | fertig |
| Einstieg für Entwickler (neue Inhaltsart, MCP-Werkzeug, Quellart) | [entwickeln.md](entwickeln.md) | Anleitung |
| Skills für den Paket-Ablauf der KI-Agenten (einrichten, prüfen, ansehen, abschließen) | [agenten-skills.md](agenten-skills.md) | fertig |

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
