#!/usr/bin/env bash
set -euo pipefail

# Blue/green zero-downtime deploy for backend-go.
#
# Strategy:
#   1. Scale backend-go to 2 replicas (new image pulls automatically)
#   2. Wait for the new replica to pass healthcheck
#   3. Scale back to 1 (docker compose removes the old container)
#
# Caddy's reverse_proxy round-robins between replicas and automatically
# removes unhealthy upstreams, so traffic shifts smoothly.
#
# Usage:
#   ssh user@host 'bash -s' < tools/bluegreen_deploy.sh
#
# Or from the remote machine:
#   cd /opt/whenwemeet && bash tools/bluegreen_deploy.sh

APP_ROOT="${APP_ROOT:-/opt/whenwemeet}"
COMPOSE_FILE="${COMPOSE_FILE:-$APP_ROOT/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$APP_ROOT/.env}"
HEALTH_URL="${HEALTH_URL:-http://localhost:8080/readyz}"
DRAIN_SECONDS="${DRAIN_SECONDS:-10}"

cd "$APP_ROOT"

compose() {
  docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"
}

echo "==> Pulling latest images..."
compose pull backend-go

echo "==> Current backend-go containers:"
compose ps backend-go

echo "==> Scaling backend-go to 2 replicas (old + new)..."
compose up -d --no-recreate --scale backend-go=2 backend-go

echo "==> Waiting for new replica healthcheck..."
DEADLINE=$(( $(date +%s) + 60 ))
while true; do
  HEALTHY=$(docker ps --filter "label=com.docker.compose.service=backend-go" --filter "health=healthy" -q | wc -l)
  if [[ "$HEALTHY" -ge 2 ]]; then
    echo "    Both replicas healthy."
    break
  fi
  if (( $(date +%s) >= DEADLINE )); then
    echo "ERROR: New replica did not become healthy within 60s. Rolling back." >&2
    compose up -d --scale backend-go=1 backend-go
    exit 1
  fi
  sleep 2
done

echo "==> Draining old replica for ${DRAIN_SECONDS}s..."
sleep "$DRAIN_SECONDS"

echo "==> Scaling back to 1 replica (removes old container)..."
compose up -d --scale backend-go=1 --force-recreate backend-go

echo "==> Verifying final health..."
sleep 3
if curl -sf "$HEALTH_URL" > /dev/null 2>&1; then
  echo "==> Deploy complete. backend-go healthy."
else
  echo "WARNING: backend-go healthcheck failed after scale-down." >&2
  compose ps backend-go
  exit 1
fi
