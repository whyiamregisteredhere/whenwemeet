#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./tools/post_bot_status_preview.sh EVENT_SLUG [status|top]

Posts a Telegram status preview through the bot ops endpoint.

Environment:
  BOT_GATEWAY_PORT   Local bot port override. Default: 8090
  BOT_OPS_TOKEN      Required bearer token for the bot ops endpoint
EOF
}

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  usage
  exit 0
fi

SLUG="${1:-}"
MODE="${2:-status}"
if [[ -z "$SLUG" ]]; then
  usage
  exit 1
fi
if [[ "$MODE" != "status" && "$MODE" != "top" ]]; then
  echo "mode must be 'status' or 'top'"
  exit 1
fi
if [[ -z "${BOT_OPS_TOKEN:-}" ]]; then
  echo "BOT_OPS_TOKEN is required"
  exit 1
fi

PORT="${BOT_GATEWAY_PORT:-8090}"
URL="http://127.0.0.1:${PORT}/ops/telegram/events/${SLUG}/status-preview"
curl -fsS -X POST "$URL" \
  -H "Authorization: Bearer ${BOT_OPS_TOKEN}" \
  -H "X-Bot-Status-Mode: ${MODE}"
echo
