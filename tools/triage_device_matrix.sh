#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

usage() {
  cat <<'USAGE'
Usage: ./tools/triage_device_matrix.sh <playwright args...>

Runs a targeted Playwright triage pass with the repo's device matrix enabled.

Examples:
  ./tools/triage_device_matrix.sh e2e/mobile-recovery-smoke.spec.ts
  ./tools/triage_device_matrix.sh e2e/event-state-visibility.spec.ts -g "mobile keeps only relevant controls"

This is for UI triage, not the main release gate.
USAGE
}

if [[ $# -eq 0 ]]; then
  usage
  exit 2
fi

cd "$ROOT_DIR/frontend"
PW_DEVICE_MATRIX=1 npx playwright test "$@"
