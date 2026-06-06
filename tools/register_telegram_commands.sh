#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${BOT_ENV_FILE:-$ROOT/deploy/.env.bot}"
if [ ! -f "$ENV_FILE" ]; then
  echo "missing env file: $ENV_FILE" >&2
  exit 1
fi
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
: "${TELEGRAM_BOT_TOKEN:?TELEGRAM_BOT_TOKEN is required}"

PAYLOAD='{
  "commands": [
    {"command": "help", "description": "Show how to create a scheduling poll"},
    {"command": "cancel", "description": "Cancel the current draft"},
    {"command": "status", "description": "Show status for a poll slug"},
    {"command": "top", "description": "Show top times for a poll slug"},
    {"command": "claim", "description": "Claim a stored organizer link code"}
  ]
}'

curl -fsS "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setMyCommands" \
  -H 'Content-Type: application/json' \
  -d "$PAYLOAD"
