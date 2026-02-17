#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INCLUDE_PYTHON=0
DETACH=1
BUILD_ON_START=0

usage() {
  cat <<'EOF'
Usage: ./tools/start.sh [options]

Stops existing local Docker Compose services, then starts local stack.

Options:
  --with-python   Include backend-python service/profile
  --foreground    Run compose in foreground (default: detached)
  --build         Build images before starting
  -h, --help      Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --with-python)
      INCLUDE_PYTHON=1
      shift
      ;;
    --foreground)
      DETACH=0
      shift
      ;;
    --build)
      BUILD_ON_START=1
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

if [[ ! -f "$ROOT_DIR/.env" ]]; then
  if [[ -f "$ROOT_DIR/.env.example" ]]; then
    cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
    echo "Created $ROOT_DIR/.env from .env.example"
  else
    echo "Missing $ROOT_DIR/.env and .env.example" >&2
    exit 2
  fi
fi

COMPOSE_CMD=(docker compose)
if [[ "$INCLUDE_PYTHON" -eq 1 ]]; then
  COMPOSE_CMD+=(--profile python)
fi

echo "Stopping existing local services ..."
"${COMPOSE_CMD[@]}" -f "$ROOT_DIR/docker-compose.yml" down --remove-orphans

echo "Starting local services ..."
UP_ARGS=(-f "$ROOT_DIR/docker-compose.yml" up)
if [[ "$BUILD_ON_START" -eq 1 ]]; then
  UP_ARGS+=(--build)
fi
if [[ "$DETACH" -eq 1 ]]; then
  UP_ARGS+=(-d)
fi
"${COMPOSE_CMD[@]}" "${UP_ARGS[@]}"

if [[ "$DETACH" -eq 1 ]]; then
  echo
  echo "Local services started:"
  echo "  Frontend: http://localhost:5173"
  echo "  API health: http://localhost:8080/healthz"
  if [[ "$INCLUDE_PYTHON" -eq 1 ]]; then
    echo "  Python API health: http://localhost:8081/healthz"
  fi
  echo
  echo "Use 'docker compose -f \"$ROOT_DIR/docker-compose.yml\" logs -f' to view logs."
fi
