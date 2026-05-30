#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FRONTEND_DIR="$ROOT_DIR/frontend"
RUN_BUILD=0

usage() {
  cat <<USAGE
Usage: ./tools/smoke_core_lifecycle.sh [--build]

Runs the smallest browser-backed safety net for real user flow:
- create flow interruption + reload recovery
- organizer open event
- multi-participant join + vote
- organizer finalize
- locked-state reload validation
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
PW_PORT=42173 npx playwright test e2e/core-lifecycle-smoke.spec.ts

if [[ "$RUN_BUILD" -eq 1 ]]; then
  npm run build
fi
