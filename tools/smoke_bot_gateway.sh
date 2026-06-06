#!/usr/bin/env bash
set -euo pipefail
PORT="${BOT_GATEWAY_PORT:-8090}"
HEALTH="http://127.0.0.1:${PORT}/healthz"
READY="http://127.0.0.1:${PORT}/readyz"
WEBHOOK="http://127.0.0.1:${PORT}/telegram/webhook"

curl -fsS "$HEALTH" >/dev/null
curl -fsS "$READY" >/dev/null || true
STATUS=$(curl -s -o /tmp/bot_webhook_smoke.out -w "%{http_code}" -X POST "$WEBHOOK" -H 'Content-Type: application/json' -d '{}')
if [ "$STATUS" != "401" ]; then
  echo "expected 401 from unauthorized webhook, got $STATUS"
  cat /tmp/bot_webhook_smoke.out
  exit 1
fi
