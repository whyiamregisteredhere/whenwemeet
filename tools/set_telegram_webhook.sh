#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${BOT_ENV_FILE:-$ROOT/deploy/.env.bot}"
DRY_RUN=0
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=1
fi
"$ROOT/tools/validate_bot_env.sh" --env-file "$ENV_FILE" --require-public-url
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
: "${TELEGRAM_BOT_TOKEN:?TELEGRAM_BOT_TOKEN is required}"
: "${BOT_PUBLIC_BASE_URL:?BOT_PUBLIC_BASE_URL is required}"
: "${TELEGRAM_WEBHOOK_SECRET:?TELEGRAM_WEBHOOK_SECRET is required}"
WEBHOOK_URL="${BOT_PUBLIC_BASE_URL%/}/telegram/webhook"

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "{\"dry_run\":true,\"action\":\"setWebhook\",\"url\":\"${WEBHOOK_URL}\"}"
  exit 0
fi

curl -fsS "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook" \
  -H 'Content-Type: application/json' \
  -d "{\"url\":\"${WEBHOOK_URL}\",\"secret_token\":\"${TELEGRAM_WEBHOOK_SECRET}\",\"allowed_updates\":[\"message\"]}" >/dev/null

INFO="$(curl -fsS "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getWebhookInfo")"
python3 - <<'PY' "$WEBHOOK_URL" "$INFO"
import json, sys
expected = sys.argv[1]
payload = json.loads(sys.argv[2])
result = payload.get("result") or {}
actual = result.get("url") or ""
if actual != expected:
    raise SystemExit(f"Webhook URL mismatch: expected {expected!r}, got {actual!r}")
print(json.dumps({
    "ok": True,
    "url": actual,
    "pending_update_count": result.get("pending_update_count", 0),
    "last_error_date": result.get("last_error_date"),
    "last_error_message": result.get("last_error_message")
}))
PY
