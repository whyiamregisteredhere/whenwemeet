#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./tools/e2e_edge_server.sh [--port PORT] [--no-build]

Serves the production stack locally for Playwright "edge" tests:
Cloudflare Pages Functions (functions/api/*) + a fresh local D1 database
created from db/schema_d1.sql + the built frontend, via `wrangler pages dev`.

This is the same code that runs on whenwemeet.io, unlike the default E2E
suite, which uses the mocked API in frontend/e2e/support/mockApi.ts.

Differences from production, on purpose:
  - rate limiting is off (RATE_LIMITS=off; covered by functions/tests)
  - Turnstile disabled (TURNSTILE_ENABLED unset)
  - database is wiped on every start

Options:
  --port PORT   Port to listen on (default: PW_EDGE_PORT or 8798)
  --no-build    Reuse the previous test build (builds if none exists)
  -h, --help    Show this help
EOF
}

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PW_EDGE_PORT:-8798}"
BUILD=1

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    --no-build) BUILD=0; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage; exit 2 ;;
  esac
done

# Outside the repo on purpose: wrangler searches parent folders for wrangler.toml and .env,
# and would otherwise pick up the production bindings and the operator's secrets.
STATE_DIR="${PW_EDGE_STATE_DIR:-${TMPDIR:-/tmp}/whenwemeet-e2e-edge}"
SITE_DIR="$STATE_DIR/site"
rm -rf "$STATE_DIR"
mkdir -p "$SITE_DIR"

# Test build goes to its own folder: frontend/dist must stay a production build
# (publish_prod.sh --skip-tests deploys it as is).
BUILD_DIR="${PW_EDGE_BUILD_DIR:-${TMPDIR:-/tmp}/whenwemeet-e2e-edge-dist}"
if [[ "$BUILD" -eq 1 || ! -f "$BUILD_DIR/index.html" ]]; then
  echo "==> building the production frontend bundle"
  (cd "$ROOT_DIR/frontend" && npx vite build --outDir "$BUILD_DIR" --emptyOutDir >/dev/null)
fi

# A throwaway Pages project: same Functions and build output, test-only bindings.
ln -s "$ROOT_DIR/functions" "$SITE_DIR/functions"
ln -s "$BUILD_DIR" "$SITE_DIR/dist"
cat > "$SITE_DIR/wrangler.toml" <<'EOF'
name = "whenwemeet-e2e"
compatibility_date = "2024-12-01"
pages_build_output_dir = "dist"

[[d1_databases]]
binding = "DB"
database_name = "whenwemeet-e2e"
database_id = "00000000-0000-0000-0000-000000000000"

[vars]
APP_ORIGIN = "http://127.0.0.1"
# Every test comes from 127.0.0.1; rate limits are covered by functions/tests.
RATE_LIMITS = "off"
EOF
printf 'E2E_EDGE=1\n' > "$SITE_DIR/.dev.vars"

export HOME="$ROOT_DIR/.wrangler-home"
mkdir -p "$HOME"
export WRANGLER_SEND_METRICS=false

# Run the local wrangler binary from the throwaway project dir so it picks up that wrangler.toml
# (npx --prefix would switch to the repo root and load the production config instead).
WRANGLER="$ROOT_DIR/node_modules/.bin/wrangler"
cd "$SITE_DIR"
echo "==> creating local D1 schema"
"$WRANGLER" d1 execute whenwemeet-e2e --local \
  --persist-to "$STATE_DIR/state" --file "$ROOT_DIR/db/schema_d1.sql" >/dev/null

echo "==> serving Pages + Functions on http://127.0.0.1:$PORT"
exec "$WRANGLER" pages dev \
  --ip 127.0.0.1 --port "$PORT" --persist-to "$STATE_DIR/state" --show-interactive-dev-session=false
