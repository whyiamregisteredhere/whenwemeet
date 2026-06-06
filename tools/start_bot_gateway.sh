#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [[ -f "${BOT_ENV_FILE:-$ROOT/deploy/.env.bot}" ]]; then
  BOT_ENV_FILE="${BOT_ENV_FILE:-$ROOT/deploy/.env.bot}" "$ROOT/tools/validate_bot_env.sh" --env-file "${BOT_ENV_FILE:-$ROOT/deploy/.env.bot}"
fi
cd "$ROOT/bot-gateway"
npm ci
npm run build
exec node dist/index.js
