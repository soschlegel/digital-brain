# Betrieb

## Image (`Dockerfile`)
Mehrstufig auf `node:22-bookworm-slim` (glibc für onnxruntime), mit `git`.
Der Container startet als root; `docker/entrypoint.sh` legt `DATA_DIR`
samt `files/ repos/ drops/ .backup/` an, übereignet alles uid 1000, macht
einen Schreibtest (eigene Datei je Prozess — app und worker starten
gleichzeitig) und startet sich dann per `setpriv` als `node` (uid 1000) neu:
Server und Worker laufen nie als root. Startet der Container schon als
`node` (ältere Stacks), entfällt dieser Teil. Das Embedding-Modell
`Xenova/multilingual-e5-small` (q8) wird beim Bau von
`docker/fetch-model.mjs` nach `/opt/models` geladen;
zur Laufzeit `TRANSFORMERS_CACHE_DIR=/opt/models`, `TRANSFORMERS_OFFLINE=1`.
Enthält `.next`, gebündelten Server/Worker (`dist/`), Produktions-
`node_modules` (inkl. Prisma-CLI), Schema und Migrationen.
Dazu kommen `docs/anwender/` (Anwender-Hilfe) und `CHANGELOG.md`
(Neuigkeiten), die die App zur Laufzeit von der Platte liest
([hilfe.md](hilfe.md)); `.dockerignore` lässt `CHANGELOG.md` durch.

