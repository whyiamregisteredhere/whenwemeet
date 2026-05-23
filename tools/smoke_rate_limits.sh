#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> worker rate-limit integration"
cd "$ROOT_DIR"
node --test functions/tests/rate-limit.integration.test.mjs functions/tests/rate-limit-abuse.test.mjs
