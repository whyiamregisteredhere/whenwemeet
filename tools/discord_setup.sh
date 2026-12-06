#!/usr/bin/env bash
# Discord bot setup (operator). See docs/DISCORD_BOT.md.
#   tools/discord_setup.sh register   register the /whenwemeet slash command with Discord
#   tools/discord_setup.sh schema     create the discord_* tables in production D1 (idempotent)
#   tools/discord_setup.sh secrets    store the three DISCORD_* values as Pages production secrets
#   tools/discord_setup.sh invite     print the bot install link and the Interactions Endpoint URL
# Reads DISCORD_APP_ID, DISCORD_PUBLIC_KEY, DISCORD_BOT_TOKEN, CLOUDFLARE_API_TOKEN and
# CLOUDFLARE_ACCOUNT_ID from the environment or deploy/.env.prod. Never prints secret values.
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/deploy/.env.prod}"
PROJECT="${PAGES_PROJECT:-whenwemeet}"
ORIGIN="${APP_ORIGIN:-https://whenwemeet.io}"
from_env_file() { [[ -f "$ENV_FILE" ]] && grep "^$1=" "$ENV_FILE" | cut -d= -f2- || true; }
need() {
  local value="${!1:-$(from_env_file "$1")}"
  [[ -n "$value" ]] || { echo "Missing $1 (env var or line in $ENV_FILE)" >&2; exit 2; }
  printf '%s' "$value"
}
cloudflare_env() {
  export CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
  CLOUDFLARE_API_TOKEN="$(need CLOUDFLARE_API_TOKEN)"
  CLOUDFLARE_ACCOUNT_ID="$(need CLOUDFLARE_ACCOUNT_ID)"
}

case "${1:-}" in
  register)
    APP_ID="$(need DISCORD_APP_ID)"
    BOT_TOKEN="$(need DISCORD_BOT_TOKEN)"
    # Server channels only (contexts 0), installed to servers (integration_types 0).
    curl -fsS -X PUT "https://discord.com/api/v10/applications/$APP_ID/commands" \
      -H "Authorization: Bot $BOT_TOKEN" -H 'Content-Type: application/json' \
      --data-binary @- >/dev/null <<'JSON'
[{
  "name": "whenwemeet",
  "description": "Find a time that works for this channel",
  "type": 1,
  "contexts": [0],
  "integration_types": [0],
  "options": [{ "type": 3, "name": "title", "description": "What are you planning?", "required": false, "max_length": 100 }]
}]
JSON
    echo "registered /whenwemeet (can take a minute to show up in Discord)"
    ;;
  schema)
    cloudflare_env
    sql="$(sed -n '/^-- DISCORD BOT/,$p' "$ROOT_DIR/db/schema_d1.sql" | grep -v '^--')"
    (cd "$ROOT_DIR" && npx --yes wrangler d1 execute whenwemeet-db --remote --command "$sql" >/dev/null)
    echo "discord tables ready in production D1"
    ;;
  secrets)
    cloudflare_env
    for name in DISCORD_APP_ID DISCORD_PUBLIC_KEY DISCORD_BOT_TOKEN; do
      need "$name" | (cd "$ROOT_DIR" && npx --yes wrangler pages secret put "$name" --project-name "$PROJECT" >/dev/null)
      echo "stored $name"
    done
    echo "secrets apply from the next production deployment"
    ;;
  invite)
    APP_ID="$(need DISCORD_APP_ID)"
    # View Channel (1024) + Send Messages (2048) + Embed Links (16384).
    echo "Install:  https://discord.com/oauth2/authorize?client_id=$APP_ID&scope=bot%20applications.commands&permissions=19456"
    echo "Interactions Endpoint URL (Developer Portal > General Information): $ORIGIN/api/discord"
    ;;
  *)
    sed -n 2,8p "$0" | sed 's/^# \{0,1\}//'
    [[ "${1:-}" =~ ^(-h|--help|)$ ]] || exit 2
    ;;
esac
