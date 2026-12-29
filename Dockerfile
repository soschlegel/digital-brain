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
# whisper.cpp (Transkription auf dem Server, lib/transcription) — aus dem
# Quelltext einer festen Version (MIT-Lizenz), nur Programm und Bibliotheken
# kommen ins Laufzeit-Image, das Modell NICHT (lädt der Admin nach DATA_DIR).
# Die CPU des Zielrechners (NAS) ist unbekannt: GGML_NATIVE=OFF plus
# GGML_BACKEND_DL/GGML_CPU_ALL_VARIANTS baut die CPU-Teile für mehrere
# Befehlssatz-Stufen (SSE4.2 … AVX-512); zur Laufzeit lädt ggml die beste
# passende. Unabhängig vom App-Code, bleibt also im Build-Cache.
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS whisper
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential cmake git ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ARG WHISPER_CPP_VERSION=v1.9.6
RUN git clone --depth 1 --branch "$WHISPER_CPP_VERSION" https://github.com/ggml-org/whisper.cpp /src/whisper.cpp
WORKDIR /src/whisper.cpp
RUN cmake -B build \
      -DCMAKE_BUILD_TYPE=Release \
      -DBUILD_SHARED_LIBS=ON \
      -DGGML_NATIVE=OFF \
      -DGGML_BACKEND_DL=ON \
      -DGGML_CPU_ALL_VARIANTS=ON \
      -DWHISPER_BUILD_TESTS=OFF \
      -DWHISPER_BUILD_SERVER=OFF \
      -DWHISPER_SDL2=OFF \
      -DWHISPER_CURL=OFF \
      -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON \
      -DCMAKE_INSTALL_RPATH='$ORIGIN' \
 && cmake --build build --config Release -j"$(nproc)" \
 && mkdir -p /opt/whisper \
 && cp build/bin/whisper-cli /opt/whisper/ \
 && find build \( -name '*.so' -o -name '*.so.*' \) -exec cp -P {} /opt/whisper/ \; \
 && cp LICENSE /opt/whisper/LICENSE \
 && ls -la /opt/whisper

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

# Laufzeit-Pakete verschlanken (spart rund 0,6 GB; geprüft: Start, Health,
# Suche mit Embedding im Container, Git, Excalidraw-Schriften, WebSocket —
# docs/komponenten/betrieb.md):
# - onnxruntime-node bringt Bibliotheken für alle Plattformen und die
#   GPU-Provider (CUDA ~270 MB, TensorRT) mit; gebraucht wird nur die CPU-
#   Variante der eigenen Architektur.
# - @next/swc-* ist der Compiler von Next.js — nur für `next build`, nicht
#   für den Produktionsserver.
RUN set -e; \
    case "$(uname -m)" in x86_64) arch=x64 ;; aarch64) arch=arm64 ;; *) arch="" ;; esac; \
    ort=node_modules/onnxruntime-node/bin; \
    if [ -n "$arch" ] && [ -d "$ort" ]; then \
      for d in "$ort"/napi-v*/*/*; do \
        case "$d" in */linux/"$arch") ;; *) rm -rf "$d" ;; esac; \
      done; \
      rm -f "$ort"/napi-v*/linux/"$arch"/libonnxruntime_providers_cuda.so "$ort"/napi-v*/linux/"$arch"/libonnxruntime_providers_tensorrt.so; \
    fi; \
    rm -rf node_modules/@next/swc-*

# ---------------------------------------------------------------------------
# Laufzeit
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runner
WORKDIR /app
# ffmpeg (Debian-Paket): Tonspur aus Audio/Video für die Transkription.
# Texterkennung (lib/ocr): tesseract mit den kleinen Sprachdaten Deutsch und
# Englisch (Debian-Pakete, je wenige MB — große Modelle gehören nicht ins
# Image) und pdftoppm (poppler-utils) zum Rastern gescannter PDF-Seiten.
RUN apt-get update \
 && apt-get install -y --no-install-recommends git openssl ca-certificates ffmpeg \
      tesseract-ocr tesseract-ocr-deu tesseract-ocr-eng poppler-utils \
 && rm -rf /var/lib/apt/lists/*

# whisper.cpp (Stufe "whisper"); Pfad über WHISPER_CPP_BIN.
COPY --from=whisper /opt/whisper /opt/whisper

ENV NODE_ENV=production \
    WHISPER_CPP_BIN=/opt/whisper/whisper-cli \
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
# Statische Dateien (Icons, Offline-Seite der App).
COPY --from=builder /app/public ./public
COPY --from=builder /app/dist ./dist
COPY package.json next.config.mjs CHANGELOG.md ./
# Anwender-Hilfe (/hilfe) und Neuigkeiten (/neuigkeiten) liest die App zur Laufzeit von der Platte.
COPY docs/anwender ./docs/anwender
COPY prisma ./prisma
# Prisma 7: Konfiguration der CLI (Migrationen beim Start, docker/entrypoint.sh).
COPY prisma.config.ts ./
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
# sed: falls das Skript unter Windows mit CRLF ausgecheckt wurde.
RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh && chmod 755 /usr/local/bin/entrypoint.sh

# Der Container startet als root, damit docker/entrypoint.sh den Datenordner
# anlegen und uid 1000 übereignen kann; danach startet das Skript sich selbst
# als Benutzer "node" (uid/gid 1000) neu (setpriv) — Server und Worker laufen
# nie als root.
EXPOSE 3000

# Stand des Images für die Administration (lib/version.ts); setzt
# .github/workflows/images.yml, ohne Angabe zeigt die App „lokaler Stand“.
# Ganz am Ende: Die Werte ändern sich bei jedem Bau und entwerteten sonst den
# Build-Cache aller folgenden Schritte.
ARG APP_COMMIT=""
ARG APP_BUILD_TIME=""
ENV APP_COMMIT=$APP_COMMIT \
    APP_BUILD_TIME=$APP_BUILD_TIME

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["server"]
