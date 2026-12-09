#!/bin/sh
# Startskript des Images.
#
#   entrypoint.sh server   (Standard) Datenordner vorbereiten, auf DB warten,
#                          ggf. Sicherung vor der Migration anfordern,
#                          Migrationen anwenden, INITIAL_ADMIN_EMAIL als Admin
#                          sicherstellen, dann den Server starten
#   entrypoint.sh worker   Datenordner vorbereiten, auf DB warten, Worker
#   entrypoint.sh <befehl> beliebigen Befehl ausführen (Fehlersuche)
#
# Rechte: Startet der Container als root (Standard im Stack), legt das Skript
# DATA_DIR samt files/ repos/ drops/ an, übereignet alles uid 1000 (Benutzer
# "node"), prüft, dass uid 1000 schreiben kann, und startet sich dann selbst
# als "node" neu (setpriv) — Server und Worker laufen nie als root. Startet
# er schon als "node" (ältere Stacks mit Dienst init), entfällt dieser Teil.
# app und worker starten gleichzeitig: mkdir -p/chown sind wiederholbar, der
# Schreibtest nutzt eine eigene Datei je Prozess.
#
# Alternativ wählt APP_ROLE=worker den Worker, wenn kein Argument kommt.
# Schlägt Vorbereiten/Warten/Migration/Admin fehl, beendet sich der Container
# mit 1 — nie ein Server auf halb migriertem Schema. RUN_MIGRATIONS=false
# überspringt Migrationen und Admin (nur zur Fehlersuche).
set -e

log() { echo "[start] $*"; }
err() { echo "[start] $*" >&2; }

DATA_DIR="${DATA_DIR:-/data}"
APP_UID=1000
APP_GID=1000

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR/files" "$DATA_DIR/repos" "$DATA_DIR/drops" "$DATA_DIR/.backup"
  # Alles, was nicht uid 1000 gehört: beim ersten Start der Ordner selbst,
  # nach einer Wiederherstellung (als root kopiert) die Dateien, sonst nichts.
  find "$DATA_DIR" ! -user "$APP_UID" -exec chown -h "$APP_UID:$APP_GID" {} +
  probe="$DATA_DIR/.schreibtest-$(hostname)-$$"
  if ! setpriv --reuid="$APP_UID" --regid="$APP_GID" --clear-groups sh -c 'touch "$1" && rm -f "$1"' sh "$probe"; then
    err "FEHLER: uid $APP_UID kann nicht in $DATA_DIR schreiben (ACLs oder Netzlaufwerk ohne chown?)."
    ls -lnd "$DATA_DIR" >&2 || true
    exit 1
  fi
  log "Datenordner $DATA_DIR bereit, weiter als uid $APP_UID."
  exec setpriv --reuid="$APP_UID" --regid="$APP_GID" --clear-groups env HOME=/home/node "$0" "$@"
fi

# AUTH_URL (im Stack: PUBLIC_URL) muss eine vollständige Adresse mit Schema
# sein. Fehlt es ("brain.example.de"), scheiterte die Anmeldung erst beim
# Klick mit einer nichtssagenden Fehlerseite (TypeError: Invalid URL). Dann
# hier https:// ergänzen und deutlich darauf hinweisen. Ein Schrägstrich am
# Ende wird entfernt.
case "${AUTH_URL:-}" in
  "" | http://* | https://*) ;;
  *)
    err "HINWEIS: PUBLIC_URL \"$AUTH_URL\" hat kein Schema — verwende \"https://$AUTH_URL\". Bitte in den Variablen des Stacks berichtigen."
    AUTH_URL="https://$AUTH_URL"
    ;;
esac
AUTH_URL="${AUTH_URL%/}"
export AUTH_URL

# Prisma 7: Schema, Migrationen und Datenbank-Adresse kommen aus
# prisma.config.ts (`db execute` kennt --schema nicht mehr).
prisma() { node /app/node_modules/prisma/build/index.js "$@" --config /app/prisma.config.ts; }

# Ganze Zahl > 0 aus einer Variablen, sonst der Standard. Der Stack reicht
# optionale Variablen als ${VAR:-} durch: leer, 0 oder Unsinn darf weder
# die Rechnung sprengen noch „sofort aufgeben“ bedeuten.
positive_int() {
  case "$1" in
    ''|*[!0-9]*) echo "$2" ;;
    # expr rechnet dezimal: führende Nullen werden nicht oktal gelesen.
    *) if [ "$1" -gt 0 ] 2>/dev/null; then expr "$1" + 0; else echo "$2"; fi ;;
  esac
}

wait_for_db() {
  limit="$(positive_int "${DB_WAIT_SECONDS:-}" 60)"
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

# Sicherung vor der Migration: Stehen Migrationen an und läuft der
# Sicherungsdienst (er frischt $DATA_DIR/.backup/alive auf), bittet der
# Server um einen Dump und wartet darauf (Datei request-* → *.done/*.failed).
# Ohne laufenden Sicherungsdienst geht es mit Hinweis weiter.
backup_before_migrate() {
  [ "${BACKUP_BEFORE_MIGRATE:-true}" = "false" ] && return 0
  dir="$DATA_DIR/.backup"
  if prisma migrate status >/dev/null 2>&1; then
    return 0
  fi
  alive="$dir/alive"
  if [ ! -f "$alive" ] || [ $(( $(date +%s) - $(stat -c %Y "$alive") )) -gt 120 ]; then
    log "Migrationen stehen an, aber kein laufender Sicherungsdienst gefunden — weiter ohne Dump."
    return 0
  fi
  req="$dir/request-$(date +%s)-$$"
  : > "$req"
  limit="$(positive_int "${BACKUP_WAIT_SECONDS:-}" 900)"
  deadline=$(( $(date +%s) + limit ))
  log "Migrationen stehen an — Sicherung angefordert, warte (höchstens ${limit}s)…"
  while :; do
    if [ -f "$req.done" ]; then
      rm -f "$req" "$req.done"
      log "Sicherung vor der Migration erstellt."
      return 0
    fi
    if [ -f "$req.failed" ]; then
      rm -f "$req" "$req.failed"
      err "FEHLER: Sicherung vor der Migration fehlgeschlagen (Log des Dienstes backup). Die App startet nicht."
      exit 1
    fi
    if [ "$(date +%s)" -ge "$deadline" ]; then
      rm -f "$req"
      err "FEHLER: Keine Sicherung nach ${limit}s. Die App startet nicht (BACKUP_BEFORE_MIGRATE=false überspringt)."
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
      backup_before_migrate
      log "Migrationen anwenden (prisma migrate deploy)…"
      if ! prisma migrate deploy; then
        err "FEHLER: Migration fehlgeschlagen. Die App startet nicht."
        exit 1
      fi
      if [ -n "${INITIAL_ADMIN_EMAIL:-}" ]; then
        node /app/dist/seed-admin.js || { err "FEHLER: Admin konnte nicht angelegt werden."; exit 1; }
      fi
    fi
    mkdir -p "$DATA_DIR/files" "$DATA_DIR/repos" "$DATA_DIR/drops"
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
