#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TF_DIR="${TF_DIR:-$ROOT_DIR/infra/gcp-free-tier}"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/deploy/.env.bot}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/when2plan_ed25519}"
DEPLOY_USER="${DEPLOY_USER:-ubuntu}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"
APP_ROOT="${BOT_APP_ROOT:-/opt/whenwemeet-bot}"
SERVICE_NAME="${BOT_SERVICE_NAME:-whenwemeet-bot-gateway}"
DEPLOY_HOST_OVERRIDE=""
SKIP_BUILD=0
RELEASE_ID="${RELEASE_ID:-$(date -u +%Y%m%d%H%M%S)-$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo manual)}"
VERIFY_PUBLIC=1

usage() {
  cat <<'USAGE'
Usage: ./tools/deploy_bot_gateway.sh [options]

Builds bot-gateway locally, syncs the built runtime to the target VM, and
runs it as a dedicated systemd service. This does not modify the main site
publish path or the main app runtime.

Options:
  --host HOST         Override deploy host instead of Terraform output
  --user USER         SSH user (default: ubuntu)
  --port PORT         SSH port (default: 22)
  --ssh-key PATH      SSH private key (default: ~/.ssh/when2plan_ed25519)
  --env-file PATH     Bot env file (default: deploy/.env.bot)
  --tf-dir PATH       Terraform dir used to resolve public_ip
  --app-root PATH     Remote install root (default: /opt/whenwemeet-bot)
  --service NAME      systemd service name (default: whenwemeet-bot-gateway)
  --release-id ID     Custom release id
  --skip-build        Skip local bot confidence checks
  --skip-public-verify  Skip public BOT_PUBLIC_BASE_URL verification after deploy
  -h, --help          Show this help
USAGE
}

read_env_value() {
  local key="$1"
  local file="$2"
  awk -F= -v k="$key" '$1 == k { sub(/^[^=]*=/, "", $0); print $0; exit }' "$file"
}

reject_placeholder_secrets() {
  local env_file="$1"
  local blocked_patterns=("change-me" "replace-me" "replace-with" "your-" "example.com")
  local errors=0

  while IFS='=' read -r key value; do
    [[ -z "$key" || "$key" == \#* ]] && continue
    value="${value#\"}" ; value="${value%\"}"
    value="${value#\'}" ; value="${value%\'}"
    for pattern in "${blocked_patterns[@]}"; do
      if [[ "$value" == *"$pattern"* ]]; then
        echo "BLOCKED: $key contains placeholder '$pattern'." >&2
        errors=$((errors + 1))
      fi
    done
  done < "$env_file"

  if [[ $errors -gt 0 ]]; then
    echo "Fix $errors placeholder secret(s) in $env_file before deploying." >&2
    exit 1
  fi
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host)
      DEPLOY_HOST_OVERRIDE="${2:-}"
      shift 2
      ;;
    --user)
      DEPLOY_USER="${2:-}"
      shift 2
      ;;
    --port)
      DEPLOY_PORT="${2:-}"
      shift 2
      ;;
    --ssh-key)
      SSH_KEY="${2:-}"
      shift 2
      ;;
    --env-file)
      ENV_FILE="${2:-}"
      shift 2
      ;;
    --tf-dir)
      TF_DIR="${2:-}"
      shift 2
      ;;
    --app-root)
      APP_ROOT="${2:-}"
      shift 2
      ;;
    --service)
      SERVICE_NAME="${2:-}"
      shift 2
      ;;
    --release-id)
      RELEASE_ID="${2:-}"
      shift 2
      ;;
    --skip-build)
      SKIP_BUILD=1
      shift
      ;;
    --skip-public-verify)
      VERIFY_PUBLIC=0
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage
      exit 2
      ;;
  esac
done

if [[ ! -f "$SSH_KEY" ]]; then
  echo "SSH key not found: $SSH_KEY" >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Env file not found: $ENV_FILE" >&2
  exit 1
fi

reject_placeholder_secrets "$ENV_FILE"
"$ROOT_DIR/tools/validate_bot_env.sh" --env-file "$ENV_FILE"

DEPLOY_HOST="$DEPLOY_HOST_OVERRIDE"
if [[ -z "$DEPLOY_HOST" ]]; then
  if ! command -v terraform >/dev/null 2>&1; then
    echo "terraform is required to resolve deploy host automatically" >&2
    exit 1
  fi
  DEPLOY_HOST="$(terraform -chdir="$TF_DIR" output -raw public_ip)"
fi

if [[ -z "$DEPLOY_HOST" ]]; then
  echo "Unable to determine deploy host" >&2
  exit 1
