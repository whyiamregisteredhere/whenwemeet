#!/usr/bin/env bash
# Writes frontend/dist/version.json with the release commit, so the live smoke can wait
# until the edge serves the new deployment before testing it.
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHA="${1:-$(git -C "$ROOT_DIR" rev-parse HEAD)}"
DIST="$ROOT_DIR/frontend/dist"
[[ -d "$DIST" ]] || { echo "Missing $DIST; build the frontend first." >&2; exit 1; }
printf '{"sha":"%s","built_at":"%s"}\n' "$SHA" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$DIST/version.json"
echo "Wrote $DIST/version.json for $SHA"
