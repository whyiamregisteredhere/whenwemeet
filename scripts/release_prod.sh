#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_ROOT="${APP_ROOT:-/opt/timematch}"
DEPLOY_USER="${DEPLOY_USER:-ubuntu}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"
DEPLOY_SSH_KEY="${DEPLOY_SSH_KEY:-$HOME/.ssh/id_ed25519}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/deploy/.env.prod}"
DEPLOY_HOST="${DEPLOY_HOST:-}"
RELEASE_ID="${RELEASE_ID:-$(date -u +%Y%m%d%H%M%S)-$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo manual)}"

usage() {
  cat <<'EOF'
Usage:
  DEPLOY_HOST=<server-ip-or-domain> scripts/release_prod.sh

Optional env vars:
  DEPLOY_USER         SSH user (default: ubuntu)
  DEPLOY_PORT         SSH port (default: 22)
  DEPLOY_SSH_KEY      SSH private key path (default: ~/.ssh/id_ed25519)
  APP_ROOT            Remote app root (default: /opt/timematch)
  ENV_FILE            Prod env file path (default: deploy/.env.prod)
  RELEASE_ID          Custom release id
  KEEP_RELEASES       Releases to keep on server (default: 5)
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

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Env file not found: $ENV_FILE" >&2
  exit 1
fi

BACKEND_GO_IMAGE_VALUE="$(awk -F= '/^BACKEND_GO_IMAGE=/{print $2}' "$ENV_FILE" | tail -n 1 | tr -d '\r')"
FRONTEND_IMAGE_VALUE="$(awk -F= '/^FRONTEND_IMAGE=/{print $2}' "$ENV_FILE" | tail -n 1 | tr -d '\r')"
if [[ -z "$BACKEND_GO_IMAGE_VALUE" || -z "$FRONTEND_IMAGE_VALUE" ]]; then
  echo "BACKEND_GO_IMAGE and FRONTEND_IMAGE must be set in $ENV_FILE" >&2
  exit 1
fi

SSH_TARGET="${DEPLOY_USER}@${DEPLOY_HOST}"
SSH_OPTS=(-i "$DEPLOY_SSH_KEY" -p "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new)
SCP_OPTS=(-i "$DEPLOY_SSH_KEY" -P "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new)
RSYNC_RSH="ssh -i $DEPLOY_SSH_KEY -p $DEPLOY_PORT -o StrictHostKeyChecking=accept-new"

echo "Preparing release $RELEASE_ID for $SSH_TARGET ..."

ssh "${SSH_OPTS[@]}" "$SSH_TARGET" "mkdir -p '$APP_ROOT/releases/$RELEASE_ID' '$APP_ROOT/shared'"

rsync -az --delete -e "$RSYNC_RSH" \
  --exclude '.git' \
  --exclude '.env' \
  --exclude 'deploy/.env.prod' \
  --exclude 'frontend/node_modules' \
  --exclude 'frontend/dist' \
  --exclude 'infra/**/.terraform' \
  --exclude 'infra/**/*.tfstate' \
  --exclude 'infra/**/*.tfstate.*' \
  "$ROOT_DIR/" "$SSH_TARGET:$APP_ROOT/releases/$RELEASE_ID/"

scp "${SCP_OPTS[@]}" "$ENV_FILE" "$SSH_TARGET:$APP_ROOT/shared/.env"

ssh "${SSH_OPTS[@]}" "$SSH_TARGET" \
  "APP_ROOT='$APP_ROOT' RELEASE_ID='$RELEASE_ID' KEEP_RELEASES='$KEEP_RELEASES' bash -s" <<'EOF'
set -euo pipefail

ln -sfn "$APP_ROOT/releases/$RELEASE_ID" "$APP_ROOT/current"
cd "$APP_ROOT/current"

docker compose -f docker-compose.prod.yml --env-file "$APP_ROOT/shared/.env" pull
docker compose -f docker-compose.prod.yml --env-file "$APP_ROOT/shared/.env" up -d --remove-orphans

if [[ "$KEEP_RELEASES" =~ ^[0-9]+$ ]] && [[ "$KEEP_RELEASES" -gt 0 ]]; then
  ls -1dt "$APP_ROOT"/releases/* 2>/dev/null | tail -n +$((KEEP_RELEASES + 1)) | xargs -r rm -rf
fi
EOF

APP_DOMAIN="$(awk -F= '/^APP_DOMAIN=/{print $2}' "$ENV_FILE" | tail -n 1 | tr -d '\r')"
PRIMARY_HEALTH_URL="${HEALTH_URL:-}"
if [[ -z "$PRIMARY_HEALTH_URL" && -n "$APP_DOMAIN" ]]; then
  PRIMARY_HEALTH_URL="https://${APP_DOMAIN}/healthz"
fi
FALLBACK_HEALTH_URL="http://${DEPLOY_HOST}/healthz"

wait_for_health() {
  local url="$1"
  local tries=30
  for _ in $(seq 1 "$tries"); do
    if curl -fsS --max-time 8 "$url" >/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

if [[ -n "$PRIMARY_HEALTH_URL" ]] && wait_for_health "$PRIMARY_HEALTH_URL"; then
  echo "Release live: $PRIMARY_HEALTH_URL"
elif wait_for_health "$FALLBACK_HEALTH_URL"; then
  echo "Release live: $FALLBACK_HEALTH_URL"
else
  echo "Release deployed, but health check failed." >&2
  exit 1
fi

echo "Release completed: $RELEASE_ID"
