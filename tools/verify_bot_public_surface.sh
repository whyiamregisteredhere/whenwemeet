#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${BOT_ENV_FILE:-${ENV_FILE:-$ROOT/deploy/.env.bot}}"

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

if [[ "${1:-}" == "--env-file" ]]; then
  ENV_FILE="${2:-}"
fi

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
    "claim_recovery_ready": body.get("claim_recovery_ready")
}))
PY
