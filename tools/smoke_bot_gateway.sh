#!/usr/bin/env bash
set -euo pipefail
PORT="${BOT_GATEWAY_PORT:-8090}"
HEALTH="http://127.0.0.1:${PORT}/healthz"
READY="http://127.0.0.1:${PORT}/readyz"
WEBHOOK="http://127.0.0.1:${PORT}/telegram/webhook"
OPS_STATUS="http://127.0.0.1:${PORT}/ops/telegram/events/demo/status-preview"

curl -fsS "$HEALTH" >/dev/null
READY_BODY="$(curl -fsS "$READY" || true)"
if [[ -n "$READY_BODY" ]]; then
  echo "$READY_BODY" | grep -q '"provider_enabled"' || {
    echo "readyz missing provider_enabled field"
    exit 1
  }
  echo "$READY_BODY" | grep -q '"config_issues"' || {
    echo "readyz missing config_issues field"
    exit 1
  }
  echo "$READY_BODY" | grep -q '"ops_ready"' || {
    echo "readyz missing ops_ready field"
    exit 1
  }
  echo "$READY_BODY" | grep -q '"claim_recovery_ready"' || {
    echo "readyz missing claim_recovery_ready field"
    exit 1
  }
  echo "$READY_BODY" | grep -q '"kill_switches"' || {
    echo "readyz missing kill_switches field"
    exit 1
  }
fi
STATUS=$(curl -s -o /tmp/bot_webhook_smoke.out -w "%{http_code}" -X POST "$WEBHOOK" -H 'Content-Type: application/json' -d '{}')
if [ "$STATUS" != "401" ]; then
  echo "expected 401 from unauthorized webhook, got $STATUS"
  cat /tmp/bot_webhook_smoke.out
  exit 1
fi

OPS_STATUS_CODE=$(curl -s -o /tmp/bot_ops_smoke.out -w "%{http_code}" -X POST "$OPS_STATUS")
if [ "$OPS_STATUS_CODE" != "401" ]; then
  echo "expected 401 from unauthorized ops status preview, got $OPS_STATUS_CODE"
  cat /tmp/bot_ops_smoke.out
  exit 1
fi
