#!/usr/bin/env bash
set -euo pipefail

APP_ROOT="${APP_ROOT:-/opt/whenwemeet}"
DEPLOY_USER="${DEPLOY_USER:-ubuntu}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"
DEPLOY_SSH_KEY="${DEPLOY_SSH_KEY:-$HOME/.ssh/id_ed25519}"
DEPLOY_HOST="${DEPLOY_HOST:-}"

usage() {
  cat <<'EOF'
Usage:
  DEPLOY_HOST=<server-ip-or-domain> scripts/list_releases_prod.sh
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

ssh "${SSH_OPTS[@]}" "$SSH_TARGET" "ls -1dt '$APP_ROOT'/releases/* 2>/dev/null | xargs -n1 basename || true"
