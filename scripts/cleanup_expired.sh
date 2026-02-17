#!/usr/bin/env bash
set -euo pipefail

MODE="${1:-go}"

case "$MODE" in
  go)
    cd "$(dirname "$0")/../backend-go"
    go run ./cmd/server cleanup
    ;;
  python)
    cd "$(dirname "$0")/../backend-python"
    python3.11 -m app.db.migrate cleanup
    ;;
  *)
    echo "Usage: $0 [go|python]" >&2
    exit 1
    ;;
esac
