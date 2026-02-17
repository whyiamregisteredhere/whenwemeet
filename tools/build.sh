#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INCLUDE_PYTHON=0
NO_CACHE=0
PULL=0

usage() {
  cat <<'EOF'
Usage: ./tools/build.sh [options]

Rebuilds local frontend + backend Docker images.

Options:
  --with-python  Also build backend-python image
  --no-cache     Build images without using cache
  --pull         Always attempt to pull newer base images
  -h, --help     Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --with-python)
      INCLUDE_PYTHON=1
      shift
      ;;
    --no-cache)
      NO_CACHE=1
      shift
      ;;
    --pull)
      PULL=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage
      exit 2
      ;;
  esac
done

if ! command -v docker >/dev/null 2>&1; then
  echo "docker is required but not found in PATH" >&2
  exit 2
fi

COMPOSE_CMD=(docker compose)
if [[ "$INCLUDE_PYTHON" -eq 1 ]]; then
  COMPOSE_CMD+=(--profile python)
fi

BUILD_ARGS=(-f "$ROOT_DIR/docker-compose.yml" build frontend backend-go)
if [[ "$INCLUDE_PYTHON" -eq 1 ]]; then
  BUILD_ARGS+=(backend-python)
fi
if [[ "$NO_CACHE" -eq 1 ]]; then
  BUILD_ARGS+=(--no-cache)
fi
if [[ "$PULL" -eq 1 ]]; then
  BUILD_ARGS+=(--pull)
fi

echo "Building images ..."
"${COMPOSE_CMD[@]}" "${BUILD_ARGS[@]}"
echo "Build complete."
