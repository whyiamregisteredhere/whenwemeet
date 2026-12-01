#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE'
Usage: ./tools/start.sh

Runs the app locally on the same stack as production:
  - Cloudflare Pages Functions + a local D1 database (wrangler pages dev, port 8788)
  - the Vite dev server with hot reload (port 5173), proxying /api to port 8788

Open http://127.0.0.1:5173. The local database lives in .wrangler/ and is created
from db/schema_d1.sql on first run. Stop with Ctrl+C.
USAGE
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WRANGLER="$ROOT_DIR/node_modules/.bin/wrangler"
if [[ ! -x "$WRANGLER" ]]; then
  echo "Installing wrangler (repo root)..."
  (cd "$ROOT_DIR" && npm install --no-audit --no-fund)
fi
if [[ ! -d "$ROOT_DIR/frontend/node_modules" ]]; then
  (cd "$ROOT_DIR/frontend" && npm install --no-audit --no-fund)
fi

cd "$ROOT_DIR"
echo "==> applying db/schema_d1.sql to the local D1 database"
"$WRANGLER" d1 execute whenwemeet-db --local --file db/schema_d1.sql >/dev/null

# wrangler pages dev needs a build directory to serve; the Vite dev server serves the app.
[[ -f frontend/dist/index.html ]] || (cd frontend && npm run build >/dev/null)

echo "==> Pages Functions on http://127.0.0.1:8788"
"$WRANGLER" pages dev frontend/dist --ip 127.0.0.1 --port 8788 --show-interactive-dev-session=false &
WRANGLER_PID=$!
trap 'kill "$WRANGLER_PID" 2>/dev/null || true' EXIT INT TERM

echo "==> app on http://127.0.0.1:5173"
cd frontend
npx vite --host 127.0.0.1 --port 5173
