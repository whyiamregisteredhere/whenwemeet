#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-}"
REGION="${REGION:-us-central1}"
REPO="${REPO:-whenwemeet}"

usage() {
  cat <<'EOF'
Usage: scripts/registry_gcp_setup.sh [options]

Options:
  --project PROJECT_ID   GCP project id (required)
  --region REGION        Artifact Registry region (default: us-central1)
  --repo NAME            Repository name (default: whenwemeet)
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

if ! command -v gcloud >/dev/null 2>&1; then
  echo "gcloud is required but not found in PATH" >&2
  exit 1
fi

if ! gcloud artifacts repositories describe "$REPO" --project "$PROJECT_ID" --location "$REGION" >/dev/null 2>&1; then
  gcloud artifacts repositories create "$REPO" \
    --project "$PROJECT_ID" \
    --location "$REGION" \
    --repository-format docker \
    --description "whenwemeet container images"
fi

gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet

echo "Artifact Registry ready: ${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}"
