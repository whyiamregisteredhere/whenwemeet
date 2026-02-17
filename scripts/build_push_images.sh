#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT_ID="${PROJECT_ID:-}"
REGION="${REGION:-us-central1}"
REPO="${REPO:-whenwemeet}"
TAG="${TAG:-}"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/deploy/.env.prod}"

usage() {
  cat <<'EOF'
Usage: scripts/build_push_images.sh [options]

Options:
  --project PROJECT_ID   GCP project id (required)
  --region REGION        Artifact Registry region (default: us-central1)
  --repo NAME            Repository name (default: whenwemeet)
  --tag TAG              Image tag (default: git short SHA or timestamp)
  --env-file PATH        Prod env file (default: deploy/.env.prod)
  -h, --help             Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project)
      PROJECT_ID="${2:-}"
      shift 2
      ;;
    --region)
      REGION="${2:-}"
      shift 2
      ;;
    --repo)
      REPO="${2:-}"
      shift 2
      ;;
    --tag)
      TAG="${2:-}"
      shift 2
      ;;
    --env-file)
      ENV_FILE="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage
      exit 1
      ;;
  esac
done

if [[ -z "$PROJECT_ID" ]]; then
  echo "--project is required" >&2
  exit 1
fi

if [[ -z "$TAG" ]]; then
  TAG="$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || date -u +%Y%m%d%H%M%S)"
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Env file not found: $ENV_FILE" >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "docker is required but not found in PATH" >&2
  exit 1
fi
if ! command -v gcloud >/dev/null 2>&1; then
  echo "gcloud is required but not found in PATH" >&2
  exit 1
fi

gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet

set -a
# shellcheck source=/dev/null
source "$ENV_FILE"
set +a

REGISTRY_HOST="${REGION}-docker.pkg.dev"
REPO_PATH="${REGISTRY_HOST}/${PROJECT_ID}/${REPO}"
BACKEND_GO_IMAGE="${REPO_PATH}/backend-go:${TAG}"
FRONTEND_IMAGE="${REPO_PATH}/frontend:${TAG}"

printf "Building backend image: %s\n" "$BACKEND_GO_IMAGE"
docker build -t "$BACKEND_GO_IMAGE" "$ROOT_DIR/backend-go"

printf "Building frontend image: %s\n" "$FRONTEND_IMAGE"
docker build \
  -t "$FRONTEND_IMAGE" \
  --build-arg VITE_API_BASE_URL="${VITE_API_BASE_URL:-}" \
  --build-arg VITE_APP_BASE_URL="${VITE_APP_BASE_URL:-}" \
  --build-arg VITE_ANALYTICS_ENABLED="${VITE_ANALYTICS_ENABLED:-false}" \
  --build-arg VITE_GA_MEASUREMENT_ID="${VITE_GA_MEASUREMENT_ID:-}" \
  --build-arg VITE_ANALYTICS_RESPECT_DNT="${VITE_ANALYTICS_RESPECT_DNT:-true}" \
  "$ROOT_DIR/frontend"

printf "Pushing images...\n"
docker push "$BACKEND_GO_IMAGE"
docker push "$FRONTEND_IMAGE"

update_env() {
  local key="$1"
  local value="$2"
  local file="$3"
  if grep -q "^${key}=" "$file"; then
    local tmp
    tmp="$(mktemp)"
    awk -v k="$key" -v v="$value" 'BEGIN{FS=OFS="="} $1==k{$0=k"="v} {print}' "$file" > "$tmp"
    mv "$tmp" "$file"
  else
    printf "\n%s=%s\n" "$key" "$value" >> "$file"
  fi
}

update_env "BACKEND_GO_IMAGE" "$BACKEND_GO_IMAGE" "$ENV_FILE"
update_env "FRONTEND_IMAGE" "$FRONTEND_IMAGE" "$ENV_FILE"

printf "Updated %s with image tags.\n" "$ENV_FILE"
printf "BACKEND_GO_IMAGE=%s\n" "$BACKEND_GO_IMAGE"
printf "FRONTEND_IMAGE=%s\n" "$FRONTEND_IMAGE"
