# Einstieg für Entwickler

**Zweck:** Wo man anfängt, wenn man Digital Brain erweitert — mit den drei
häufigsten Aufgaben als Rezept. Grundregeln stehen in
[AGENTS.md](../../AGENTS.md), der Bauplan in
[../architektur.md](../architektur.md).

## Zuerst lesen

1. [AGENTS.md](../../AGENTS.md): Sprache, Rechte nur über `lib/access`,
   `zod` an jeder Grenze, Migrationen nur ergänzen, Doku im selben Commit.
2. [../architektur.md](../architektur.md): Datenmodell, Rechte-Regeln,
   Diagramme der Abläufe.
3. [rechte.md](rechte.md): welche Funktion aus `lib/access` wofür.
4. [tests.md](tests.md): wie Vitest, DB-Tests und E2E laufen.

Lokal starten: README, Abschnitt „Lokal entwickeln“ (Datenbank auf Port
5433, Dev-Login mit `ENABLE_DEV_LOGIN=true`).

### Entwicklungsserver: lädt neu oder antwortet mit 500

- **Seite lädt mehrmals je Sekunde neu** (oft `/login`, #144): Fehler in
  Turbopack ab Next 16.4 ([vercel/next.js#100267](https://github.com/vercel/next.js/issues/100267)).
  Stellt der Server seinen Zwischenspeicher vom vorigen Start wieder her,
  hält er gelegentlich die Einstiegsdatei des Browsers bei jedem Laden für
  geändert und schickt `reloadPage` mit „HMR hash mismatch“. Deshalb ist der
  Zwischenspeicher zwischen zwei Starts abgeschaltet
  (`turbopackFileSystemCacheForDev: false` in `next.config.mjs`); die erste
  Seite nach einem Start braucht dadurch einige Sekunden länger. Die Zeile
  kann weg, sobald der Fehler dort behoben ist. Auf einem Branch ohne die
  Zeile: Server beenden, `.next` löschen, neu starten.
- **Seite lädt rund alle 40 s neu:** Der Browser erreicht die HMR-Verbindung
  (`/_next/hmr`) nicht und lädt nach 12 Fehlversuchen neu.
  Next lehnt sie bei fremder Herkunft ab; erlaubt sind `localhost` und
  `127.0.0.1` (`allowedDevOrigins` in `next.config.mjs`, #144). Bei anderen
  Adressen (etwa der IP im Heimnetz) steht „Blocked cross-origin request“
  im Server-Log: `localhost` verwenden.
- **`.env` bei laufendem Server ändern** geht: Next lädt sie neu („Reload
  env“ im Log). Dabei setzt es die Umgebung auf den Stand des ersten Ladens
  zurück; `lib/next-env.ts` trägt dort nach, was Next beim Start selbst
  gesetzt hat (sonst Fehler 500 auf jeder Seite, #144). Werte, die ein Modul
  schon beim Laden gelesen hat (etwa `PORT`), gelten erst nach einem Neustart,
  ebenso alles im Worker.
- **Jede Seite antwortet mit 500** („ENOENT … `required-server-files.json`“):
  `.next` wurde bei laufendem Server gelöscht. Server neu starten.
- Ein einzelnes Neuladen nach einer Änderung („Fast Refresh … full reload“)
  ist normal.
- Vor einem Neustart auf Verdacht festhalten: Server-Log, Browser-Konsole
  und Netzwerkprotokoll (Dokument erneut mit 200 = Neuladen, 30x = Umleitung)
  sowie die Nachrichten der Verbindung `/_next/hmr` (`reloadPage` nennt den
  Grund; in Playwright `page.on("websocket")` und `framereceived`).

## Wie ein Bereich aufgebaut ist

Jeder Fachbereich folgt demselben Muster (Beispiel Links,
[links.md](links.md)):

| Schicht | Ort | Aufgabe |
|---|---|---|
| Datenmodell | `prisma/schema.prisma` + neue Migration | Tabelle mit `projectId` und optionalem `topicId` |
| Dienst | `lib/<bereich>/service.ts` | Einzige Stelle für Lesen und Schreiben: Rechte über `lib/access`, Eingaben mit `zod`, AuditLog über `lib/audit.ts` in derselben Transaktion, Index und Ereignisse anstoßen |
| Server Actions / Route-Handler | `app/(app)/projekte/…/actions.ts`, `app/api/…` | Nur Formular bzw. Anfrage lesen und den Dienst rufen; ändernde Route-Handler prüfen zuerst die Herkunft ([http.md](http.md)); Formulare dazu mit `ActionForm` (siehe unten) |
| Seiten | `app/(app)/projekte/[projectSlug]/(projekt)/<reiter>/` und `…/topics/[topicSlug]/<reiter>/` | Laden über `loadProjectContent` / `loadTopicContent` (`app/(app)/projekte/[projectSlug]/load.ts`) |
| Komponenten | `components/<bereich>/` | Gemeinsame Seiten für Projekt und Topic |
| Suche | `lib/<bereich>/source.ts` | `SourceProvider` für den Index |
| MCP | `mcp/tools/<gruppe>.ts` | Werkzeuge, die den Dienst nutzen |
| Hilfe | `docs/anwender/NN-thema.md`, `lib/help/links.ts` | Anwender-Doku und Kontextlink |
| Tests | `tests/…`, `tests/db/…db.test.ts`, `e2e/<bereich>.spec.ts` | Logik, Rechte mit Datenbank, Abläufe im Browser |

### Formulare: `ActionForm`

`components/action-form.tsx` verbindet ein Formular mit einer Server Action
(`runAction` aus `lib/action.ts` liefert `ok`/`error`/`message`), zeigt
Fehler und Erfolg und sperrt den Knopf, solange gespeichert wird.
React 19 setzt unkontrollierte Formulare nach **jeder** Form-Action
zurück, auch nach einem Fehler. Deshalb sendet `ActionForm` mit
JavaScript selbst ab (`onSubmit` → `startTransition`); nach einem Fehler
bleiben die Eingaben stehen, nach Erfolg wird nur mit `resetOnSuccess`
(Standard) geleert. `action={formAction}` bleibt trotzdem gesetzt: Ohne
JavaScript schickt der Browser das Formular als gewöhnliches POST an die
Server Action (Next.js rendert die Seite mit dem Ergebnis neu; die
Eingaben stehen dann wieder auf ihren Vorgaben). `confirm` fragt vorher
nach — als Text oder, aus Client-Komponenten, als Funktion der Eingaben
(Beispiel: `components/place-edit-form.tsx`). Bricht die Verbindung ab, steht
die Meldung am Formular statt der Fehlerseite (`guardFormAction`,
`components/connection.ts`). E2E:
`e2e/formulare.spec.ts` (mit und ohne JavaScript).

## Rezept: neue Inhaltsart

Beispiel: eine Inhaltsart „Rezept“, die wie Links je Projekt und Topic
liegt.

1. **Modell:** Tabelle mit `projectId` (Kaskade), `topicId` (optional,
   Kaskade), Autor, Zeitstempeln und `version` (für `baseVersion` bei
   gleichzeitigen Änderungen). Neue Migration mit `npm run db:migrate`;
   veröffentlichte Migrationen nie ändern. Sie muss auf vorhandenen Daten
   durchlaufen.
2. **Dienst** `lib/rezepte/service.ts`: Jede Funktion bekommt den `Actor`
   und prüft zuerst mit `requireContentRole(actor, { projectId, topicId },
   "VIEWER" | "EDITOR")`. Listen filtern **in der Abfrage** mit
   `readableWhere(actor)`, nie nachträglich. Unsichtbares wirft
   `NotFoundError` (404), zu wenig Recht `AccessDeniedError` (403; beide aus `lib/errors.ts`). Jede
   Änderung schreibt einen AuditLog-Eintrag.
3. **Verschieben und Löschen:** Verschieben auch über Projektgrenzen mit
   den Bausteinen aus `lib/content/move.ts` (Ziel prüfen, Zeile sperren,
   Audit von/nach — [projekte-topics.md](projekte-topics.md#verschieben)),
   `EDITOR` an Ursprung und Ziel; hängen weitere Tabellen mit eigenem
   `projectId`/`topicId` am Inhalt, in derselben Transaktion nachziehen.
   Löschen ist Inhaltsbearbeitung (`EDITOR`).
4. **Seiten und Reiter:** Seiten unter beiden Layouts anlegen und den
   Reiter in `app/(app)/projekte/[projectSlug]/(projekt)/layout.tsx` und
   `…/topics/[topicSlug]/layout.tsx` eintragen.
5. **Suche:** `SourceProvider` (Rezept unten) und bei jeder Änderung
   `requestIndex`, beim Löschen `removeIndex(…, tx)`, beim Verschieben
   `moveIndex(…)` — in der Transaktion des Dienstes. Für die Quellart
   braucht `ChunkSourceType` im Schema einen neuen Wert (Migration).
6. **Live-Aktualisierung:** nach dem Schreiben `publish(…)` mit
   `projectId`/`topicId` in den Daten; Listen im Browser hören mit
   `useRealtime(type, handler)` bzw. `LiveRefresh`
   ([server-worker-ereignisse.md](server-worker-ereignisse.md); dort auch,
   wie der auslösende Tab nur einmal lädt).
7. **Übersicht:** in `lib/overview/service.ts` (`listRecentChanges`) eine
   weitere Quelle ergänzen, wenn die Inhaltsart unter „Zuletzt geändert“
   erscheinen soll.
8. **Verweise:** Sollen Notizen darauf verweisen können, braucht
   `lib/content/reference-parse.ts` einen neuen Typ und `NoteReference`
   einen neuen `targetType` ([verweise.md](verweise.md)).
9. **MCP** (Rezept unten), **Hilfe** (`docs/anwender/`), **Komponenten-Doku**
   (`docs/komponenten/rezepte.md` und Zeile in [README.md](README.md)),
   **CHANGELOG.md**.
10. **Tests:** DB-Test mit Eigentümer, Projekt-VIEWER, Topic-Rolle `NONE`,
    reinem Topic-Mitglied und Fremdem; E2E-Spec `e2e/rezepte.spec.ts`.

## Rezept: neues MCP-Werkzeug

Werkzeuge liegen gruppiert in `mcp/tools/` ([mcp.md](mcp.md)).

1. Passt es in eine vorhandene Gruppe (`notes.ts`, `links.ts` …), dort
   mit `server.registerTool("name", { title, description, inputSchema },
   …)` ergänzen. Sonst neue Datei `mcp/tools/<gruppe>.ts`, die ein
   `ToolGroup` (`{ name, register(server, ctx) }`) exportiert, und **eine**
   Zeile in `TOOL_GROUPS` (`mcp/tools/index.ts`).
2. Eingaben als `zod`-Schema; Projekt und Topic als Id oder Kurzname
   (`projectInput`, `topicInput` aus `mcp/tools/common.ts`), aufgelöst über `ctx.places()` bzw.
   `listPlaces(ctx, …)` aus `mcp/tools/types.ts`.
3. Den Rumpf mit `tool(ctx, fn)` aus `mcp/tools/common.ts` umschließen,
   Schreibwerkzeuge nur registrieren, wenn `ctx.allowWrite` gilt (der Key
   hat irgendwo wirksam `EDITOR`), und dann `tool(ctx, fn, { write: true })`.
   Das Recht am Ziel prüft trotzdem der Dienst.
4. Nur Dienste rufen, nie Tabellen direkt — so greifen Rechte, AuditLog
   (Kanal `API_KEY`), Index und Ereignisse.
5. Ändern nur mit `base_version` (Konflikt statt Überschreiben). Löschen und
   Verwaltung gibt es über MCP nicht.
6. Gespeicherte Inhalte in der Antwort in Daten-Markierungen setzen
   (`dataBlock(ctx, …)`), damit der Client sie als Daten erkennt.
7. Test: `tests/db/mcp*.db.test.ts` (Rechte, Lesen/Schreiben, Key ohne
   Recht), bei Bedarf `e2e/mcp.spec.ts`; Werkzeugliste in
   [mcp.md](mcp.md) und in der Anwender-Hilfe
   (`12-ki-assistenten-verbinden.md`) nachziehen.

## Rezept: neue Quellart der Suche

Die Indexierung kennt nur die Registry `lib/rag/sources.ts`
([rag-suche.md](rag-suche.md)).

1. `SourceProvider` implementieren, z. B. `lib/rezepte/source.ts`:
   - `type` (Wert von `ChunkSourceType`) und `label` („Rezept“),
   - `load(id)`: Titel, Ort (`projectId`, `topicId`, `updatedAt`) und
     `document` (Text mit Abschnitten) — oder `{ unsupported: "…" }`, wenn
     es keinen Text gibt (Status „nicht indexierbar“), `null`, wenn die
     Quelle fehlt,
   - `scope(id, db?)`: nur Ort und Änderungszeit (billig, für Rechte),
   - `describe(ids)`: Titel und Link für die Trefferliste,
   - optional `index(id, opts)` für einen eigenen Lauf (wie bei Repos).
2. In `BUILTIN_SOURCES` eintragen.
3. Im Dienst `requestIndex` / `removeIndex` / `moveIndex` aufrufen (siehe
   oben). Der Worker-Job `rag.index` und die Suche brauchen keine Änderung.
4. Filter der Suchseite (`app/(app)/suche/page.tsx`, Quellart) und die
   Liste der durchsuchbaren Arten in der Hilfe (`07-suchen.md`) ergänzen.
5. Test: `tests/db/…` für Laden und Rechtefilter der Treffer.

## Rezept: weitere KI-Funktion

Beispiele: Stufe 2 der KI-Auswertung — Termine/Aufgaben vorschlagen
(`lib/llm/suggest.ts`) und Scans per Bildverständnis lesen
(`lib/llm/vision.ts`, [llm.md](llm.md)). Eine neue Funktion braucht:

1. **Schalter je Ort:** Wert in `LlmFeature` und `LLM_FEATURES`
   (`lib/llm/rules.ts`), Spalte in `LlmAssignment` (Migration, Standard
   aus), Beschriftung in `FEATURE_LABEL`, Häkchen in
   `components/llm/place-llm-fields.tsx`, Feld in `setPlaceLlm`.
2. **Endpunkt holen** nur über `effectiveLlm(place)` + `endpointFor(eff,
   "<funktion>")` — nie einen Endpunkt direkt wählen. Bilder: Fähigkeit in
   `resolveEffective` an `supportsVision` binden; der Client nimmt `images`
   (`LlmRequest`, beide Schnittstellen).
3. **Im Hintergrund:** eigener Job-Typ (Declaration Merging in
   `lib/jobs/types.ts`), Handler in `worker/handlers/llm.ts`; vor dem Aufruf
   `unavailableUntil(endpoint)` prüfen und sonst `JobDeferredError` werfen;
   `tryAcquire`/`release`; nach dem Aufruf `recordUsage`, `markEndpointOk`
   bzw. bei Fehlern der Endpunkt-Ebene `markEndpointFailure` und
   zurückstellen (Muster: `runSummaryJob`). Kürzer: `endpointForJob` und
   `sendForPlace` aus `lib/llm/background.ts` erledigen das samt erneuter
   Ortsprüfung unmittelbar vor dem Senden. Lange Texte begrenzen,
   Ereignisschleife freigeben; je Fassung nur einmal senden (Hash).
4. **Prompt:** Inhalte nur über `dataBlock(boundary(), …)` aus
   `lib/llm/prompts.ts`; strukturierte Ausgabe tolerant lesen und bei
   Unsinn verwerfen (Muster: `summary-parse.ts`). Keine Werkzeuge; Ergebnis
   ist ein **Vorschlag**, den ein Mensch bestätigt (wie die Termine).
5. **Rechte und Audit** wie üblich über `lib/access`; Datenschutzerklärung
   prüfen (`lib/legal/text.ts`), Hilfe (`18-ki-auswertung.md`).
6. **Tests** mit dem Schein-Server `scripts/llm-fake.mjs` (bei Bedarf einen
   Modus ergänzen); Datenschutz-Zusage mit dem Anfrage-Protokoll prüfen.

**Kurzfassung aus anderer Quelle** (z. B. regelbasiert ohne KI): Zeile in
`SourceSummary` mit eigener `origin` schreiben und `requestIndex` rufen —
Anzeige, Suchindex und MCP übernehmen sie; den Vorrang regelt
`preferredSummary` in `lib/llm/summary-index.ts`
([llm.md](llm.md#andockstelle-mehrere-herkünfte-regelbasiert-und-llm)).

## Prüfen vor dem Pull Request

```powershell
npm run typecheck; npm run lint; npm test
npm run test:e2e -- e2e/<bereich>.spec.ts   # eigene Specs
```

Vor einem Release läuft der vollständige E2E-Lauf. Doku, Hilfe,
`CHANGELOG.md` und bei neuen Variablen `stack.env.example`,
`docs/betrieb/variablen.md` gehören in denselben Pull Request.

## Tests

Diese Seite beschreibt nur; ihre Links prüft `tests/doc-links.test.ts`.
