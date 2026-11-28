# syntax=docker/dockerfile:1

# Ein Image für App und Worker (docker/entrypoint.sh: "server" oder "worker").
# Debian (glibc) statt Alpine: onnxruntime-node für die Embeddings braucht glibc.

# ---------------------------------------------------------------------------
# Abhängigkeiten (inkl. Dev-Abhängigkeiten für den Build)
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

# ---------------------------------------------------------------------------
# Embedding-Modell einbacken (kein Download zur Laufzeit)
# ---------------------------------------------------------------------------
FROM deps AS model
COPY docker/fetch-model.mjs ./docker/fetch-model.mjs
ENV TRANSFORMERS_CACHE_DIR=/opt/models
RUN node docker/fetch-model.mjs

# ---------------------------------------------------------------------------
# Build: Next.js, gebündelter Server/Worker, danach nur Laufzeit-Pakete
# ---------------------------------------------------------------------------
FROM deps AS builder
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Nur für `prisma generate`/`next build`; zur Buildzeit wird nicht verbunden.
ENV DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder"
RUN npx prisma generate \
 && npx next build \
 && node scripts/build-server.mjs \
 && rm -rf .next/cache \
 && npm prune --omit=dev --no-audit --no-fund

# ---------------------------------------------------------------------------
# Laufzeit
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runner
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends git openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1 \
    CHECKPOINT_DISABLE=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATA_DIR=/data \
    TRANSFORMERS_CACHE_DIR=/opt/models \
    TRANSFORMERS_OFFLINE=1 \
    HF_HUB_OFFLINE=1

# Standard-Datenordner (ältere Stacks mounten ${DATA_ROOT}/app hierher; der
# aktuelle Stack setzt DATA_DIR=/srv/data/app). Rechte richtet
# docker/entrypoint.sh ein. Bewusst kein VOLUME (kein anonymes Volume).
RUN mkdir -p /data && chown node:node /data

COPY --from=model /opt/models /opt/models
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/dist ./dist
COPY package.json next.config.mjs ./
COPY prisma ./prisma
COPY docker/seed-admin.mjs ./docker/seed-admin.mjs
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
# sed: falls das Skript unter Windows mit CRLF ausgecheckt wurde.
RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh && chmod 755 /usr/local/bin/entrypoint.sh

# Der Container startet als root, damit docker/entrypoint.sh den Datenordner
# anlegen und uid 1000 übereignen kann; danach startet das Skript sich selbst
# als Benutzer "node" (uid/gid 1000) neu (setpriv) — Server und Worker laufen
# nie als root.
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["server"]
