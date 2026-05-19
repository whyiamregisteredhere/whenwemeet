#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PYTHON_BIN="${PYTHON_BIN:-python3.11}"

if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
  if command -v python3 >/dev/null 2>&1; then
    PYTHON_BIN="python3"
  else
    echo "Missing required tool: python3.11 or python3" >&2
    exit 2
  fi
fi

echo "==> Release-confidence verification from: $ROOT_DIR"

echo
echo "==> backend-go tests"
(cd "$ROOT_DIR/backend-go" && go test ./...)

echo
echo "==> backend-python tests"
(cd "$ROOT_DIR/backend-python" && "$PYTHON_BIN" -m pytest -q)

echo
echo "==> frontend unit tests"
(cd "$ROOT_DIR/frontend" && npm test -- --run)

echo
echo "==> frontend production build"
(cd "$ROOT_DIR/frontend" && npm run build)

echo
echo "==> core lifecycle smoke"
(cd "$ROOT_DIR" && bash ./tools/smoke_core_lifecycle.sh)

echo
echo "==> mobile recovery smoke"
(cd "$ROOT_DIR" && bash ./tools/smoke_mobile_recovery.sh)

echo
echo "Release-confidence verification passed."
