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

is_placeholder() {
  local value="$1"
  local pattern
  for pattern in "${placeholder_patterns[@]}"; do
    if [[ "$value" == *"$pattern"* ]]; then
      return 0
    fi
  done
  return 1
}

for key in "${required_keys[@]}"; do
  value="$(read_env_value "$key" "$BOT_ENV_FILE")"
  value="${value#\"}" ; value="${value%\"}"
  value="${value#\'}" ; value="${value%\'}"
  if [[ -z "$value" ]]; then
    echo "Missing required bot env key: $key" >&2
    errors=$((errors + 1))
    continue
  fi
  if is_placeholder "$value"; then
    echo "Placeholder value detected for $key" >&2
    errors=$((errors + 1))
  fi
done

ai_provider="$(read_env_value BOT_AI_PROVIDER "$BOT_ENV_FILE")"
ai_provider="${ai_provider#\"}" ; ai_provider="${ai_provider%\"}"
ai_provider="${ai_provider#\'}" ; ai_provider="${ai_provider%\'}"
ai_provider="${ai_provider:-disabled}"

case "$ai_provider" in
  disabled)
    ;;
  openai)
    openai_key="$(read_env_value OPENAI_API_KEY "$BOT_ENV_FILE")"
    openai_key="${openai_key#\"}" ; openai_key="${openai_key%\"}"
    openai_key="${openai_key#\'}" ; openai_key="${openai_key%\'}"
    if [[ -z "$openai_key" ]]; then
      echo "Missing required bot env key: OPENAI_API_KEY because BOT_AI_PROVIDER=openai" >&2
      errors=$((errors + 1))
    elif is_placeholder "$openai_key"; then
      echo "Placeholder value detected for OPENAI_API_KEY because BOT_AI_PROVIDER=openai" >&2
      errors=$((errors + 1))
    elif [[ "$openai_key" != sk-* ]]; then
      echo "OPENAI_API_KEY should start with sk- because BOT_AI_PROVIDER=openai" >&2
      errors=$((errors + 1))
    fi
    ;;
  openrouter)
    openrouter_key="$(read_env_value OPENROUTER_API_KEY "$BOT_ENV_FILE")"
    openrouter_key="${openrouter_key#\"}" ; openrouter_key="${openrouter_key%\"}"
    openrouter_key="${openrouter_key#\'}" ; openrouter_key="${openrouter_key%\'}"
    if [[ -z "$openrouter_key" ]]; then
      echo "Missing required bot env key: OPENROUTER_API_KEY because BOT_AI_PROVIDER=openrouter" >&2
      errors=$((errors + 1))
    elif is_placeholder "$openrouter_key"; then
      echo "Placeholder value detected for OPENROUTER_API_KEY because BOT_AI_PROVIDER=openrouter" >&2
      errors=$((errors + 1))
    elif [[ "$openrouter_key" != sk-or-* ]]; then
      echo "OPENROUTER_API_KEY should start with sk-or- because BOT_AI_PROVIDER=openrouter" >&2
      errors=$((errors + 1))
    fi
    ;;
  *)
    echo "Unsupported BOT_AI_PROVIDER: $ai_provider" >&2
    errors=$((errors + 1))
    ;;
esac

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
