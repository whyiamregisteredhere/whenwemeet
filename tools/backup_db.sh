#!/usr/bin/env bash
set -euo pipefail

APP_ROOT="${APP_ROOT:-/opt/whenwemeet}"
BACKUP_DIR="${BACKUP_DIR:-$APP_ROOT/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"
FILENAME="whenwemeet-${TIMESTAMP}.sql.gz"
COMPOSE_FILE="${COMPOSE_FILE:-$APP_ROOT/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$APP_ROOT/.env}"

mkdir -p "$BACKUP_DIR"

# Source env for POSTGRES_USER / POSTGRES_DB
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck source=/dev/null
  source "$ENV_FILE"
  set +a
fi

PG_USER="${POSTGRES_USER:-whenwemeet}"
PG_DB="${POSTGRES_DB:-whenwemeet}"

echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) Starting backup..."
docker compose -f "$COMPOSE_FILE" exec -T postgres \
  pg_dump -U "$PG_USER" "$PG_DB" \
  | gzip > "${BACKUP_DIR}/${FILENAME}"

SIZE="$(du -h "${BACKUP_DIR}/${FILENAME}" | cut -f1)"
echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) Backup created: ${FILENAME} (${SIZE})"

# Prune old backups
PRUNED=$(find "$BACKUP_DIR" -name "whenwemeet-*.sql.gz" -mtime +"$RETENTION_DAYS" -delete -print | wc -l)
if [[ "$PRUNED" -gt 0 ]]; then
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) Pruned $PRUNED backup(s) older than ${RETENTION_DAYS} days."
fi
