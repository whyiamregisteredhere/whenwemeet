#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FRONTEND_DIR="$ROOT_DIR/frontend"

usage() {
  cat <<USAGE
Usage: ./tools/smoke_performance.sh

Runs the small local perceived-speed smoke:
- create page shell visibility
- create success responsiveness
- event shell visibility
- participant vote feedback responsiveness
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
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
PW_PORT=42180 npx playwright test e2e/performance-smoke.spec.ts
