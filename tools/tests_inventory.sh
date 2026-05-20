#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> Browser inventory verification from: $ROOT_DIR"
echo "This is broader than the release gate and may catch stale UI-contract drift."

cd "$ROOT_DIR/frontend"
if command -v npx >/dev/null 2>&1; then
  npx playwright install chromium
fi
npm run test:e2e:inventory
