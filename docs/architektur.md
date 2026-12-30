# Architektur — Digital Brain

Verbindlicher Bauplan. Code bleibt die Wahrheit: weicht er ab, wird dieses
Dokument im selben Commit berichtigt.

## Zweck

Persönliche Wissensablage mit semantischer Suche (RAG) für KI-Assistenten
über MCP und für Menschen über eine Web-Oberfläche. Selbst gehostet als
Docker-Stack (Portainer), Quellcode öffentlich auf GitHub.

## Entscheidungen des Eigentümers

| Thema | Entscheidung |
|---|---|
| Struktur | Projekt → Topics (eine Ebene). Inhalte hängen am Projekt oder an einem Topic. |
| Anmeldung | GitHub und Google (Auth.js). Nur eingeladene Nutzer; erster Admin aus `INITIAL_ADMIN_EMAIL`. |
| MFA | TOTP in der App nach der OAuth-Anmeldung (Authenticator-App, QR-Code, Wiederherstellungscodes). Freiwillig pro Nutzer; Admin kann es für alle zur Pflicht machen und einzelne zurücksetzen. Gilt nicht für API-Keys. |
| RAG | Retrieval (semantisch + Volltext) bleibt die Grundlage und funktioniert immer ohne LLM. Über MCP formuliert weiterhin der KI-Client. |
| KI-Auswertung | **Geändert (Issue #57):** früher „kein LLM in der App“. Jetzt darf die App eigene LLM-Endpunkte nutzen, die ein Admin einrichtet (OpenAI-kompatibel, z. B. Ollama/LM Studio im Heimnetz, oder Anthropic). Standard „keine KI“; je Projekt/Topic ausdrücklich zuweisen (Topic erbt, auch „keins“). Inhalte eines Ortes gehen nur an den dort wirksamen Endpunkt. Stufe 1: Antworten in der Suche (nur auf Wunsch) und Kurzfassung/Stichworte im Hintergrund. Nichts hängt vom LLM ab; das Modell bekommt keine Werkzeuge. |
| Embeddings | Lokal im Container (`multilingual-e5-small`, 384 Dimensionen), Vektoren in Postgres/pgvector. |
| Source-Code | Echte Git-Repos in der App (clone/push per HTTPS + API-Key oder Zugriffstoken nur für dieses Repo) **und** Spiegel externer Repos (read-only). |
| Grafiken | Mermaid (Text, KI-tauglich) und Excalidraw (freies Zeichnen), beide versioniert. |
| Transfer | Drag & Drop von Dateien/Texten, sofort auf den anderen Geräten sichtbar (WebSocket, kein P2P). |
| Rechte | Pro Topic vergebbar; API-Keys pro Person, eingeschränkt auf Projekte/Topics. |
| Private Projekte | Der Eigentümer kann ein Projekt privat schalten. Dann sieht selbst ein Admin nur, DASS es das Projekt gibt (Name, Eigentümer, Anlagedatum), und kann es nach Bestätigung durch den Projektnamen löschen — alle Inhalte bleiben ihm verborgen, außer er ist ausdrücklich Mitglied. Schutz in der Anwendung, keine Verschlüsselung (Betreiber von Server und zugewiesenen KI-Endpunkten bleiben außen vor). |
| Ablauf | Feature-Branch + Pull Request; `main` ist Produktion. |
| Aufgaben | Checkbox-Zeilen `- [ ] …` in Notizen; die Notiz bleibt die Wahrheit über die Aufgabe, die App führt nur einen Index. Anmerkungen zu einer Aufgabe liegen daneben in einer eigenen Tabelle (nicht als Text in der Notiz) und überleben das Verschwinden der Zeile, ebenso Verknüpfungen mit Projekten und Topics (Rückverweis am Ziel; unlesbare Ziele nur als „nicht freigegeben“). Fälligkeit nur aus einem markierten Datum der Zeile (`@27.12.`, `@morgen`; Entscheidung vom 27.12.2026, Issue #154), unmarkierte Daten nur als Vorschlag; Zuständigkeit per `@Name` (heißt ein Mitglied wie ein Tag oder Monat, gewinnt das Mitglied), Ansicht je Projekt/Topic und auf der Übersicht, MCP. |
| Erinnerungen | An fällige Aufgaben per Web-Push der installierten App (je Gerät selbst eingeschaltet, Inhalt abschaltbar) und als Zusammenfassung „Heute“ in der App. Keine E-Mail. VAPID-Schlüssel erzeugt die App selbst. |
| Sicherung nach GitHub | Je Projekt/Topic optional eine Kopie in ein **privates** GitHub-Repo (Issue #69): Inhalt wie der Export, nur in eine Richtung, auf Knopfdruck oder per MCP, kein Zeitplan. Einrichten nur Verwalter über die Web-Sitzung; vor jedem Push Prüfung „privat“. Ersetzt nicht die Sicherung der Instanz. |
| Posteingang | E-Mails per IMAP mit (App-)Passwort, je Nutzer bis zu 5 Postfächer, **nur lesend**; je Postfach bis zu 10 Ordner bzw. Gmail-Labels (auch mit Unterordnern) wählbar; nichts wird automatisch übernommen. Vom Admin einzuschalten (Standard aus); kein MCP. |
| Öffentliche Teilen-Links | Notizen, gespeicherte Links, Dateien, Grafiken und ganze Topics über `/s/<token>` an Dritte ohne Konto zeigen (Issues #96, #158): nur lesend, immer aktueller Stand, optional Passwort und Ablauf. Ein geteiltes Topic zeigt auch später Hinzugefügtes, nicht aber einzeln Archiviertes. Projekte und Repos sind nicht teilbar. Anlegen darf, wer bearbeiten darf, auch ein ganzes Topic (privat: nur Eigentümer), nie per API-Key/MCP. Instanz-Schalter, Standard aus (aus = unsichtbar, alle Links 404). Eigener Hauptmenüpunkt „Freigaben“: der Ersteller sieht dort seine Adressen samt QR-Code (seit 15.12.2026 verschlüsselt gespeichert). |
| Erstauswertung | Dateien und Links bekommen ohne Sprachmodell immer eine Erstauswertung (Issue #61): Kurzauszug und Stichworte (als „regelbasiert“, KI-Kurzfassung hat Vorrang), Eckdaten, Termine (nur ausdrückliche Daten, Bestätigung wie bei Notizen), Beträge, IBANs. Gescannte PDFs und Fotos liest Tesseract lokal im Image (Deutsch/Englisch, kleine Sprachdaten), abschaltbar in der Administration, Grenzen für Seiten und Laufzeit. Bestand gedrosselt, ohne Neuindizierung. |
| Termine | Regelbasiert erkannt (kein Sprachmodell), eingetragen nur nach Bestätigung. Zwei Wege: vorausgefüllter Google-Link/.ics (ohne Einrichtung) und direkte Google-Anbindung mit Zielkalender je Person und Ort (vom Admin einzuschalten). Kein MCP-Werkzeug schreibt in Kalender. |

## Technik

- **Next.js 16** (App Router, Bundler Turbopack, React 19, TypeScript strict),
  **Tailwind** 3. Seitenschutz und Sicherheits-Kopfzeilen in `proxy.ts`
  (bis Next.js 15 `middleware.ts`).
- **Auth.js v5** (`next-auth`) mit Prisma-Adapter, Datenbank-Sitzungen.
- **Prisma 7 (Treiber-Adapter `pg`) + PostgreSQL 17 mit pgvector** (Image `pgvector/pgvector:pg17`).
- **Eigener Node-Server** (`server.ts`): startet Next und bedient zusätzlich
  WebSocket (`/api/ws`, Paket `ws`) und Git Smart-HTTP (`/git/...`).
- **Worker** (`worker/`, gleiches Image, eigener Dienst): Texte extrahieren,
  zerlegen, einbetten; Repos indexieren und Spiegel abholen; Abgelaufenes
  aufräumen. Warteschlange in Postgres (`FOR UPDATE SKIP LOCKED`).
- **Ereignisse** zwischen Worker, Server und Browsern: Postgres
  `LISTEN/NOTIFY` → WebSocket.
- **Embeddings**: `@huggingface/transformers` (ONNX, CPU). Modell wird beim
  Image-Bau eingebacken (kein Download zur Laufzeit). Der Web-Prozess lädt
  dasselbe Modell bei Bedarf für Suchanfragen.
- **MCP**: `@modelcontextprotocol/sdk`, Streamable HTTP, zustandslos, unter
  `/api/mcp`, Anmeldung per `Authorization: Bearer <API-Key>`.
- **Image**: `node:22-bookworm-slim` (glibc für onnxruntime) mit `git`;
  Server und Worker laufen nicht als root (Entrypoint bereitet als root
  den Datenordner vor und gibt die Rechte ab). Bau über GitHub Actions nach ghcr.io.
- Tests: Vitest (Logik), Playwright (E2E je Bereich, auch im Mobilprofil).
- **PWA**: Web-App-Manifest (`app/manifest.ts`), kleiner Service Worker
  von Hand (nur unveränderliche Build-Dateien, Icons, Offline-Seite; nie
  Seiten oder API-Antworten), Teilen-Ziel `POST /api/teilen`.

Sprache: Oberfläche, Kommentare, Commits und Doku deutsch; Bezeichner im
Code englisch.

## Überblick in Bildern

Die Diagramme zeigen die Abläufe vereinfacht. Maßgeblich sind der Code
und die Beschreibungen unter [komponenten/](komponenten/README.md).

### Komponenten und Prozesse

Zwei Node-Prozesse aus demselben Image (`app` mit `server.ts`, `worker`)
und eine Datenbank. Der Server nimmt alle Anfragen an; WebSocket und
Git-HTTP beantwortet er selbst, alles andere gibt er an Next.js weiter.

```mermaid
flowchart TB
  subgraph Clients
    BR[Browser / PWA]
    AI[KI-Assistent<br/>MCP-Client]
    GC[git-Client]
  end
  subgraph app["Dienst app (server.ts)"]
    UP{Pfad?}
    NX["Next.js<br/>proxy.ts, Seiten, Route-Handler,<br/>Server Actions, /api/mcp"]
    WS["WebSocket-Hub<br/>/api/ws"]
    GH["Git Smart-HTTP<br/>/git/… → git http-backend"]
  end
  subgraph worker["Dienst worker"]
    RUN["Job-Runner<br/>rag.index, git.mirror.sync, Aufräumen, …"]
    SCH[Wiederholungsplanung]
  end
  DB[("Postgres + pgvector<br/>Daten, Jobs, Chunks")]
  FS[("DATA_DIR<br/>files/ repos/ drops/ teilen/")]
  BR --> UP
  AI --> UP
  GC --> UP
  UP -- "/api/ws (Upgrade)" --> WS
  UP -- "/git/" --> GH
  UP -- sonst --> NX
  NX --> DB
  NX --> FS
  GH --> FS
  RUN --> DB
  RUN --> FS
  SCH --> DB
  DB -. "NOTIFY digitalbrain_events" .-> WS
```

### Anfrage mit Rechteprüfung

Jede Anfrage endet bei `lib/access`. Der Proxy prüft nur grob, ob ein
Sitzungs-Cookie da ist; verbindlich prüfen Layout, Seiten, Actions und
Route-Handler.

```mermaid
sequenceDiagram
  participant B as Browser
  participant P as proxy.ts
  participant S as Seite / Action / Route
  participant A as lib/auth (Sitzung, MFA)
  participant R as lib/access
  participant D as Datenbank
  B->>P: GET /projekte/haus-garten/notizen/…
  P->>P: Cookie vorhanden? sonst Weiterleitung zu /login
  P->>S: Anfrage mit CSP-Nonce
  S->>A: requirePageActor()
  A->>D: Sitzung, Sperre, MFA bestätigt?
  A-->>S: Actor (Nutzer, Rolle)
  S->>R: requireContentRole(actor, Ort, VIEWER)
  R->>D: Projekt-/Topic-Rolle laden
  R-->>S: erlaubt oder 404 (unsichtbar) / 403 (zu wenig Recht)
  S->>D: Inhalt laden (Dienst in lib/…)
  S-->>B: HTML mit Nonce
```

### Indexierung und Suche

Jede Änderung an einer Quelle stellt einen Job ein; der Worker baut die
Chunks neu. Löschen und Verschieben ändern die Chunks sofort in derselben
Transaktion, damit der Rechtefilter der Suche immer stimmt.

```mermaid
sequenceDiagram
  participant U as Nutzer / MCP
  participant SV as Dienst (z. B. lib/content/notes.ts)
  participant J as Job-Tabelle
  participant W as Worker
  participant SRC as lib/rag/sources.ts
  participant C as Chunk + IndexStatus
  U->>SV: Notiz speichern
  SV->>J: requestIndex(NOTE, id) → Job rag.index (PENDING)
  W->>J: nächsten Job holen (FOR UPDATE SKIP LOCKED)
  W->>SRC: load(id) → Text, Titel, Ort
  W->>W: zerlegen, einbetten (passage: …, e5-small, 384 Dim.)
  W->>C: Chunks ersetzen, Status INDEXED
  W-->>U: Ereignis rag.indexed (NOTIFY → WebSocket)
  Note over U,C: Suche: query: … einbetten, Vektor- und Volltextsuche<br/>mit Rechtefilter im SQL, Reciprocal Rank Fusion
```

### MCP-Anfrage

Zustandslos: Jede Anfrage prüft Key, Rechte und Grenzen neu und baut einen
eigenen MCP-Server mit genau den erlaubten Werkzeugen.

```mermaid
sequenceDiagram
  participant K as KI-Client
  participant H as /api/mcp (mcp/http.ts)
  participant AK as lib/auth/api-keys
  participant T as Werkzeug (mcp/tools/…)
  participant SV as Dienst + lib/access
  K->>H: POST, Authorization: Bearer dbk_…
  H->>H: Origin erlaubt? Sperre nach Fehlversuchen?
  H->>AK: actorFromApiKey(token)
  AK-->>H: Actor mit Scopes (oder 401)
  H->>H: Anfragegrenze je Key, erreichbare Orte laden
  H->>T: Server mit Werkzeugen (Schreiben nur mit wirksamem EDITOR)
  T->>SV: z. B. createNote(actor, …)
  SV-->>T: Ergebnis (Rechte geprüft, AuditLog Kanal API_KEY)
  T-->>K: Antwort, gespeicherte Inhalte in Daten-Markierungen
```

### Echtzeit

```mermaid
sequenceDiagram
  participant W as Worker oder Server
  participant PG as Postgres
  participant HUB as WebSocket-Hub (app)
  participant AC as lib/access
  participant B as Browser-Tabs
  W->>PG: pg_notify('digitalbrain_events', {type, Kennungen})
  PG-->>HUB: LISTEN (eigene Verbindung)
  alt nutzerbezogen (drop.*)
    HUB->>B: nur an Verbindungen dieses Nutzers
  else inhaltsbezogen (projectId/topicId)
    HUB->>AC: Leserecht je Verbindung?
    HUB->>B: nur an Verbindungen mit Leserecht
  end
  B->>B: Liste neu laden bzw. Hinweis im Editor
```

Die Nutzlast enthält nur Kennungen; was der Browser anzeigt, lädt er
danach selbst über die geprüften Seiten und Routen.

## Verzeichnisse

```
app/            Seiten und Route-Handler (App Router)
components/     UI-Bausteine
lib/            Fachlogik (serverseitig), je Bereich ein Ordner
  auth/         Sitzung, Einladung, API-Key-Prüfung, MFA (TOTP)
  crypto/       secret-box: Geheimnisse verschlüsselt speichern (AES-256-GCM)
  access/       Rechteprüfung (einzige Stelle, die Rechte entscheidet)
  content/      Notizen, Dateien
  http/         Gemeinsame Helfer der Route-Handler: Herkunftsprüfung, Rumpf, Fehlerantworten
  bookmarks/    Links (gesammelte Adressen; Modell Bookmark)
  dates/        Zeit-Erkennung (deutsche Zeitangaben, Zeitzone über Intl)
  tasks/        Aufgaben-Index aus Notizen (Parser, Abgleich, Dienste), Anmerkungen
  reminders/    Erinnerungen: Planung (rein), Lauf, Einstellungen, „Heute“
  push/         Web-Push: erlaubte Push-Dienste, VAPID, Versand, Abos
  calendar/     Terminvorschläge, Google-Link/.ics, Google-Anbindung (google/)
  diagrams/     Mermaid, Excalidraw
  git/          Repos, Smart-HTTP, Spiegel, Anzeige
  rag/          Extraktion, Chunking, Embedding, Suche
  llm/          KI-Endpunkte, Zuweisung je Ort, Client, Antworten, Kurzfassungen
  insights/     Erstauswertung ohne KI (Regeln, Speicherung, Bestand, Anzeige)
  ocr/          Texterkennung (tesseract/pdftoppm als Kindprozesse)
  compute/      Rechen-Threads des Workers (Textauszug, Einbetten; Issue #60)
  realtime/     Ereignisbus (NOTIFY), WebSocket
  drops/        Transfer-Ablage
  share/        Teilen-Ziel: multipart-Leser, kurzlebige Zwischenablage
  shares/       Öffentliche Teilen-Links: Token/Passwort/Cookie, Dienste, enger öffentlicher Lesepfad
  pwa/          Service Worker (Quelltext, ausgeliefert unter /sw.js)
  jobs/         Warteschlange
  projects/     Projekte, Topics, Mitglieder (Dienste)
  export/       Export als ZIP (Plan, sichere Namen, Verweise, Einträge, Archiv als Stream)
  github-backup/ Sicherung nach GitHub (Ziel, Prüfung über die API, Lauf mit git)
  mail/         Posteingang: IMAP (imapflow), Mail zerlegen (mailparser), Ordner, Übernahme als Notiz
  users/        Nutzerverwaltung (Admin)
mcp/            MCP-Server und Werkzeuge
worker/         Worker-Prozess (handlers/<bereich>.ts je Bereich)
server.ts       Eigener HTTP-Server
prisma/         Schema, Migrationen, Seed
docker/         Entrypoint, Hilfsskripte
scripts/        Server-Bündelung (dist/), E2E-Lauf
docs/           Architektur, Betrieb, Komponenten, Anwender-Hilfe (anwender/)
public/         Icons, Offline-Seite, Bilder der Hilfe (hilfe-bilder/)
tests/          Vitest
e2e/            Playwright
e2e-doku/       Screenshots für Doku und Hilfe (eigene Konfiguration)
```

Persistente Daten liegen unter **einem** Pfad `DATA_DIR`:
`files/` (Uploads, nach Inhalts-Hash), `repos/` (Bare-Repos `<id>.git`),
`drops/` (Transfer), `teilen/` (Geteiltes bis zur Bestätigung, höchstens
30 Minuten), `github-sicherung/` (Arbeitsordner der Sicherung nach GitHub,
nur während eines Laufs gefüllt), `texterkennung/` (Seitenbilder während
einer Texterkennung), in Produktion daneben `postgres/`. Statische Dateien
(Icons, Offline-Seite) liegen unter `public/` im Image.

## Datenmodell (Überblick)

- **User** (`role`: `ADMIN` | `USER`), Account, Session, VerificationToken.
  Anmeldung gelingt nur, wenn ein User mit der E-Mail existiert (Einladung
  durch Admin) — sonst Ablehnung ohne Kontoanlage. `status`: `INVITED` |
  `ACTIVE` | `BLOCKED`. MFA: `totpSecretEnc` (secret-box), `totpEnabledAt`,
  `totpLastStep`, `mfaFailedAttempts`, `mfaLockedUntil`, `Session.mfaVerifiedAt`,
  **RecoveryCode**, **InstanceSetting** (Schlüssel → JSON, z. B. `mfa.required`,
  `mcp.connectorUrl`).
- **Project** (`slug`, `name`, `description`, `ownerId`, `isPrivate`),
  **Topic** (`projectId`, `slug`, `name`, `description`, `archivedAt`/`archivedById`:
  einzeln archiviert, Regel 7a).
- **ProjectMember** / **TopicMember** (`userId`, `role`).
- **ApiKey** (`userId`, `name`, `prefix`, `hash` (SHA-256), `expiresAt`,
  `lastUsedAt`, `revokedAt`, `transferAccess`: `NONE` | `SEND` | `READ_SEND`,
  `topicCreate`: darf per MCP Topics anlegen, `repoWrite`: darf per MCP in
  eigene Repos committen, `fileFromUrl`: darf per MCP Dateien von
  öffentlichen Adressen laden, alle Standard aus) mit **ApiKeyScope**
  (`projectId` *oder* `topicId`, `access`: `READ` | `WRITE`).
- **UploadTicket** (`tokenHash` (SHA-256), `apiKeyId`, `userId`, Ziel:
  `projectId`/`topicId`/`folder`/`name` *oder* `fileId` + `baseVersion`,
  `expiresAt` (10 min), `usedAt`): einmalige Upload-Adresse für
  Binärdateien per MCP ([komponenten/mcp.md](komponenten/mcp.md#binärdateien)).
- Inhalte, jeweils mit `projectId` und optionalem `topicId`:
  - Notizen und Links tragen `archivedAt`/`archivedById` (einzeln archiviert, Regel 7b; Migration `20270107100000_teilarchiv`).
  - **Note** (Markdown; `checklist`: Kästchen als Checkliste statt Aufgaben,
    [komponenten/aufgaben.md](komponenten/aufgaben.md#checklisten)) +
    **NoteVersion** (`autosave`: automatische Stände
    des Editors werden zusammengefasst) + **NoteReference** (interne
    Verweise des aktuellen Stands: `noteId` mit Kaskade, `targetType`
    `NOTE|FILE|BOOKMARK|DIAGRAM`, `targetId` ohne Fremdschlüssel — für
    „Verwendet in“; Bestand per Worker-Job, verwaiste Zeilen per Aufräumlauf;
    [komponenten/verweise.md](komponenten/verweise.md))
  - **FileEntry** (Name, Ordnerpfad, MIME, Größe, SHA-256) + **FileVersion**
  - **Diagram** (`kind`: `MERMAID` | `EXCALIDRAW`, Inhalt als Text/JSON,
    optionales Vorschaubild `previewPng`) + **DiagramVersion**
  - **Repo** (`kind`: `HOSTED` | `MIRROR`, `slug`, `remoteUrl`, verschlüsseltes
    Zugriffstoken, `defaultBranch`, `lastPushedAt`, `lastSyncedAt`,
    `lastSyncError`, `syncIntervalMinutes`, `indexedCommit`, `indexRebuildAt`)
  - **Bookmark** — in der Oberfläche „Links“ (`url` normalisiert, nur
    http/https; `title`, `description` als schlichter Text, `version` nur
    für `baseVersion`, Autor, Zeitstempel; **keine** Versionstabelle —
    Änderungen stehen im AuditLog). Abruf der Zielseite (nur wenn ein Admin
    ihn eingeschaltet hat): `fetchState` (`NEVER` | `PENDING` | `FETCHED` |
    `FAILED` | `BLOCKED` | `UNSUPPORTED`), `fetchedAt`, `fetchError`,
    `finalUrl`, `contentType`, `contentTitle`, `contentDescription`,
    `contentText` (fremder Text, begrenzt); `fetchEnabled` ungenutzt
    ([komponenten/links.md](komponenten/links.md#zielseiten-abrufen)).
- **Chunk** (`sourceType`: `NOTE` | `FILE` | `DIAGRAM` | `REPO` | `BOOKMARK`, `sourceId`, `projectId`, `topicId`, Position,
  `content`, `embedding vector(384)`, `tsv tsvector`) — HNSW- und GIN-Index,
  beide als Teilindex (`WHERE … IS NOT NULL`), damit Prisma sie beim Abgleich
  nicht entfernen will; `tsv` füllt ein Trigger mit
  `to_tsvector('simple', content)`. Vektorabfragen brauchen deshalb
  `WHERE embedding IS NOT NULL`.
- **SourceTag** (Stichwort an Notiz, Link oder Datei: `sourceType`,
  `sourceId`, Vergleichsschlüssel `key`, Schreibweise `name`, Ort
  `projectId`/`topicId` wie bei Chunk für den Lesefilter, `fromText` = aus
  „#wort“ im Text erkannt). Keine globale Stichwort-Tabelle: sichtbar ist ein
  Stichwort nur über Zuordnungen an lesbaren Quellen
  ([komponenten/stichworte.md](komponenten/stichworte.md)).
- **Eingang-Vermerk** (kein eigenes Modell): `inboxReviewedAt` und
  `inboxReviewedById` an **Note**, **Bookmark**, **FileEntry** und
  **Diagram** (Migrationen `20270105100000_eingang_gesichtet` und
  `20270110100000_eingang_grafiken`, leer = „neu“). Gilt nur,
  solange der Ort ein Eingang ist (ein Ort, den mindestens eine nicht
  gesperrte Person als Schnelleingang führt, `UserPreference.capture…`);
  Verschieben an einen anderen Ort leert ihn, Löschen nimmt ihn mit. Keine
  Inhaltsversion, `updatedAt` bleibt; nicht im Export
  ([komponenten/schnelleingang.md](komponenten/schnelleingang.md#eingang-durchsehen)).
- **Resurface** (persönliche Wiedervorlage „Später wieder zeigen“: `userId`,
  `sourceType` `NOTE` | `BOOKMARK` | `FILE`, `sourceId`, `showFrom` als Kalendertag,
  `notify`; eindeutig je Person und Quelle). Ohne Ort und ohne Fremdschlüssel
  auf die Quelle — das Leserecht wird bei jedem Lesen an der Quelle geprüft;
  `removeIndex` löscht mit, Reste räumt `maintenance.cleanup` ab
  ([komponenten/wiedervorlage.md](komponenten/wiedervorlage.md)).
- **UserPreference** — persönliche Einstellungen der Oberfläche, eine Zeile
  je Person mit festen Spalten (fehlt = Standard): Farbschema, Navigation,
  Projekt-Reihenfolge, Mail-Verläufe, Schnelleingang (`capture…`) und seit
  Migration `20270106100000_startansicht` `startView` (`alles` Standard |
  `ruhig`, [komponenten/uebersicht.md](komponenten/uebersicht.md#ruhige-startansicht))
  und `similarShown` („Ähnliches anzeigen“, Standard an,
  [komponenten/aehnliches.md](komponenten/aehnliches.md)).
- **IndexStatus** (`sourceType`, `sourceId`, `state`: `PENDING` | `INDEXED`
  | `UNSUPPORTED` | `FAILED`, Meldung, Zahl der Chunks) — Indexstatus je
  Quelle; ohne Fremdschlüssel, `removeIndex` räumt beim Löschen auf.
- **Job** (`type`, `payload`, `status`, Versuche, Fehler, Zeitpunkte).
- **Drop** (`userId`, `kind`: `TEXT` | `FILE`, Text bzw. Dateiname/MIME/
  Größe/Speicherschlüssel, `deviceLabel` (grob, z. B. „Windows · Chrome“),
  `expiresAt`) — persönliche Transfer-Ablage.
- **Task** (abgeleiteter Aufgaben-Index je Notiz: Zeile, Text, erledigt,
  Fälligkeit `dueDate`/`dueTime` aus `@Datum`, sonst Vorschlag
  `suggestDate`/`suggestTime` (`suggestDismissed`), Bezug `dueRef`, `mentions`,
  `assigneeIds`; Ort über die Notiz) + **NoteTaskState** (abgeglichene
  Version je Notiz, Bestand per Worker-Job `tasks.backfill`).
- **TaskRemark** (Anmerkung zu einer Aufgabe: `noteId` mit Kaskade, `taskId`
  eindeutig mit SetNull — verwaist statt gelöscht —, `taskText`, `content`,
  `version`; Ort über die Notiz;
  [komponenten/aufgaben.md](komponenten/aufgaben.md#anmerkungen)) +
  **TaskRemarkReference** (interne Verweise ihres Texts, wie NoteReference;
  `remarkId` mit Kaskade; [komponenten/verweise.md](komponenten/verweise.md)).
- **TaskPlaceLink** (Verknüpfung einer Aufgabe mit einem Projekt oder Topic:
  verankert wie TaskRemark, Ziel `projectId`/`topicId` mit Kaskade, je Aufgabe
  und Ziel eine; [komponenten/aufgaben.md](komponenten/aufgaben.md#verknüpfte-projekte)).
- **PushSubscription** (Web-Push-Abo je Gerät: Adresse beim Push-Dienst,
  Schlüssel `p256dh`/`auth`, grobe Gerätebezeichnung, zuletzt zugestellt),
  **ReminderSettings** (persönliche Einstellungen der Erinnerungen, stumme
  Orte), **ReminderSent** (gesendete Erinnerungen je Person, Anlass und
  Schlüssel — Idempotenz); [komponenten/erinnerungen.md](komponenten/erinnerungen.md).
- **CalendarEntry** (Merker je Notiz und Terminvorschlag: Weg `LINK` |
  `ICS` | `GOOGLE` | `DISMISSED`, wer, wann, Termin, Google-Link).
  **CalendarConnection** (verbundenes Google-Konto je Nutzer, Tokens
  verschlüsselt, Status), **CalendarTarget** (Zielkalender je Nutzer und
  Ort), **CalendarOAuthState** (offener OAuth-Ablauf, 10 Minuten).
- **LlmEndpoint** (Name, Schnittstelle `OPENAI_COMPATIBLE` | `ANTHROPIC`,
  Adresse, Modell, Schlüssel verschlüsselt, Ort `LOCAL` | `EXTERNAL`,
  Grenzen, an/aus, allgemein wählbar, Erreichbarkeit mit Backoff),
  **LlmAssignment** (je Projekt bzw. Topic: Endpunkt oder „keins“, Schalter
  je Funktion; keine Zeile = erben bzw. keine KI), **LlmUsage** (Verbrauch
  je Endpunkt, Tag, Funktion), **SourceSummary** (Kurzfassung und
  Stichworte je Quelle und Herkunft `LLM` | `RULES`, LLM hat Vorrang)
  ([komponenten/llm.md](komponenten/llm.md)).
- **SourceInsight** (Erstauswertung je Datei bzw. Link: Regelstand, Hash,
  Eckdaten, Termine, Beträge, IBANs), **SourceCalendarEntry** (Merker der
  Terminvorschläge an Dateien und Links), **FileOcr** (erkannter Text je
  Datei und Inhalt, Kaskade), `Bookmark.contentMeta` (Eckdaten der
  Zielseite) ([komponenten/erstauswertung.md](komponenten/erstauswertung.md)).
- **GithubBackupTarget** (je Projekt bzw. Topic höchstens eins über
  `placeKey`: Repo-Besitzer und -Name, Branch, Token verschlüsselt,
  einrichtende Person, Status `NEVER` | `OK` | `FAILED`, letzter Lauf mit
  Commit, Fehler und ausgelassenen Dateien;
  [komponenten/github-sicherung.md](komponenten/github-sicherung.md)).
- **MailAccount** (je Nutzer bis zu 5, je Postfach eindeutig: Bezeichnung, Host, Port, Benutzer, Passwort
  verschlüsselt, gewählte Ordner als JSON, Prüfwert des Postfachs, letzter Fehler),
  **MailImport** (Zuordnung „übernommen → Notiz“ nur als Prüfwerte, Kaskade mit
  der Notiz); Mail-Inhalte liegen nie in der Datenbank
  ([komponenten/posteingang.md](komponenten/posteingang.md)).
- **PublicShare** (öffentlicher Teilen-Link: Art `NOTE` | `BOOKMARK` | `FILE` | `DIAGRAM` mit Ziel-Id bzw. `TOPIC`, Ort beim Anlegen, `tokenHash` (SHA-256, eindeutig, für den Abruf), `tokenSealed` (Token verschlüsselt, nur für die Anzeige beim Ersteller, beim Ende geleert), `passwordHash` (scrypt), `expiresAt`, Ersteller, `revokedAt` mit `endReason`, `lastAccessAt`, `accessCount`; [komponenten/teilen-links.md](komponenten/teilen-links.md)).
- **RepoToken** (Zugriffstoken je Repo: Repo, Ersteller, Name, `tokenHash` (SHA-256 — das Token selbst nie), Anzeige-Präfix, Recht `READ`/`WRITE`, `expiresAt` Pflicht, `revokedAt`, `lastUsedAt`; [komponenten/git.md](komponenten/git.md#zugriffstokens)).
- **AuditLog** (wer, was, worauf, über Web, API-Key oder Repo-Zugriffstoken).
  Automatische Stände von Notizen und Grafiken schreiben einen Eintrag fort,
  so wie ihre Version; Einträge älter als `AUDIT_RETENTION_DAYS` (Standard
  365, `0` = nie) löscht der Aufräumlauf
  ([komponenten/betrieb.md](komponenten/betrieb.md#protokoll-auditlog)).

## Rechte

Rollen, aufsteigend: `NONE` < `VIEWER` (lesen) < `EDITOR` (Inhalte
ändern) < `MANAGER` (zusätzlich Mitglieder, Einstellungen, Löschen).

1. Der Eigentümer eines Projekts hat überall `MANAGER`, ebenso `ADMIN`
   (Instanz) — aber nur in **nicht privaten** Projekten. In einem privaten
   Projekt zählt ein Admin wie jeder andere Nutzer (nur Eigentum oder
   eingetragene Rolle); er sieht es nur in der Verwaltung mit Name,
   Eigentümer und Anlagedatum und darf es dort nach Namensbestätigung
   löschen. Privat schalten darf nur der Eigentümer.
2. Für ein Topic gilt die **Topic-Rolle**, falls gesetzt (darf höher oder
   niedriger sein, auch `NONE`), sonst die **Projekt-Rolle**.
3. Für Inhalte direkt am Projekt (ohne Topic) gilt die Projekt-Rolle.
4. Wer nur Topic-Rechte hat, sieht vom Projekt Name und genau diese Topics.
5. **API-Key**: wirksam ist das Minimum aus dem Recht des Nutzers und dem
   Scope des Keys (`READ` → höchstens `VIEWER`, `WRITE` → höchstens
   `EDITOR`). Ein Projekt-Scope gilt für alle Topics des Projekts. Ein Key
   ohne Scope hat keinen Zugriff. Verwaltung (Mitglieder, Keys, Löschen
   von Projekten) ist über API-Keys nie möglich.
6. Festlegungen der Umsetzung: Projekte anlegen darf jeder Nutzer (nur
   über Web, er wird Eigentümer). Topics anlegen/löschen ist
   Projektverwaltung; Topic bearbeiten und Topic-Mitglieder verwalten
   braucht die wirksame Topic-Rolle `MANAGER`. Unsichtbares antwortet 404.
7. Archivierte Projekte (höchstens `VIEWER`), 7a. archivierte Topics
   (dasselbe für alle Inhalte des Topics), 7b. einzeln archivierte Notizen
   und Links (nur dieser Eintrag schreibgeschützt; übergeordnetes Archiv hat
   Vorrang) und 8. öffentliche
   Teilen-Links (anlegen ab `EDITOR`, auch ein ganzes Topic, privat nur
   Eigentümer, nur Web): siehe
   [komponenten/rechte.md](komponenten/rechte.md).

Jede Rechteentscheidung läuft über `lib/access` — Seiten, Route-Handler,
MCP, Git-HTTP und WebSocket fragen dort an, nie direkt die Tabellen. Auch
die Suche filtert dort: Chunks ohne Leserecht erscheinen nie.

Ändernde Anfragen mit Sitzungs-Cookie brauchen zusätzlich den eigenen
`Origin` (eine Regel, begründete Ausnahmen):
[komponenten/http.md](komponenten/http.md).

## Bereiche

### Inhalte und Dateien
Notizen (Markdown mit Vorschau, Verweise auf Notizen/Dateien/Links/Grafiken
über stabile Adressen `/verweis/<art>/<id>` mit „Verwendet in“ am Ziel),
Dateien hochladen (auch Drag & Drop, auch mehrere), PDFs im eigenen
Betrachter (pdf.js, aus dem Image ausgeliefert), Ordner, umbenennen, verschieben, ersetzen (neue Version),
löschen, herunterladen. Dateien liegen inhaltsadressiert auf der Platte;
Pfade werden nie aus Nutzereingaben gebildet. Ändern und Löschen von
Inhalten braucht `EDITOR` (Löschen ist hier keine Verwaltung). Uploads
laufen als Datenstrom (`PUT /api/files`, Limit `MAX_UPLOAD_BYTES`);
ausgeliefert wird inline nur Harmloses (Rasterbilder, PDF, Text als
`text/plain`), sonst als Download. HTML läuft nur auf Knopfdruck in einem
abgeschotteten Rahmen ohne Netz
([komponenten/sicherheit.md](komponenten/sicherheit.md#html-vorschau)). Details:
[komponenten/notizen.md](komponenten/notizen.md),
[komponenten/dateien.md](komponenten/dateien.md).

### Aufgaben
Eine Aufgabe ist eine Zeile `- [ ] …` einer Notiz. Beim Speichern (in der
Transaktion von Anlegen, Speichern, Verschieben) gleicht `lib/tasks` einen
Index ab: stabile Kennung über normalisierten Text und Reihenfolge (ohne
Marker im Text), Fälligkeit aus `@Datum` relativ zur Entstehung der Zeile
(ein Datum ohne `@` nur als Vorschlag),
`@Name` → Mitglieder des Ortes (`lib/access`). Abhaken in Liste und
gelesener Notiz ändert genau die Zeile über den Notiz-Dienst
(`baseVersion`, Konflikt statt falscher Zeile). Reiter „Aufgaben“ nach
„Notizen“, Kachel auf der Übersicht, MCP. Jede Aufgabe hat eine
Detailansicht (`/aufgaben/<id>`) mit einer Anmerkung (`TaskRemark`) und
verknüpften Projekten (`TaskPlaceLink`), die weder Notiztext noch
Notizversion ändern. Details:
[komponenten/aufgaben.md](komponenten/aufgaben.md).

### Erinnerungen
An fällige Aufgaben erinnert die App per **Web-Push** (je Person und Gerät
selbst eingeschaltet, keine E-Mail) und mit dem Bereich **„Heute“** auf der
Übersicht samt Zähler. Der Worker plant alle 5 Minuten je Person (rein in
`lib/reminders/plan.ts`): zugewiesene Aufgaben mit Uhrzeit mit Vorlauf,
morgens EINE Zusammenfassung (heute fällig, neu überfällig; nicht
zugewiesene aus Orten, an denen man mitarbeitet, nur hier), Ruhezeiten,
Bündelung, Europe/Berlin. Rechte zum Zeitpunkt des Sendens über
`lib/access`; jede Erinnerung höchstens einmal (`ReminderSent`). Versand nur
an eine feste Liste von Push-Diensten (SSRF-Schutz), Nutzlast verschlüsselt
(`web-push` für die Kryptografie, eigener Versand per `fetch`); das
VAPID-Schlüsselpaar legt die App selbst an (privater Schlüssel verschlüsselt).
Details: [komponenten/erinnerungen.md](komponenten/erinnerungen.md).

### Termine und Kalender
`lib/dates` erkennt deutsche Zeitangaben regelbasiert in Europe/Berlin
(konservativ: lieber nichts als falsch). Die gelesene Notiz zeigt Vorschläge;
eingetragen wird erst nach Bestätigung im Dialog: vorausgefüllter
Google-Kalender-Link bzw. .ics (ohne Berechtigung, nur Navigation/Download)
oder — wenn ein Admin es eingeschaltet hat und Google eingerichtet ist —
direkt über die Calendar-API in den Zielkalender, den jede Person je Ort aus
ihren Kalendern wählt. Eigener OAuth-Ablauf (PKCE, `state`), getrennt von
der Anmeldung, Refresh-Token verschlüsselt, ausgehend nur feste Google-Hosts.
Details: [komponenten/kalender.md](komponenten/kalender.md),
Einrichtung: [betrieb/zugangsdaten.md](betrieb/zugangsdaten.md#9-google-kalender).

### Links
Gesammelte Web-Adressen je Projekt/Topic (Reiter „Links“ neben „Notizen“):
schnell anlegen (Adresse genügt, Titel sonst aus Host + Pfad), Textfilter,
bearbeiten, verschieben, löschen; doppelte Adresse am Ort wird erkannt und
angeboten. Adressprüfung zentral und streng (`lib/bookmarks/url.ts`: nur
http/https, keine Zugangsdaten). Indexiert werden Titel, Host, Adresse und
Beschreibung. **Zielseiten abrufen** (instanzweiter Schalter, Standard aus):
Der Worker holt die eine gespeicherte Seite (Job `bookmark.fetch`) mit
SSRF-Schutz — nur öffentliche Adressen auf Standard-Ports, jede aufgelöste
Adresse geprüft und für die Verbindung festgenagelt, Weiterleitungen einzeln
geprüft, Zeit- und Größenlimit, nur HTML/Text/PDF, ohne Cookies — und nimmt
ihren Text als Abschnitt „Seiteninhalt“ in den Index. robots.txt wird nicht
ausgewertet (vom Nutzer veranlasster Einzelabruf, kein Crawler). Der Browser
lädt nie etwas von den Zielen. Details:
[komponenten/links.md](komponenten/links.md).

### Stichworte
Stichworte an Notizen, Links und Dateien, über alle Projekte gleich benannt
(Schlüssel ohne Groß-/Kleinschreibung), aber nur über lesbare Quellen
sichtbar — jede Liste und Zählung filtert über `lib/access`. Vergeben per
„+ Stichwort“ oder `#wort` im Text (beim Speichern erkannt), keine neue
Inhaltsversion. Seite `/stichworte/<key>` mit allem dazu, Filter in Suche,
Listen und MCP. Details: [komponenten/stichworte.md](komponenten/stichworte.md).

### Wiedervorlage
„Später wieder zeigen“ an Notizen, Links und Dateien: ein persönlicher Tag je Person
und Eintrag (Schnellwahl oder freie Eingabe wie „ab Februar“). Ab dem Tag
steht der Eintrag auf der eigenen Übersicht unter „Wieder da“, bis man ihn
mit „Gesehen“ wegtut oder „Später“ verschiebt; auf Wunsch einmal als
Mitteilung über den Erinnerungslauf. Keine Aufgabe, kein Termin, nie
überfällig. Leserecht genügt (auch im Archiv), Listen filtern über
`lib/access`. Details: [komponenten/wiedervorlage.md](komponenten/wiedervorlage.md).

### RAG
Extraktion: Text/Markdown/Code direkt, PDF, DOCX. Zerlegen in überlappende
Abschnitte (bei Markdown an Überschriften, bei Code an Zeilen). Suche
hybrid: Vektor (Kosinus) und Volltext, zusammengeführt per Reciprocal Rank
Fusion; Filter nach Projekt/Topic/Quellart. e5-Präfixe (`query:` /
`passage:`) beachten. Jede Änderung an einer Quelle stellt einen Job ein,
der deren Chunks ersetzt; Löschen und Verschieben ändern die Chunks sofort
in derselben Transaktion (Rechtefilter stimmt immer). Quellarten melden
sich über die Registry `lib/rag/sources.ts` an. Rechtefilter direkt im
SQL beider Abfragen. Details: [komponenten/rag-suche.md](komponenten/rag-suche.md).

### Grafiken
Mermaid: Editor mit Live-Vorschau, Export SVG/PNG. Excalidraw: Editor im
Browser (nur clientseitig geladen), speichert explizit und automatisch
(entprellt), Export PNG/SVG; Schriften liefert die App selbst aus (kein
CDN). Jede inhaltliche Speicherung erzeugt eine Version (identischer Inhalt
nicht); ältere lassen sich ansehen und wiederherstellen (= neue Version).
Mermaid-SVG wird nur als `<img>` gezeigt, nie inline. Vorschaubilder für
Excalidraw erzeugt der Browser beim Speichern; der Server prüft sie (nur
PNG, begrenzt) und liefert sie über eine eigene Route aus. Gespeichert wird
über einen Route-Handler (Szenen > 1 MB), nicht über Server Actions.
Löschen von Grafiken ist Inhaltsbearbeitung (`EDITOR`). Indexiert werden
Titel und Mermaid-Quelltext bzw. die Texte einer Excalidraw-Zeichnung
(`diagramIndexText`). Details: `docs/komponenten/grafiken.md`.

### Git
- **Eigene Repos**: Bare-Repo unter `DATA_DIR/repos/<id>.git`. Smart-HTTP
  unter `/git/<projekt>/<repo>.git` über `git http-backend`; Basic-Auth,
  Passwort = API-Key; Lesen braucht `READ` (VIEWER), Push `WRITE` und die
  Rolle `EDITOR`. Nach einem Push: Index-Job.
- **Zugriffstokens** je Repo (`dbr_…`, `RepoToken`): Passwort nur für Git
  an genau diesem Repo, Recht Lesen/Schreiben, Ablauf Pflicht (höchstens ein
  Jahr); wirksam ist das Minimum aus Token-Recht und Rolle der Person, die es
  angelegt hat (eigene Akteur-Art, Regel 9 in `docs/komponenten/rechte.md`).
  Anlegen, Widerrufen und Löschen nur über die Web-Sitzung.
- **Spiegel**: der Worker holt im Intervall und auf Knopfdruck per
  `fetch --prune <url>` mit Mirror-Refspecs in ein Bare-Repo (Wirkung wie
  `clone --mirror`, aber ohne gespeicherte Remote-Konfiguration); Push wird
  abgelehnt. Token für private Quellen wird mit einem aus `AUTH_SECRET`
  abgeleiteten Schlüssel verschlüsselt (AES-256-GCM) und nur per Umgebung
  an den einzelnen git-Aufruf gegeben.
- **Anzeige**: Dateibaum, Datei mit Syntaxhervorhebung, Verlauf,
  Commit-Diff, Branches/Tags.
- Git wird ausschließlich mit `execFile`/`spawn` und Argumentlisten
  aufgerufen, nie über eine Shell; Refs und Pfade werden geprüft.
  Spiegel-URLs nur `https://`; keine internen Adressen.
- Indexiert wird der Stand des Standard-Branches (Textdateien bis zu einer
  Größengrenze, ohne Binärdateien und `node_modules` u. ä.), dateiweise und
  inkrementell nach Blob-Id. Details und Sicherheitsregeln:
  [komponenten/git.md](komponenten/git.md).

### Export als ZIP
Projekt (mit allen lesbaren Topics) oder Topic als ZIP herunterladen, ohne
die App nutzbar: Notizen als Markdown mit YAML-Kopf, Dateien im Original,
Links (`links.md`/`links.json`), Grafiken als Quelltext, `aufgaben.md`,
`repos.md` (nur Clone-Adressen), `README.md`. Interne Verweise werden über
den Verweis-Parser auf relative Pfade im ZIP umgeschrieben. Nur Web-Sitzung
(kein API-Key, kein MCP), ab `VIEWER`, nur Lesbares (`readableWhere`),
AuditLog, Ratenbegrenzung. Erzeugt als Stream mit `yazl` (Einträge erst bei
Bedarf geöffnet, Gegendruck, Abbruch schließt alles); Grenzen für Größe und
Zahl der Einträge vor dem Start. Keine Sicherung. Details:
[komponenten/export.md](komponenten/export.md).

### Sicherung nach GitHub
Je Projekt bzw. Topic ein Ziel: ein **privates** github.com-Repo mit Branch
und fein abgestuftem Token (verschlüsselt). Inhalt wie der Export (dieselbe
Eintragsliste `exportEntries`, Rechte der einrichtenden Person zum Zeitpunkt
des Laufs), als Commit nur bei Änderungen, Push ohne Force. Vor jedem Push
prüft die GitHub-API, dass das Repo privat ist und das Token schreiben darf.
Einrichten nur Verwalter über die Web-Sitzung (privat: Eigentümer);
auslösen ab `EDITOR` per Knopf oder MCP (`backup_to_github`), entprellt über
den Job `github.backup` im Worker. Kein Zeitplan, kein Rückweg, keine
anderen Anbieter. Details:
[komponenten/github-sicherung.md](komponenten/github-sicherung.md).

### Posteingang
Ist er eingeschaltet, verbindet jede Person unter Einstellungen bis zu 5 Postfächer
(IMAP, nur TLS: 993 oder STARTTLS-Pflicht auf 143, nur öffentliche Server —
dieselbe SSRF-Prüfung wie der Link-Abruf, Verbindung zur geprüften Adresse)
und wählt Ordner bzw. Labels. Liste und Mail holt der **Server live** beim
Aufruf (harte Zeitlimits, Liste höchstens 5 Minuten im Arbeitsspeicher; der
Worker ist nicht beteiligt), nur per `EXAMINE`/`BODY.PEEK`. Mails erscheinen
nur als Text. „Übernehmen“ legt über `createFile`/`createNote` eine Notiz und
Dateien am gewählten Ort an. Alle Postfächer stehen in einer Liste; jedes wird parallel
und für sich abgerufen, ein nicht erreichbares blockiert die anderen nicht. Nur
Web-Sitzung, nur eigene Postfächer. Details:
[komponenten/posteingang.md](komponenten/posteingang.md).

### Öffentliche Teilen-Links
Wer eine Notiz bzw. einen gespeicherten Link bearbeiten darf (privat: nur
der Eigentümer; nur Web-Sitzung; Regel 8 in `lib/access`), erzeugt eine
Adresse `/s/<token>` (256 Bit; abgerufen über den SHA-256, dazu
verschlüsselt gespeichert, damit der Ersteller sie unter „Freigaben“ samt
QR-Code wiederfindet — nur er, nur per Web), optional mit Passwort (scrypt, Cookie nur für diesen Link) und
Ablauf. Die Seite liegt außerhalb des App-Rahmens, in `PUBLIC_PATHS` nur
dieses eine Segment; sie lädt über einen eigenen, engen Lesepfad
(`lib/shares/public.ts`) genau das eine Objekt, interne Verweise werden Text,
Bilder/Anhänge nur, wenn der aktuelle Text sie einbindet und sie am selben
Ort liegen. Jeder ungültige Fall liefert dieselbe 404; Abrufe, Fehlschläge
und Passwortversuche sind je Client begrenzt. Verschieben, Privat-Schalten
(fremde Links), Sperren des Erstellers und Löschen beenden Links; Archiv
nicht. `noindex`, kein Referrer, `no-store`, CSP ohne Ausnahme. Details und
Bedrohungsmodell: [komponenten/teilen-links.md](komponenten/teilen-links.md).

### Transfer (Drag & Drop zwischen Geräten)
Seite „Transfer“: Dateien oder Text ablegen bzw. einfügen → erscheint
sofort auf allen eigenen angemeldeten Geräten (WebSocket), dort
herunterladen/kopieren, aus dem Browser herausziehen (Chromium) oder in ein
Projekt/Topic übernehmen. Einträge gehören genau einem Nutzer und verfallen
nach einstellbarer Frist (`DROP_TTL_HOURS`, Worker räumt auf). Echtzeit:
ein WebSocket `/api/ws` je Tab, Anmeldung über das Sitzungs-Cookie (volle
Sitzung inkl. MFA) und passenden `Origin`; eingehend nur ein Lebenszeichen.
Es gibt keine abonnierbaren Kanäle — der Server verteilt jedes Ereignis
selbst: nutzerbezogene (`drop.*`) nur an diesen Nutzer, inhaltsbezogene nur
an Verbindungen mit Leserecht (geprüft über `lib/access`). Ungültig
gewordene Sitzungen werden periodisch geschlossen. Details:
[komponenten/transfer.md](komponenten/transfer.md),
[komponenten/server-worker-ereignisse.md](komponenten/server-worker-ereignisse.md).

### Mobil und PWA
Schmal eine untere Leiste (Übersicht, Projekte, Suche, Transfer, Mehr),
Touch-Regeln (Eingaben 16 px, Treffflächen 44 px), sichere Bereiche.
Installierbar (Manifest, Icons, Service Worker nur für statische
Build-Dateien und eine Offline-Seite; Seiten immer vom Netz). Teilen aus
dem Android-Teilen-Menü: `POST /api/teilen` legt nur kurzlebig und an
Nutzer + Sitzung gebunden ab, gespeichert (Transfer oder Notiz/Datei)
wird erst nach Bestätigung auf `/teilen/<id>`. iOS kennt kein
Teilen-Ziel — Ersatz ist die Transfer-Seite. Details:
[komponenten/mobil-pwa.md](komponenten/mobil-pwa.md).

### KI-Auswertung (eigene LLM-Endpunkte)
Ein Admin richtet Endpunkte ein (Verwaltung → KI-Endpunkte), Verwalter
weisen sie Projekten/Topics zu. `effectiveLlm` (`lib/llm/placement.ts`)
ist die einzige Stelle, die den wirksamen Endpunkt eines Ortes bestimmt.
Antworten in der Suche: nur auf Wunsch, gestreamt, nur aus Treffern EINES
Endpunkts (gemischte Treffer werden gruppiert, der Rest benannt).
Kurzfassungen: Worker-Job nach der Indexierung, entprellt, bei nicht
erreichbarem Endpunkt zurückgestellt (Backoff je Endpunkt, kein Versuch
verbraucht), Ergebnis als eigener Abschnitt im Suchindex. Details:
[komponenten/llm.md](komponenten/llm.md), Betrieb:
[betrieb/lokales-llm.md](betrieb/lokales-llm.md).

```mermaid
sequenceDiagram
  participant U as Nutzer
  participant S as /suche + /api/llm/antwort
  participant R as lib/rag/search
  participant P as lib/llm/placement
  participant E as LLM-Endpunkt des Ortes
  participant W as Worker (llm.summary)
  U->>S: Antwort erzeugen
  S->>R: Suche (Leserecht im SQL)
  S->>P: wirksamer Endpunkt je Treffer-Ort
  S->>S: nach Endpunkt gruppieren, eine Gruppe wählen
  S->>E: nur Auszüge dieser Gruppe (Daten-Markierungen)
  E-->>U: Antwort als Datenstrom, Quellen [n]
  Note over W,E: Nach der Indexierung: Ort prüfen → Endpunkt erreichbar?<br/>nein: Job zurückstellen · ja: Text senden, JSON lesen,<br/>Kurzfassung speichern, neu indexieren
```

### Erstauswertung ohne KI
Im Index-Lauf des Workers wertet `lib/insights` jede Datei mit Text und
jeden abgerufenen Link regelbasiert aus (vor dem Einbetten, damit der
Kurzauszug im selben Lauf in den Index geht) und reiht bei Scans die
Texterkennung (`lib/ocr`, Bahn für lange Läufe, Kindprozesse mit nice 19)
ein; erkannter Text führt zu genau einer Neuindizierung. Textauszug und
Einbetten laufen im Worker in eigenen Threads (Issue #60). Details:
[komponenten/erstauswertung.md](komponenten/erstauswertung.md).

### MCP
Werkzeuge: Projekte/Topics auflisten, `search`, Notizen
lesen/anlegen/ändern (samt erkannter Termine), Aufgaben auflisten/anlegen/abhaken/mit Anmerkung versehen/mit Projekten verknüpfen,
Terminvorschläge auflisten und vorausgefüllten Kalender-Link bilden (nie selbst
eintragen), Links auflisten/lesen/anlegen/ändern (samt abgerufenem Seitentext
als fremdem Inhalt und „Zielseite neu abrufen“), Dateien auflisten/lesen/hochladen/ersetzen (Binärdateien ohne Umweg über das
Modell: einmalige Upload-Adresse `request_file_upload` für `PUT` per `curl`,
oder `url` — der Server lädt von einer öffentlichen https-Adresse, nur mit
eingeschaltetem Zielseiten-Abruf und Key-Fähigkeit „Darf Dateien von Adressen
laden“), Grafiken
lesen/anlegen/ändern, Repos auflisten sowie Baum/Datei/Verlauf/Commit lesen;
Transfer-Einträge (ablegen, lesen) nach eigenem Transfer-Recht des Keys als eigene Werkzeuggruppe (`mcp/tools/`, eine
Datei und eine Zeile in `TOOL_GROUPS`). Schreibwerkzeuge erscheinen nur, wenn der Key
irgendwo wirksam `EDITOR` hat (`WRITE`-Scope **und** Nutzerrecht); das Recht
am Ziel prüfen die Dienste. Kein Löschen von Inhalten und keine Verwaltung
über MCP. Ändern nur mit `base_version` (Konflikt statt Überschreiben).
Gespeicherte Inhalte stehen in der Ausgabe in Daten-Markierungen mit
zufälliger Kennung (Prompt-Injection). Jede Schreibaktion landet über die
Dienste im AuditLog (Kanal `API_KEY`). Anmeldung, Grenzen und
Statuscodes wie im Schwesterprojekt; Details:
[komponenten/mcp.md](komponenten/mcp.md).

## Betrieb

`docker-compose.yml` (Portainer-Git-Stack, nur fertige Images, keine
Datei-Mounts aus dem Repo), nur dauerhaft laufende Dienste: `db`
(pgvector), `backup` (Dump beim Start, vor Migrationen und regelmäßig),
`app` (Ordner/Rechte, Migrationen, dann Server — als uid 1000), `worker`.
Alle Daten unter `${DATA_ROOT}` (`postgres/`, `app/`, `backups/` legen die
Dienste selbst an); Einrichtung: [betrieb/portainer.md](betrieb/portainer.md),
Sichern und Wiederherstellen: [betrieb/sicherung.md](betrieb/sicherung.md), claude.ai-Connector über das Gateway: [betrieb/claude-connector.md](betrieb/claude-connector.md). Variablen in `stack.env.example`. Lokal:
`docker-compose.dev.yml` (nur Datenbank, Port **5433**) bzw.
`docker-compose.build.yml` (Image selbst bauen).
