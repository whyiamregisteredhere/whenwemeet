#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BOT_ENV_FILE="${BOT_ENV_FILE:-${ENV_FILE:-$ROOT/deploy/.env.bot}}"

require_public_url=0

usage() {
  cat <<'EOF'
Usage: ./tools/validate_bot_env.sh [--env-file PATH] [--require-public-url]

Checks that the Telegram bot env file exists and contains the minimum
required non-placeholder values for a safe runtime.
EOF
}

read_env_value() {
  local key="$1"
  local file="$2"
  awk -F= -v k="$key" '$1 == k { sub(/^[^=]*=/, "", $0); print $0; exit }' "$file"
}

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  usage
  exit 0
fi

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      BOT_ENV_FILE="${2:-}"
      shift 2
      ;;
    --require-public-url)
      require_public_url=1
      shift
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage
      exit 2
      ;;
  esac
done

if [[ ! -f "$BOT_ENV_FILE" ]]; then
  echo "Bot env file not found: $BOT_ENV_FILE" >&2
  exit 1
fi

required_keys=(
  TELEGRAM_WEBHOOK_SECRET
  TELEGRAM_BOT_TOKEN
  BOT_BACKEND_TOKEN
  BOT_OPS_TOKEN
  BOT_CLAIM_SECRET
)

placeholder_patterns=("change-me" "replace-me" "replace-with" "your-" "example.com")
errors=0

for key in "${required_keys[@]}"; do
  value="$(read_env_value "$key" "$BOT_ENV_FILE")"
  value="${value#\"}" ; value="${value%\"}"
  value="${value#\'}" ; value="${value%\'}"
  if [[ -z "$value" ]]; then
    echo "Missing required bot env key: $key" >&2
    errors=$((errors + 1))
    continue
  fi
  for pattern in "${placeholder_patterns[@]}"; do
    if [[ "$value" == *"$pattern"* ]]; then
      echo "Placeholder value detected for $key" >&2
      errors=$((errors + 1))
      break
    fi
  done
done

if [[ "$require_public_url" -eq 1 ]]; then
  public_url="$(read_env_value BOT_PUBLIC_BASE_URL "$BOT_ENV_FILE")"
  public_url="${public_url#\"}" ; public_url="${public_url%\"}"
  public_url="${public_url#\'}" ; public_url="${public_url%\'}"
  if [[ -z "$public_url" ]]; then
    echo "Missing required bot env key: BOT_PUBLIC_BASE_URL" >&2
    errors=$((errors + 1))
  elif [[ "$public_url" != https://* ]]; then
    echo "BOT_PUBLIC_BASE_URL must use https" >&2
    errors=$((errors + 1))
  fi
fi

if [[ $errors -gt 0 ]]; then
  echo "Bot env validation failed with $errors error(s)." >&2
  exit 1
fi

echo "Bot env validation passed: $BOT_ENV_FILE"
