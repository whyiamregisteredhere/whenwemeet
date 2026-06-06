#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../bot-gateway"
npm ci
npm run build
npm test
