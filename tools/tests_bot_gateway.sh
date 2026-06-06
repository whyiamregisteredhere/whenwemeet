#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/bot-gateway"
npm test
npm run build
cd "$ROOT"
./tools/smoke_bot_gateway_local_flow.sh
