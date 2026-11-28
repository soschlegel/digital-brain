# Betrieb

## Image (`Dockerfile`)
Mehrstufig auf `node:22-bookworm-slim` (glibc für onnxruntime), mit `git`,
läuft als `node` (uid 1000). Das Embedding-Modell
`Xenova/multilingual-e5-small` (q8) wird beim Bau von
`docker/fetch-model.mjs` nach `/opt/models` geladen;
zur Laufzeit `TRANSFORMERS_CACHE_DIR=/opt/models`, `TRANSFORMERS_OFFLINE=1`.
Enthält `.next`, gebündelten Server/Worker (`dist/`), Produktions-
`node_modules` (inkl. Prisma-CLI), Schema und Migrationen.

`docker/entrypoint.sh server` (Standard): auf DB warten, `prisma migrate
deploy`, Admin aus `INITIAL_ADMIN_EMAIL`, Server. `entrypoint.sh worker`
(oder `APP_ROLE=worker`): auf DB warten, Worker. Fehler → Exit 1.

## Stack (`docker-compose.yml`, Portainer)
`db` (pgvector/pgvector:pg17) → `init` (legt `${DATA_ROOT}/app/{files,repos,drops}`
an, übereignet uid 1000, Schreibtest) → `app` (Port
`${APP_BIND:-127.0.0.1}:${APP_PORT:-3080}`, Healthcheck `/api/health`) →
`worker` (startet, wenn die App gesund ist). Daten unter `${DATA_ROOT}`:
`postgres/`, `app/`. Variablen: `stack.env.example`. Image
`ghcr.io/soschlegel/digital-brain` (`.github/workflows/images.yml`: Prüfen,
dann Bau bei Push auf `main` und Tags `v*`).

Lokal mit eigenem Build:

```powershell
docker compose -f docker-compose.yml -f docker-compose.build.yml --env-file stack.env -p digitalbrain-local up -d --build
```

Der Reverse-Proxy muss WebSocket (`/api/ws`) und große Anfragen (`/git/`,
Uploads unter `/api/files` bis `MAX_UPLOAD_BYTES`, Standard 100 MB)
durchlassen.

**Git über den Proxy:** Pushes können groß sein und lange dauern. Für
`/git/` im Proxy die Größenbegrenzung des Anfrage-Bodys aufheben bzw. hoch
setzen (nginx: `client_max_body_size 0;`), Zeitlimits großzügig wählen
(z. B. 1 h) und das Puffern der Anfrage ausschalten (nginx:
`proxy_request_buffering off;`) — sonst brechen große Pushes mit 413 bzw.
„RPC failed“ ab. Die App selbst begrenzt über `GIT_MAX_PUSH_BYTES`
(Standard 2 GiB) und `GIT_HTTP_TIMEOUT_MS` (Standard 1 h). Weitere
Variablen: `GIT_MIRROR_MAX_BYTES`, `GIT_MIRROR_TIMEOUT_MS`,
`GIT_TRUST_PROXY=1` (Fehlversuchsgrenze nach `X-Forwarded-For`), siehe
[git.md](git.md). `git` samt `git http-backend` ist im Image; app **und**
worker mounten dasselbe `${DATA_ROOT}/app` (Bare-Repos unter `repos/`, vom
Dienst `init` angelegt und uid 1000 übereignet). Spiegel brauchen
ausgehendes HTTPS (ohne Proxy).

## Gesundheit
`GET /api/health` → 200 `{ status: "ok", db, dataDir }`, sonst 503.

## Noch nicht enthalten
Datenbanksicherung als eigener Dienst (wie im Schwesterprojekt), CSP.
