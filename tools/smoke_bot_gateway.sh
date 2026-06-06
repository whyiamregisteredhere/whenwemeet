#!/usr/bin/env bash
set -euo pipefail
PORT="${BOT_GATEWAY_PORT:-8090}"
curl -fsS "http://127.0.0.1:${PORT}/healthz"
