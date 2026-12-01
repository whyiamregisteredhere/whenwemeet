#!/usr/bin/env bash
set -u

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_E2E=1
RUN_EDGE=1
INSTALL_BROWSERS=1
RUN_INVENTORY=0
FAILURES=0

usage() {
  cat <<'USAGE'
Usage: ./tools/tests.sh [options]

Runs the reliable default test gate:
  1) backend-go (go test ./...)
  2) backend-python (pytest -q)
  3) Cloudflare Pages Functions tests (node --test functions/tests)
  4) frontend unit tests (vitest)
  5) frontend E2E contracts (Playwright, mocked API)
  6) frontend E2E on the real stack (Playwright + Pages Functions + local D1,
     iPhone/Android/iPad/desktop; see docs/UI_TEST_STRATEGY.md)

For a sharper ship/no-ship gate that follows the real user lifecycle, use:
  ./tools/tests_release.sh

For the full browser inventory/drift discovery surface, use:
  ./tools/tests_inventory.sh

Options:
  --skip-e2e            Skip Playwright E2E tests (mocked and real stack)
  --skip-edge           Skip only the real-stack Playwright suite
  --inventory           Run full Playwright inventory instead of the curated contract suite
  --no-browser-install  Do not auto-install Playwright Chromium
  -h, --help            Show this help
USAGE
}

for arg in "$@"; do
  case "$arg" in
    --skip-edge)
      RUN_EDGE=0
      ;;
    --skip-e2e)
      RUN_E2E=0
      ;;
    --inventory)
      RUN_INVENTORY=1
      ;;
    --no-browser-install)
      INSTALL_BROWSERS=0
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      usage
      exit 2
      ;;
  esac
done

echo "==> Running tests from: $ROOT_DIR"

run_step() {
  local name="$1"
  local cmd="$2"
  echo
  echo "==> $name"
  if bash -lc "$cmd"; then
    echo "[OK] $name"
  else
    echo "[FAIL] $name"
    FAILURES=$((FAILURES + 1))
  fi
}

if ! command -v go >/dev/null 2>&1; then
  echo "Missing required tool: go" >&2
  exit 2
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "Missing required tool: npm" >&2
  exit 2
fi

PYTHON_BIN="${PYTHON_BIN:-python3.11}"
if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
  if command -v python3 >/dev/null 2>&1; then
    PYTHON_BIN="python3"
  else
    echo "Missing required tool: python3.11 or python3" >&2
    exit 2
  fi
fi

run_step "backend-go tests" "cd \"$ROOT_DIR/backend-go\" && go test ./..."
run_step "backend-python tests" "cd \"$ROOT_DIR/backend-python\" && \"$PYTHON_BIN\" -m pytest -q"
run_step "Pages Functions tests" "cd \"$ROOT_DIR\" && node --test functions/tests/*.test.mjs"
run_step "frontend unit tests" "cd \"$ROOT_DIR/frontend\" && npm test -- --run"

if [[ "$RUN_E2E" -eq 1 ]]; then
  if [[ "$INSTALL_BROWSERS" -eq 1 ]]; then
    run_step "frontend E2E browser install" "cd \"$ROOT_DIR/frontend\" && npx playwright install chromium webkit"
  fi
  if [[ "$RUN_INVENTORY" -eq 1 ]]; then
    run_step "frontend E2E inventory" "cd \"$ROOT_DIR/frontend\" && npm run test:e2e:inventory"
  else
    run_step "frontend E2E contracts" "cd \"$ROOT_DIR/frontend\" && npm run test:e2e:contracts"
  fi
  if [[ "$RUN_EDGE" -eq 1 ]]; then
    run_step "frontend E2E real stack" "cd \"$ROOT_DIR/frontend\" && npm run test:e2e:edge"
  fi
fi

echo
if [[ "$FAILURES" -eq 0 ]]; then
  echo "All requested test suites passed."
  exit 0
fi

echo "$FAILURES test suite(s) failed."
exit 1
