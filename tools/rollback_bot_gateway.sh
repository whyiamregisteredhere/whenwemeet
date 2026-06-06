#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TF_DIR="${TF_DIR:-$ROOT/infra/gcp-free-tier}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/when2plan_ed25519}"
DEPLOY_USER="${DEPLOY_USER:-ubuntu}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"
SERVICE_NAME="${BOT_SERVICE_NAME:-whenwemeet-bot-gateway}"
DEPLOY_HOST_OVERRIDE=""
DELETE_WEBHOOK=0

usage() {
  cat <<'EOF'
Usage: ./tools/rollback_bot_gateway.sh [options]

Stops the remote bot gateway service. Optionally deletes the Telegram webhook first.

Options:
  --host HOST         Override deploy host instead of Terraform output
  --user USER         SSH user (default: ubuntu)
  --port PORT         SSH port (default: 22)
  --ssh-key PATH      SSH private key (default: ~/.ssh/when2plan_ed25519)
  --tf-dir PATH       Terraform dir used to resolve public_ip
  --service NAME      systemd service name (default: whenwemeet-bot-gateway)
  --delete-webhook    Delete Telegram webhook before stopping service
  -h, --help          Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) DEPLOY_HOST_OVERRIDE="${2:-}"; shift 2 ;;
    --user) DEPLOY_USER="${2:-}"; shift 2 ;;
    --port) DEPLOY_PORT="${2:-}"; shift 2 ;;
    --ssh-key) SSH_KEY="${2:-}"; shift 2 ;;
    --tf-dir) TF_DIR="${2:-}"; shift 2 ;;
    --service) SERVICE_NAME="${2:-}"; shift 2 ;;
    --delete-webhook) DELETE_WEBHOOK=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage; exit 2 ;;
  esac
done

if [[ "$DELETE_WEBHOOK" -eq 1 ]]; then
  "$ROOT/tools/delete_telegram_webhook.sh"
fi

if [[ ! -f "$SSH_KEY" ]]; then
  echo "SSH key not found: $SSH_KEY" >&2
  exit 1
fi

DEPLOY_HOST="$DEPLOY_HOST_OVERRIDE"
if [[ -z "$DEPLOY_HOST" ]]; then
  if ! command -v terraform >/dev/null 2>&1; then
    echo "terraform is required to resolve deploy host automatically" >&2
    exit 1
  fi
  DEPLOY_HOST="$(terraform -chdir="$TF_DIR" output -raw public_ip)"
fi

SSH_TARGET="${DEPLOY_USER}@${DEPLOY_HOST}"
SSH_OPTS=(-i "$SSH_KEY" -p "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new)
ssh "${SSH_OPTS[@]}" "$SSH_TARGET" "sudo systemctl stop '$SERVICE_NAME' && sudo systemctl status '$SERVICE_NAME' --no-pager --full || true"
