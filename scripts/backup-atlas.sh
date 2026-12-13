#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT_ENV="$PROJECT_ROOT/.env"
BACKEND_ENV="$PROJECT_ROOT/backend/.env"
BACKUPS_DIR="$PROJECT_ROOT/backups"

read_env() {
  local file="$1" key="$2"
  [[ -f "$file" ]] || return 0
  grep -E "^${key}=" "$file" | head -n1 | cut -d'=' -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

ATLAS_URI="${ATLAS_URI:-$(read_env "$ROOT_ENV" "ATLAS_URI")}"
if [[ -z "${ATLAS_URI:-}" ]]; then
  CANDIDATE="$(read_env "$BACKEND_ENV" "MONGO_URL")"
  if [[ "$CANDIDATE" == *"mongodb+srv://"* || "$CANDIDATE" == *"mongodb.net"* ]]; then
    ATLAS_URI="$CANDIDATE"
  fi
fi

if [[ -z "${ATLAS_URI:-}" ]]; then
  echo "ERROR: ATLAS_URI is not set. Add ATLAS_URI to .env or export ATLAS_URI." >&2
  exit 1
fi

DB_NAME="${1:-$(read_env "$ROOT_ENV" "MONGO_DB_NAME")}"
DB_NAME="${DB_NAME:-interviewer_rk}"

mkdir -p "$BACKUPS_DIR"
OUT_FILE="${2:-$BACKUPS_DIR/atlas-backup.archive.gz}"
OUT_DIR="$(dirname "$OUT_FILE")"
OUT_NAME="$(basename "$OUT_FILE")"

echo "Starting read-only Atlas backup for database '$DB_NAME'..."

if command -v mongodump >/dev/null 2>&1; then
  mongodump --uri="$ATLAS_URI" --db="$DB_NAME" --archive="$OUT_FILE" --gzip
else
  docker run --rm -e ATLAS_URI="$ATLAS_URI" -v "$OUT_DIR:/backup" mongo:7 \
    sh -c "mongodump --uri=\"\$ATLAS_URI\" --db=\"$DB_NAME\" --archive=\"/backup/$OUT_NAME\" --gzip"
fi

if [[ ! -s "$OUT_FILE" ]]; then
  echo "ERROR: Backup file missing or empty: $OUT_FILE" >&2
  exit 1
fi

echo "Backup completed successfully: $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"
