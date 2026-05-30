#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR/frontend"

PW_PORT=42179 npx playwright test e2e/state-validity-monkey.spec.ts
