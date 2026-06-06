#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${BOT_ENV_FILE:-${ENV_FILE:-$ROOT/deploy/.env.bot}}"
SKIP_COMMANDS=0
SKIP_WEBHOOK=0
DRY_RUN=0

usage() {
  cat <<'EOF'
Usage: ./tools/bootstrap_telegram_bot.sh [options]

Runs the safe public bring-up sequence for the Telegram bot:
  1. validate env
  2. verify public bot surface
  3. register webhook
  4. register Telegram commands

Options:
  --env-file PATH       Override bot env file
  --skip-webhook        Skip webhook registration
  --skip-commands       Skip Telegram command registration
  --dry-run             Print the activation sequence without live network calls
  -h, --help            Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      ENV_FILE="${2:-}"
      shift 2
      ;;
    --skip-webhook)
      SKIP_WEBHOOK=1
      shift
      ;;
    --skip-commands)
      SKIP_COMMANDS=1
      shift
      ;;
    --dry-run)
      DRY_RUN=1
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
BOT_ENV_FILE="$ENV_FILE" "$ROOT/tools/verify_bot_public_surface.sh" --env-file "$ENV_FILE" $([[ "$DRY_RUN" -eq 1 ]] && printf '%s' '--dry-run')

if [[ "$SKIP_WEBHOOK" -ne 1 ]]; then
  BOT_ENV_FILE="$ENV_FILE" "$ROOT/tools/set_telegram_webhook.sh" $([[ "$DRY_RUN" -eq 1 ]] && printf '%s' '--dry-run')
fi

if [[ "$SKIP_COMMANDS" -ne 1 ]]; then
  BOT_ENV_FILE="$ENV_FILE" "$ROOT/tools/register_telegram_commands.sh" $([[ "$DRY_RUN" -eq 1 ]] && printf '%s' '--dry-run')
fi

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "Telegram bot bootstrap dry-run complete."
else
  echo "Telegram bot bootstrap sequence complete."
fi
