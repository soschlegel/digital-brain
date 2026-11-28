#!/bin/sh
# Startskript des Images (läuft als "node", uid 1000).
#
#   entrypoint.sh server   (Standard) auf DB warten, Migrationen anwenden,
#                          INITIAL_ADMIN_EMAIL als Admin sicherstellen,
#                          dann den Server starten
#   entrypoint.sh worker   auf DB warten, dann den Worker starten (keine
#                          Migrationen — die macht der App-Dienst; im Stack
#                          startet der Worker erst, wenn die App gesund ist)
#   entrypoint.sh <befehl> beliebigen Befehl ausführen (Fehlersuche)
#
# Alternativ wählt APP_ROLE=worker den Worker, wenn kein Argument kommt.
# Schlägt Warten/Migration/Admin fehl, beendet sich der Container mit 1 —
# nie ein Server auf halb migriertem Schema. RUN_MIGRATIONS=false überspringt
# Migrationen und Admin (nur zur Fehlersuche).
set -e

log() { echo "[start] $*"; }
err() { echo "[start] $*" >&2; }

prisma() { node /app/node_modules/prisma/build/index.js "$@" --schema /app/prisma/schema.prisma; }

wait_for_db() {
  limit="${DB_WAIT_SECONDS:-60}"
  deadline=$(( $(date +%s) + limit ))
  log "Warte auf die Datenbank (höchstens ${limit}s)…"
  until echo "SELECT 1" | prisma db execute --stdin >/dev/null 2>&1; do
    if [ "$(date +%s)" -ge "$deadline" ]; then
      err "FEHLER: Datenbank nach ${limit}s nicht erreichbar. Letzte Meldung:"
      echo "SELECT 1" | prisma db execute --stdin >&2 || true
      exit 1
    fi
    sleep 2
  done
}

role="${1:-${APP_ROLE:-server}}"
[ $# -gt 0 ] && shift

case "$role" in
  server)
    if [ "${RUN_MIGRATIONS:-true}" = "false" ]; then
      log "RUN_MIGRATIONS=false — Migrationen und Admin werden übersprungen."
    else
      wait_for_db
      log "Migrationen anwenden (prisma migrate deploy)…"
      if ! prisma migrate deploy; then
        err "FEHLER: Migration fehlgeschlagen. Die App startet nicht."
        exit 1
      fi
      if [ -n "${INITIAL_ADMIN_EMAIL:-}" ]; then
        node /app/docker/seed-admin.mjs || { err "FEHLER: Admin konnte nicht angelegt werden."; exit 1; }
      fi
    fi
    mkdir -p "${DATA_DIR:-/data}/files" "${DATA_DIR:-/data}/repos" "${DATA_DIR:-/data}/drops"
    log "Starte den Server."
    exec node /app/dist/server.js "$@"
    ;;
  worker)
    wait_for_db
    log "Starte den Worker."
    exec node /app/dist/worker.js "$@"
    ;;
  *)
    exec "$role" "$@"
    ;;
esac