**Version und Bau** (`lib/version.ts`): Die Version ist die Kennung des
obersten Eintrags in `CHANGELOG.md` (`appVersion`, Parser aus
[hilfe.md](hilfe.md#neuigkeiten)). Commit und Bauzeit kommen als
Build-Argumente `APP_COMMIT` und `APP_BUILD_TIME` aus `images.yml` und
stehen im Image als Umgebungsvariablen (`buildInfo`; der Commit wird auf 7
Zeichen gekürzt). Sie stehen im Dockerfile ganz am Ende, damit sie den
Build-Cache nicht entwerten, und **nicht** in `docker-compose.yml`: Ein leer
durchgereichter Wert überschriebe den des Images. Fehlend oder unbrauchbar
heißt „lokaler Stand“, nie Fehler. Angezeigt wird die Version im Konto-Menü,
unter „Mehr“ am Handy und auf `/neuigkeiten` (alle Angemeldeten), mit Commit und
Bauzeit in der Administration (`#version`, nur Admins) und über MCP
([mcp.md](mcp.md)). Ohne Anmeldung nirgends: nicht auf `/login`, `/s/…` oder
in `/api/health`. Tests: `tests/version.test.ts`, `e2e/hilfe.spec.ts`.

**Build:** Next.js 16 baut mit **Turbopack** (Standard seit 16; die App hat
keine eigene webpack-Konfiguration, geprüft mit Build unter Windows und im
Image, E2E-Gesamtlauf). Der eigene Server (`next({ dev, hostname, port })`)
wählt denselben Bundler automatisch; im Dev-Modus läuft Hot-Reload über
`/_next/hmr`. Die zwei Build-Warnungen „Dynamic filesystem access causes
tracing of the whole project“ (`lib/data-dir.ts`) betreffen nur die
Dateiverfolgung für `output: "standalone"`, die das Image nicht nutzt.
`next build` prüft kein ESLint mehr — `npm run lint` läuft getrennt (lokal
und in CI).

**Größe** (lokal gemessen): vorher 2,25 GB, dann 1,58 GB; mit Next.js 16
1,71 GB (Paket `next` +53 MB, Turbopack-Ausgabe `.next` 107 statt 40 MB,
davon rund 60 MB Source-Maps des Servers für lesbare Fehlermeldungen). Entfernt
werden nach `npm prune` die onnxruntime-Bibliotheken fremder Plattformen
und die GPU-Provider (CUDA ~270 MB, TensorRT) sowie `@next/swc-*` (nur für
`next build`). Mit dem schlanken Image geprüft: Stack-Start, Health,
Upload + Indexierung + Suche mit Embedding im Container, Excalidraw-Schrift
über die eigene Route, WebSocket-`hello`, Git push/clone über Smart-HTTP
(falscher Key abgelehnt). Nicht umgestellt: Next `output: "standalone"` —
der eigene Server (`server.ts` mit `next()`), der Worker und die
Schriftenroute lesen aus `node_modules`; standalone kopiert nur
nachverfolgte Dateien und hätte einen eigenen Kopierschritt samt neuer
Prüfung aller Wege gebraucht. Größte verbleibende Posten: onnxruntime-web
(~140 MB, von `@huggingface/transformers` referenziert), `next`,
`@excalidraw` und `mermaid` (Browser-Pakete; Excalidraw-Schriften liest
der Server zur Laufzeit), Prisma-CLI (Migrationen), Modell (130 MB).

`entrypoint.sh server` (Standard): Datenordner vorbereiten, auf DB warten,
bei anstehenden Migrationen Dump beim Dienst `backup` anfordern und
abwarten, `prisma migrate deploy`, Admin aus `INITIAL_ADMIN_EMAIL`
(`dist/seed-admin.js`), Server. `entrypoint.sh worker` (oder
`APP_ROLE=worker`): Datenordner, auf DB warten, Worker. Fehler → Exit 1.
Die Prisma-CLI liest Schema, Migrationen und Datenbank-Adresse seit
Prisma 7 aus `prisma.config.ts` (`--config`, nicht mehr `--schema`).

**Prisma 7:** Der Client wird beim Build nach `lib/generated/prisma`
erzeugt (`prisma generate`, nicht eingecheckt) und mit Next.js bzw.
`scripts/build-server.mjs` gebündelt; Laufzeit-Pakete sind
`@prisma/client` (Runtime) und `@prisma/adapter-pg` mit `pg`. Keine
Rust-Engine mehr — nur die Schema-Engine der CLI (Migrationen) liegt in
`node_modules/@prisma/engines`. Pool-Einstellungen in `lib/prisma.ts`
(wie Prisma 6: 2·CPU+1 Verbindungen, 10 s Wartezeit).

## Stack (`docker-compose.yml`, Portainer)
Anleitungen für den Betreiber: [../betrieb/README.md](../betrieb/README.md)
(Wegweiser), alle Variablen in
[../betrieb/variablen.md](../betrieb/variablen.md), Proxy in
[../betrieb/reverse-proxy.md](../betrieb/reverse-proxy.md), Fehlerbilder in
[../betrieb/fehlersuche.md](../betrieb/fehlersuche.md).

Nur dauerhaft laufende Dienste (Portainer zeigt alle grün):
`db` (pgvector/pgvector:pg17; bindet `${DATA_ROOT}` ein, `PGDATA` =
Unterordner `postgres/`, den das Image selbst anlegt) → `backup` (Dump beim
Start, auf Anforderung vor Migrationen und alle `BACKUP_EVERY_HOURS`;
gesund nach dem ersten Dump) → `app` (Port
`${APP_BIND:-127.0.0.1}:${APP_PORT:-3080}`, Healthcheck `/api/health`) →
`worker` (startet, wenn die App gesund ist). app/worker/backup binden
`${DATA_ROOT}` als `/srv/data` ein (`DATA_DIR=/srv/data/app`). Auf dem Host
muss nur `${DATA_ROOT}` existieren; `postgres/`, `app/`, `backups/`
entstehen von selbst, die Host-Pfade sind dieselben wie bei älteren Stacks
(Umstieg ohne Handarbeit; geprüft mit dem Compose von `main` → aktuell).
Sichern und Wiederherstellen: [../betrieb/sicherung.md](../betrieb/sicherung.md),
Einrichtung: [../betrieb/portainer.md](../betrieb/portainer.md). Variablen:
`stack.env.example`. Jede Variable, die der Code liest, reicht der Stack
durch; optionale als `${VAR:-}`. Ein leerer Wert muss deshalb an jeder
Lesestelle den Standard bedeuten: Zahlen über `lib/env-number.ts`
(leer, 0, negativ, Unsinn = Standard; Test `tests/misc/env-number.test.ts`),
im Entrypoint über `positive_int`. Image `ghcr.io/soschlegel/digital-brain`
(`.github/workflows/images.yml`: Prüfen samt Datenbanktests, dann Bau bei
Push auf `main` und Tags `v*`; Pull Requests prüft nur `pruefen.yml`,
[tests.md](tests.md#prüfung-in-github-actions)).

Lokal mit eigenem Build:

```powershell
docker compose -f docker-compose.yml -f docker-compose.build.yml --env-file stack.env -p digitalbrain-local up -d --build
```

Der Reverse-Proxy muss WebSocket (`/api/ws`) und große Anfragen (`/git/`,
Uploads unter `/api/files` bis `MAX_UPLOAD_BYTES` und `/api/drops` bis
`MAX_DROP_BYTES`, Standard je 100 MB) durchlassen.

## Reverse-Proxy und WebSocket
Transfer und Indexstatus brauchen den Echtzeitkanal `wss://<host>/api/ws`
(siehe [server-worker-ereignisse.md](server-worker-ereignisse.md)). Der
Proxy muss den Upgrade durchreichen und den `Host` (oder
`X-Forwarded-Host`) erhalten — die App lehnt Verbindungen ab, deren
`Origin` weder zu `PUBLIC_URL` (`AUTH_URL`) noch zum angefragten Host
passt. Die App pingt alle 30 s; Leerlauf-Zeitlimits des Proxys sollten
darüber liegen (60 s und mehr). Ohne Durchreichen funktioniert die App
weiter, Transfer zeigt dann „Getrennt“ und neue Einträge erst nach
Neuladen, der Indexstatus fragt im Takt nach.

**nginx:**
```nginx
location /api/ws {
    proxy_pass http://127.0.0.1:3080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 1h;
}
# Uploads: client_max_body_size mindestens MAX_UPLOAD_BYTES/MAX_DROP_BYTES
```

**Traefik:** WebSocket geht ohne Zusatz durch (Router auf den
`app`-Dienst genügt); Host bleibt erhalten.

**Synology (DSM, Anmeldeportal → Erweitert → Reverse-Proxy):** Eintrag
bearbeiten → „Benutzerdefinierter Header“ → „Erstellen“ → **WebSocket**
(legt `Upgrade: $http_upgrade` und `Connection: $connection_upgrade` an).
Zeitlimits ggf. unter „Erweiterte Einstellungen“ erhöhen.

## Transfer
`DATA_ROOT/app/drops` hält die Dateien der Transfer-Ablage; der Worker
löscht abgelaufene Einträge (`drops.cleanup`). Variablen (alle optional):
`DROP_TTL_HOURS` (24), `MAX_DROP_BYTES` (= `MAX_UPLOAD_BYTES`),
`MAX_DROPS_PER_USER` (200), `MAX_DROP_TOTAL_BYTES` (2 GB). Siehe
[transfer.md](transfer.md).

## Protokoll (AuditLog)
`lib/audit.ts` schreibt je Änderung einen Eintrag. Eine Ansicht dafür gibt
es nicht; gelesen wird es vom Punkt „Neues“
([oberflaeche.md](oberflaeche.md)), von „Zuletzt geändert“ (wer hat
gepusht, [uebersicht.md](uebersicht.md)), vom Hinweis „über API-Key“ an
Commits ([git.md](git.md)) und von der Regel „Nutzer löschbar?“
([benutzerverwaltung.md](benutzerverwaltung.md)).

- **Automatische Stände** (`auditAutosave`; Notizen samt Abhaken und
  „+ Eintrag“, Grafiken): Ersetzt ein Stand die letzte automatische Version
  (gleiche Person, 10 Minuten), wird deren Eintrag fortgeschrieben:
  `createdAt` = letzte Speicherung, `details.version` = neue Version,
  `saves` = Zahl der Speicherungen, `since` = erste. Ob ersetzt wird,
  entscheiden allein die Versionen. Nach einem Verschieben entsteht am neuen
  Ort ein eigener Eintrag. Explizites Speichern, API-Keys und alle anderen
  Aktionen (auch `task.done`/`task.reopen`) bleiben einzelne Einträge.
- **Frist** (`lib/maintenance/audit-retention.ts`): `AUDIT_RETENTION_DAYS`,
  Standard 365, `0` = nie, leer = Standard, Ungültiges = Standard mit
  Warnung, 1–13 gelten als 14 (Fenster von „Neues“). `maintenance.cleanup`
  löscht Älteres in Portionen zu 1000 (Index `createdAt`) und nennt die Zahl
  im Worker-Log; das läuft auch, wenn das Aufräumen des Datenordners
  ausgesetzt ist. Genau am Stichtag bleibt ein Eintrag.
- **Ausnahmen**, solange das Repo besteht: alle `repo.commit` (einzige
  Quelle für „über API-Key“) und der jüngste `repo.push` je Repo (wer
  zuletzt gepusht hat).
- **Folgen:** Links haben keine Versionen; ihr Verlauf reicht nur so weit
  wie das Protokoll. Wer nur im Protokoll Spuren hinterlassen hat, wird
  nach der Frist löschbar.

Tests: `tests/misc/audit-retention.test.ts`,
`tests/db/audit-retention.db.test.ts`, Zusammenfassen in
`tests/db/notes-autosave.db.test.ts` und `tests/db/diagrams-autosave.db.test.ts`.

## App installieren (PWA) und Teilen-Ziel
Service Worker, „Installieren“ und das Teilen-Menü unter Android
funktionieren nur über **https** (oder `localhost`) — mit dem üblichen
Caddy davor ist nichts weiter einzustellen; über eine reine
http-Adresse im LAN bleibt die App normal bedienbar, nur nicht
installierbar. Das Image enthält `public/` (Icons, Offline-Seite).
Geteiltes wartet höchstens 30 Minuten unter `DATA_ROOT/app/teilen`
auf die Bestätigung (Grenze wie `MAX_DROP_BYTES`); Abgelaufenes räumt der
Wartungslauf weg. Proxy-Grenzen für `/api/teilen` wie für `/api/drops`.
Siehe [mobil-pwa.md](mobil-pwa.md).

**Git über den Proxy:** Pushes können groß sein und lange dauern. Für
`/git/` im Proxy die Größenbegrenzung des Anfrage-Bodys aufheben bzw. hoch
setzen (nginx: `client_max_body_size 0;`), Zeitlimits großzügig wählen
(z. B. 1 h) und das Puffern der Anfrage ausschalten (nginx:
`proxy_request_buffering off;`) — sonst brechen große Pushes mit 413 bzw.
„RPC failed“ ab. Die App selbst begrenzt über `GIT_MAX_PUSH_BYTES`
(Standard 2 GiB) und `GIT_HTTP_TIMEOUT_MS` (Standard 1 h). Weitere
Variablen: `GIT_MIRROR_MAX_BYTES`, `GIT_MIRROR_TIMEOUT_MS`,
`TRUST_PROXY` (unten), siehe
[git.md](git.md). `git` samt `git http-backend` ist im Image; app **und**
worker mounten dasselbe `${DATA_ROOT}/app` (Bare-Repos unter `repos/`, vom
Entrypoint angelegt und uid 1000 übereignet). Spiegel brauchen
ausgehendes HTTPS (ohne Proxy).

## Begrenzungen und Client-Adresse
`lib/rate-limit.ts`: festes Zeitfenster im Speicher des Server-Prozesses
(gilt je Prozess, Neustart setzt zurück; große Fluten gehören in den
Proxy). 429 mit `Retry-After`. Abschaltbar mit `RATE_LIMIT=off`.

| Regel | Wo | Schlüssel | Grenze |
|---|---|---|---|
| `auth` | `/api/auth/signin/…`, `/api/auth/callback/…` | Client-Adresse | 60 / 5 min |
| `devLogin` | `/api/dev-login` (nur lokal/E2E aktiv) | Client-Adresse | 300 / min |
| `search` | `GET /api/search` | Nutzer | 60 / min |
| `upload` | `PUT /api/files`, `PUT /api/files/<id>`, `POST`/`PUT /api/drops` | Nutzer | 120 / min |
| `save` | `PUT /api/grafiken/<id>` (auch automatisches Speichern) | Nutzer | 240 / min |
| `lookup` | Auswahl „Verweis einfügen“ (Titelsuche beim Tippen), `@`-Vorschläge im Editor (`/api/notizen/erwaehnungen`), Übersicht vor dem Export (`/api/export/vorschau`) | Nutzer | 300 / min |
| `export` | `GET /api/export` (ZIP-Export, [export.md](export.md)) | Nutzer | 10 / 10 min |
| `mfa` | Prüfen eines MFA-Codes (TOTP oder Wiederherstellungscode), vor der Prüfung gezählt, Erfolg gibt zurück ([mfa.md](mfa.md)) | Nutzer | 10 / 15 min |

Eigene Grenzen haben weiterhin Git-HTTP und MCP (Fehlversuche je Adresse), MFA
(zusätzlich Fehlversuche je Nutzer, Datenbank) und der WebSocket (Verbindungen,
Nachrichten). Die OAuth-Anmeldeknöpfe sind Server Actions (rufen `signIn`
direkt auf); begrenzt ist der Rückruf des Anbieters.

**Client-Adresse** (`lib/client-ip.ts`, eine Regel für alle): ohne Proxy
die TCP-Verbindung — `server.ts` trägt sie in die interne Kopfzeile
`x-digitalbrain-remote-addr` ein (eine mitgeschickte wird überschrieben),
weil Next.js Route-Handlern die Verbindung nicht zeigt. `TRUST_PROXY=1`
(bzw. `true`; `N` bei N hintereinander geschalteten Proxys): der N-te
Eintrag von rechts aus `X-Forwarded-For` — den hängt der eigene Proxy an;
weiter links steht, was der Client selbst schickt. Leer/0 (Standard):
`X-Forwarded-For` wird ignoriert. `GIT_TRUST_PROXY=1` gilt weiter als
`TRUST_PROXY=1`. (Änderung: Git-HTTP nahm früher den ersten, vom Client
fälschbaren Eintrag; MCP nahm bis zum Paket „Bekannte Lücken“ immer den
letzten Eintrag, auch ohne `TRUST_PROXY` — jetzt dieselbe Regel. Hinter dem
Gateway des claude.ai-Connectors und einem Proxy: `TRUST_PROXY=2`, siehe
[../betrieb/claude-connector.md](../betrieb/claude-connector.md).)

## Aufräumen verwaister Daten (`lib/maintenance/cleanup.ts`)
Löschen von Projekten/Topics entfernt per Kaskade nur Datenbankzeilen. Der
Worker-Job `maintenance.cleanup` (eingestellt direkt nach dem Löschen,
dedupeKey `maintenance:cleanup:after-delete`, und alle 6 h über die
Wiederholungsplanung, siehe
[server-worker-ereignisse.md](server-worker-ereignisse.md)) entfernt:

| Was | Bedingung |
|---|---|
| Inhalte `files/<aa>/<sha256>` | keine Datei/Version zeigt darauf, älter als 1 h; gelöscht unter der Advisory-Sperre des Hashes nach erneutem Zählen (wie beim Einzellöschen) |
| `files/tmp/*` | Änderungszeit älter als 24 h (laufende Uploads frischen sie bei jedem Schreiben auf) |
| `IndexStatus`, `Chunk` | Quelle (Notiz, Datei, Grafik, Repo) existiert nicht, älter als 1 h |
| `NoteReference` | Ziel (Notiz, Datei, Link, Grafik) existiert nicht, Zeile älter als 1 h ([verweise.md](verweise.md)) |
| `repos/<id>.git` | keine Repo-Zeile, älter als 10 min |
| `drops/<schlüssel>` | keine Drop-Zeile, älter als 1 h (die Datei liegt kurz vor ihrer Zeile an ihrem Platz) |
| Arbeitsordner in `texterkennung/`, `transkription/`, `github-sicherung/`, halbe Downloads `models/.*.tmp` | kein laufender Job, der sie angelegt haben kann (`lib/maintenance/work-dirs.ts`, Issue #189). Sie bleiben nur nach einem harten Ende des Workers liegen und enthalten private Inhalte; deshalb ohne Mindestalter und auch bei jedem Start des Workers |

Unbekannte Namen werden nie angefasst. Wettläufe mit Uploads decken
`tests/db/maintenance.db.test.ts` ab (Inhalt platziert, Zeile noch nicht
festgeschrieben; gleicher Inhalt parallel neu hochgeladen; laufender Upload
in `files/tmp`), Arbeitsordner `tests/db/worker-crash.db.test.ts`. Wer einen
Arbeitsordner neu einführt oder umbenennt, zieht `work-dirs.ts` nach.

**Datenordner gehört zur Datenbank:** Zwei Instanzen mit verschiedenen
Datenbanken auf demselben `DATA_DIR` hielten gegenseitig ihre Dateien für
verwaist. Deshalb trägt die Datenbank eine Kennung (`InstanceSetting`
`instance.id`) und der Datenordner die Datei `.digitalbrain-instance`. Fehlt
die Datei, beansprucht der erste Aufräumlauf den Ordner; passt sie nicht,
räumt der Worker **nichts** auf und schreibt den Grund ins Log. Nach einer
Wiederherstellung passen beide zusammen, wenn Datenbank und Datenordner aus
derselben Sicherung stammen. Gehören sie wirklich zusammen (z. B. Datenbank
neu aufgesetzt), die Datei löschen. `scripts/e2e.mjs` löscht sie bei jedem
Lauf, weil die E2E-Datenbank frisch angelegt wird.

## Abhängigkeiten
Sicherheitsmeldungen von `npm audit`, ihre Bewertung (betrifft die laufende
App?) und die gewählte Korrektur stehen in
[../betrieb/abhaengigkeiten.md](../betrieb/abhaengigkeiten.md). Transitive
Funde sind über `overrides` in `package.json` behoben, jeweils nur mit einer
Version, die zur Elternbibliothek passt. Nach Versionswechseln von Paketen
mit Install-Skripten (prisma, esbuild, onnxruntime-node, protobufjs) muss
`allowScripts` in `package.json` mitziehen — npm 12 blockiert sonst die
Skripte.

## Gesundheit
`GET /api/health` → 200 `{ status: "ok", db, dataDir }`, sonst 503. Bewusst ohne Version, der Weg ist öffentlich.

