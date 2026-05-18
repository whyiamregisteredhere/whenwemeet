#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FRONTEND_DIR="$ROOT_DIR/frontend"
RUN_BUILD=0

usage() {
  cat <<USAGE
Usage: ./tools/smoke_create_event.sh [--build]

Runs the narrowest common create-flow checks:
- client API contract tests
- create page UI tests
- optional frontend production build
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --build)
      RUN_BUILD=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage
      exit 2
      ;;
  esac
done

cd "$FRONTEND_DIR"
npm test -- --run src/test/client-api.test.ts src/test/create-event-ui.test.tsx

if [[ "$RUN_BUILD" -eq 1 ]]; then
  npm run build
fi
