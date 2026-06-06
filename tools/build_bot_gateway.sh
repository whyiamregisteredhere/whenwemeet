#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../bot-gateway"
npm install
npm run build
npm test
