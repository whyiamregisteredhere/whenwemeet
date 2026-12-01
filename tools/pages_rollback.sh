#!/usr/bin/env bash
# Cloudflare Pages production deployment helper.
#   tools/pages_rollback.sh --current      print the live production deployment id
#   tools/pages_rollback.sh <deployment>   make that deployment live again (rollback)
# Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (env vars, or lines in deploy/.env.prod).
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/deploy/.env.prod}"
PROJECT="${PAGES_PROJECT:-whenwemeet}"
from_env_file() { [[ -f "$ENV_FILE" ]] && grep "^$1=" "$ENV_FILE" | cut -d= -f2- || true; }
TOKEN="${CLOUDFLARE_API_TOKEN:-$(from_env_file CLOUDFLARE_API_TOKEN)}"
ACCOUNT="${CLOUDFLARE_ACCOUNT_ID:-$(from_env_file CLOUDFLARE_ACCOUNT_ID)}"
[[ -n "$TOKEN" && -n "$ACCOUNT" ]] || { echo "Missing CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID" >&2; exit 2; }
API="https://api.cloudflare.com/client/v4/accounts/$ACCOUNT/pages/projects/$PROJECT/deployments"

case "${1:-}" in
  ""|-h|--help)
    sed -n 2,5p "$0" | sed 's/^# \{0,1\}//'
    ;;
  --current)
    curl -fsS "$API?env=production&per_page=1" -H "Authorization: Bearer $TOKEN" |
      python3 -c 'import json,sys; r=json.load(sys.stdin)["result"]; print(r[0]["id"] if r else "")'
    ;;
  *)
    echo "==> rolling back $PROJECT production to deployment $1"
    curl -fsS -X POST "$API/$1/rollback" -H "Authorization: Bearer $TOKEN" |
      python3 -c 'import json,sys; d=json.load(sys.stdin); print("rollback ok:", d["result"]["id"]) if d.get("success") else sys.exit(f"rollback failed: {d.get(\"errors\")}")'
    ;;
esac
