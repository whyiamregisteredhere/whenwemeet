#!/usr/bin/env bash
set -euo pipefail

APP_ROOT="${APP_ROOT:-/opt/timematch}"
DEPLOY_USER="${DEPLOY_USER:-ubuntu}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"
DEPLOY_SSH_KEY="${DEPLOY_SSH_KEY:-$HOME/.ssh/id_ed25519}"
DEPLOY_HOST="${DEPLOY_HOST:-}"
TARGET_RELEASE="${1:-${RELEASE_ID:-}}"

usage() {
  cat <<'EOF'
Usage:
  DEPLOY_HOST=<server-ip-or-domain> scripts/rollback_prod.sh [release_id]

If release_id is omitted, script rolls back to the previous release.

Optional env vars:
  DEPLOY_USER         SSH user (default: ubuntu)
  DEPLOY_PORT         SSH port (default: 22)
  DEPLOY_SSH_KEY      SSH private key path (default: ~/.ssh/id_ed25519)
  APP_ROOT            Remote app root (default: /opt/timematch)
  HEALTH_URL          Health URL override
EOF
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

if [[ -z "$DEPLOY_HOST" ]]; then
  echo "DEPLOY_HOST is required." >&2
  usage
  exit 1
fi

if [[ ! -f "$DEPLOY_SSH_KEY" ]]; then
  echo "SSH private key not found: $DEPLOY_SSH_KEY" >&2
  exit 1
fi

SSH_TARGET="${DEPLOY_USER}@${DEPLOY_HOST}"
SSH_OPTS=(-i "$DEPLOY_SSH_KEY" -p "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new)

ROLLED_BACK_RELEASE="$(
  ssh "${SSH_OPTS[@]}" "$SSH_TARGET" \
    "APP_ROOT='$APP_ROOT' TARGET_RELEASE='$TARGET_RELEASE' bash -s" <<'EOF'
set -euo pipefail

current_path="$(readlink -f "$APP_ROOT/current" || true)"
target_path=""

if [[ -n "${TARGET_RELEASE:-}" ]]; then
  target_path="$APP_ROOT/releases/$TARGET_RELEASE"
  if [[ ! -d "$target_path" ]]; then
    echo "Requested release not found: $TARGET_RELEASE" >&2
    exit 1
  fi
else
  while IFS= read -r candidate; do
    [[ "$candidate" == "$current_path" ]] && continue
    target_path="$candidate"
    break
  done < <(ls -1dt "$APP_ROOT"/releases/* 2>/dev/null)

  if [[ -z "$target_path" ]]; then
    echo "No previous release found to roll back to." >&2
    exit 1
  fi
fi

ln -sfn "$target_path" "$APP_ROOT/current"
cd "$APP_ROOT/current"
docker compose -f docker-compose.prod.yml --env-file "$APP_ROOT/shared/.env" pull
docker compose -f docker-compose.prod.yml --env-file "$APP_ROOT/shared/.env" up -d --remove-orphans
basename "$target_path"
EOF
)"

wait_for_health() {
  local url="$1"
  local tries=25
  for _ in $(seq 1 "$tries"); do
    if curl -fsS --max-time 8 "$url" >/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

PRIMARY_HEALTH_URL="${HEALTH_URL:-}"
FALLBACK_HEALTH_URL="http://${DEPLOY_HOST}/healthz"

if [[ -n "$PRIMARY_HEALTH_URL" ]] && wait_for_health "$PRIMARY_HEALTH_URL"; then
  echo "Rollback successful ($ROLLED_BACK_RELEASE): $PRIMARY_HEALTH_URL"
elif wait_for_health "$FALLBACK_HEALTH_URL"; then
  echo "Rollback successful ($ROLLED_BACK_RELEASE): $FALLBACK_HEALTH_URL"
else
  echo "Rollback applied ($ROLLED_BACK_RELEASE), but health check failed." >&2
  exit 1
fi