fi

BOT_GATEWAY_PORT_VALUE="$(read_env_value BOT_GATEWAY_PORT "$ENV_FILE")"
if [[ -z "$BOT_GATEWAY_PORT_VALUE" ]]; then
  BOT_GATEWAY_PORT_VALUE="8090"
fi

if [[ "$SKIP_BUILD" -ne 1 ]]; then
  echo "==> preflight bot-gateway"
  BOT_ENV_FILE="$ENV_FILE" "$ROOT_DIR/tools/preflight_bot_gateway.sh" --env-file "$ENV_FILE"
fi

SSH_TARGET="${DEPLOY_USER}@${DEPLOY_HOST}"
SSH_OPTS=(-i "$SSH_KEY" -p "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new)
SCP_OPTS=(-i "$SSH_KEY" -P "$DEPLOY_PORT" -o StrictHostKeyChecking=accept-new)
RSYNC_RSH="ssh -i $SSH_KEY -p $DEPLOY_PORT -o StrictHostKeyChecking=accept-new"

TMP_RELEASE_DIR="$ROOT_DIR/.tmp/bot-gateway-release"
rm -rf "$TMP_RELEASE_DIR"
mkdir -p "$TMP_RELEASE_DIR"
cp "$ROOT_DIR/bot-gateway/package.json" "$TMP_RELEASE_DIR/"
cp -R "$ROOT_DIR/bot-gateway/dist" "$TMP_RELEASE_DIR/"

ssh "${SSH_OPTS[@]}" "$SSH_TARGET" "mkdir -p '$APP_ROOT/releases/$RELEASE_ID' '$APP_ROOT/shared' '$APP_ROOT/shared/data'"

rsync -az --delete -e "$RSYNC_RSH" "$TMP_RELEASE_DIR/" "$SSH_TARGET:$APP_ROOT/releases/$RELEASE_ID/"
scp "${SCP_OPTS[@]}" "$ENV_FILE" "$SSH_TARGET:$APP_ROOT/shared/.env.bot"

ssh "${SSH_OPTS[@]}" "$SSH_TARGET" \
  "APP_ROOT='$APP_ROOT' RELEASE_ID='$RELEASE_ID' SERVICE_NAME='$SERVICE_NAME' BOT_GATEWAY_PORT='$BOT_GATEWAY_PORT_VALUE' bash -s" <<'REMOTE'
set -euo pipefail

command -v node >/dev/null 2>&1 || { echo "node is required on the remote host" >&2; exit 1; }
command -v systemctl >/dev/null 2>&1 || { echo "systemd is required on the remote host" >&2; exit 1; }

ln -sfn "$APP_ROOT/releases/$RELEASE_ID" "$APP_ROOT/current"
mkdir -p "$APP_ROOT/shared/data"

sudo tee "/etc/systemd/system/${SERVICE_NAME}.service" >/dev/null <<SYSTEMD
[Unit]
Description=WhenWeMeet Telegram bot gateway
After=network.target

[Service]
Type=simple
WorkingDirectory=$APP_ROOT/current
EnvironmentFile=$APP_ROOT/shared/.env.bot
Environment=BOT_STATE_FILE_PATH=$APP_ROOT/shared/data/bot-state.json
Environment=BOT_WEBHOOK_DEDUPE_FILE_PATH=$APP_ROOT/shared/data/bot-dedupe.json
ExecStart=/usr/bin/env node dist/index.js
Restart=always
RestartSec=3
User=root

[Install]
WantedBy=multi-user.target
SYSTEMD

sudo systemctl daemon-reload
sudo systemctl enable "$SERVICE_NAME" >/dev/null
sudo systemctl restart "$SERVICE_NAME"
sleep 2
curl -fsS "http://127.0.0.1:${BOT_GATEWAY_PORT}/healthz" >/dev/null
REMOTE

echo "Bot gateway deployed to $SSH_TARGET"
echo "Health verified on remote loopback port $BOT_GATEWAY_PORT_VALUE"
if [[ "$VERIFY_PUBLIC" -eq 1 ]]; then
  echo "==> verify public bot surface"
  BOT_ENV_FILE="$ENV_FILE" "$ROOT_DIR/tools/verify_bot_public_surface.sh"
fi
echo "Next operator steps:"
echo "  1. Run ./tools/set_telegram_webhook.sh with BOT_ENV_FILE=$ENV_FILE"
echo "  2. Run ./tools/register_telegram_commands.sh with BOT_ENV_FILE=$ENV_FILE"
