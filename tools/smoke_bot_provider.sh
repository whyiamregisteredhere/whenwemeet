#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${BOT_ENV_FILE:-$ROOT_DIR/deploy/.env.bot}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "skip: bot env file not found at $ENV_FILE"
  exit 0
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

PROVIDER="${BOT_AI_PROVIDER:-disabled}"
MODEL="${BOT_AI_MODEL:-}"
TIMEOUT_MS="${BOT_AI_PROVIDER_TIMEOUT_MS:-8000}"
INPUT="${BOT_PROVIDER_SMOKE_INPUT:-create a vote next week evening America/Toronto 60 minutes}"
NOW_ISO="${BOT_PROVIDER_SMOKE_NOW_ISO:-2026-06-06T12:00:00Z}"

is_placeholder() {
  case "$1" in
    *change-me*|*replace-me*|*replace-with*|*your-*|*example.com*)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

case "$PROVIDER" in
  openai)
    if [[ -z "${OPENAI_API_KEY:-}" ]]; then
      echo "skip: BOT_AI_PROVIDER=openai but OPENAI_API_KEY is not set"
      exit 0
    fi
    if is_placeholder "$OPENAI_API_KEY"; then
      echo "error: BOT_AI_PROVIDER=openai but OPENAI_API_KEY is a placeholder" >&2
      exit 1
    fi
    ;;
  openrouter)
    if [[ -z "${OPENROUTER_API_KEY:-}" ]]; then
      echo "skip: BOT_AI_PROVIDER=openrouter but OPENROUTER_API_KEY is not set"
      exit 0
    fi
    if is_placeholder "$OPENROUTER_API_KEY"; then
      echo "error: BOT_AI_PROVIDER=openrouter but OPENROUTER_API_KEY is a placeholder" >&2
      exit 1
    fi
    ;;
  disabled|"")
    echo "skip: provider smoke disabled"
    exit 0
    ;;
  *)
    echo "unknown BOT_AI_PROVIDER: $PROVIDER" >&2
    exit 1
    ;;
esac

echo "==> provider smoke: $PROVIDER model=${MODEL:-unset}"

cd "$ROOT_DIR/bot-gateway"
node --loader ts-node/esm <<'NODE'
import { loadConfig } from './src/config.ts';
import { buildIntentProvider } from './src/providers/factory.ts';

const config = loadConfig(process.env);
const provider = buildIntentProvider(config);
if (!provider) {
  console.error('provider factory returned null');
  process.exit(1);
}

const input = process.env.BOT_PROVIDER_SMOKE_INPUT ?? 'create a vote next week evening America/Toronto 60 minutes';
const nowIso = process.env.BOT_PROVIDER_SMOKE_NOW_ISO ?? '2026-06-06T12:00:00Z';
const extracted = await provider.extractIntent({ text: input, nowIso });
console.log(JSON.stringify(extracted, null, 2));
if (typeof extracted !== 'object' || extracted === null) {
  console.error('provider returned non-object');
  process.exit(1);
}
if (!('rawText' in extracted)) {
  console.error('provider result missing rawText');
  process.exit(1);
}
NODE
