#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${BOT_ENV_FILE:-${ENV_FILE:-$ROOT/deploy/.env.bot}}"
SKIP_BUILD=0

usage() {
  cat <<'EOF'
Usage: ./tools/preflight_bot_gateway.sh [options]

Runs the local preflight sequence for the Telegram bot:
  1. validate env
  2. run the bot confidence bundle
  3. dry-run the Telegram activation sequence

This does not deploy, register webhooks, or contact Telegram.

Options:
  --env-file PATH   Override bot env file
  --skip-build      Skip build/test step
  -h, --help        Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      ENV_FILE="${2:-}"
      shift 2
      ;;
    --skip-build)
      SKIP_BUILD=1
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

BOT_ENV_FILE="$ENV_FILE" "$ROOT/tools/validate_bot_env.sh" --env-file "$ENV_FILE" --require-public-url

if [[ "$SKIP_BUILD" -ne 1 ]]; then
  "$ROOT/tools/tests_bot_gateway.sh"
fi

BOT_ENV_FILE="$ENV_FILE" "$ROOT/tools/bootstrap_telegram_bot.sh" --env-file "$ENV_FILE" --dry-run

echo "Bot gateway preflight complete."
