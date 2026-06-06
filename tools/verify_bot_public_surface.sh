#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${BOT_ENV_FILE:-${ENV_FILE:-$ROOT/deploy/.env.bot}}"
DRY_RUN=0

usage() {
  cat <<'EOF'
Usage: ./tools/verify_bot_public_surface.sh [--env-file PATH]

Verifies that BOT_PUBLIC_BASE_URL serves the expected public health surface.
This is intended to catch DNS / TLS / reverse-proxy mistakes before Telegram
webhook registration.
EOF
}

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  usage
  exit 0
fi

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      ENV_FILE="${2:-}"
      shift 2
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage
      exit 2
      ;;
  esac
done

"$ROOT/tools/validate_bot_env.sh" --env-file "$ENV_FILE" --require-public-url

read_env_value() {
  local key="$1"
  local file="$2"
  awk -F= -v k="$key" '$1 == k { sub(/^[^=]*=/, "", $0); print $0; exit }' "$file"
}

PUBLIC_URL="$(read_env_value BOT_PUBLIC_BASE_URL "$ENV_FILE")"
PUBLIC_URL="${PUBLIC_URL#\"}" ; PUBLIC_URL="${PUBLIC_URL%\"}"
PUBLIC_URL="${PUBLIC_URL#\'}" ; PUBLIC_URL="${PUBLIC_URL%\'}"
PUBLIC_URL="${PUBLIC_URL%/}"

HEALTH_URL="${PUBLIC_URL}/healthz"
READY_URL="${PUBLIC_URL}/readyz"
WEBHOOK_URL="${PUBLIC_URL}/telegram/webhook"
OPS_STATUS_URL="${PUBLIC_URL}/ops/telegram/events/demo/status-preview"

if [[ "$DRY_RUN" -eq 1 ]]; then
  python3 - <<'PY' "$PUBLIC_URL" "$HEALTH_URL" "$READY_URL" "$WEBHOOK_URL" "$OPS_STATUS_URL"
import json, sys
print(json.dumps({
    "dry_run": True,
    "public_url": sys.argv[1],
    "health_url": sys.argv[2],
    "ready_url": sys.argv[3],
    "webhook_url": sys.argv[4],
    "ops_status_url": sys.argv[5]
}))
PY
  exit 0
fi

HEALTH_BODY="$(curl -fsS "$HEALTH_URL")"
READY_BODY="$(curl -fsS "$READY_URL")"

echo "$HEALTH_BODY" | grep -q '"ok"' || {
  echo "public healthz did not contain ok status"
  exit 1
}

echo "$READY_BODY" | grep -q '"status"' || {
  echo "public readyz did not contain status"
  exit 1
}
echo "$READY_BODY" | grep -q '"config_issues"' || {
  echo "public readyz did not contain config_issues"
  exit 1
}
echo "$READY_BODY" | grep -q '"ops_ready"' || {
  echo "public readyz did not contain ops_ready"
  exit 1
}
echo "$READY_BODY" | grep -q '"claim_recovery_ready"' || {
  echo "public readyz did not contain claim_recovery_ready"
  exit 1
}

WEBHOOK_STATUS="$(curl -s -o /tmp/bot_public_webhook_verify.out -w "%{http_code}" -X POST "$WEBHOOK_URL" -H 'Content-Type: application/json' -d '{}')"
if [[ "$WEBHOOK_STATUS" != "401" ]]; then
  echo "public webhook did not reject unauthorized request with 401; got $WEBHOOK_STATUS"
  cat /tmp/bot_public_webhook_verify.out
  exit 1
fi

OPS_STATUS="$(curl -s -o /tmp/bot_public_ops_verify.out -w "%{http_code}" -X POST "$OPS_STATUS_URL")"
if [[ "$OPS_STATUS" != "401" ]]; then
  echo "public ops endpoint did not reject unauthorized request with 401; got $OPS_STATUS"
  cat /tmp/bot_public_ops_verify.out
  exit 1
fi

python3 - <<'PY' "$PUBLIC_URL" "$READY_BODY"
import json, sys
public_url = sys.argv[1]
body = json.loads(sys.argv[2])
print(json.dumps({
    "ok": True,
    "public_url": public_url,
    "ready_status": body.get("status"),
    "config_issues": body.get("config_issues", []),
    "ops_ready": body.get("ops_ready"),
    "claim_recovery_ready": body.get("claim_recovery_ready"),
    "public_webhook_auth": "401",
    "public_ops_auth": "401"
}))
PY
