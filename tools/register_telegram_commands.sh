#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${BOT_ENV_FILE:-$ROOT/deploy/.env.bot}"
DRY_RUN=0
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=1
fi
"$ROOT/tools/validate_bot_env.sh" --env-file "$ENV_FILE"
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
: "${TELEGRAM_BOT_TOKEN:?TELEGRAM_BOT_TOKEN is required}"

PAYLOAD='{
  "commands": [
    {"command": "help", "description": "Show how to create a scheduling poll"},
    {"command": "create", "description": "Create a scheduling poll from chat"},
    {"command": "cancel", "description": "Cancel the current draft"},
    {"command": "status", "description": "Show current poll status"},
    {"command": "top", "description": "Show top times for the current poll"},
    {"command": "claim", "description": "Recover your organizer link"}
  ]
}'

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "$PAYLOAD"
  exit 0
fi

curl -fsS "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setMyCommands" \
  -H 'Content-Type: application/json' \
  -d "$PAYLOAD"
