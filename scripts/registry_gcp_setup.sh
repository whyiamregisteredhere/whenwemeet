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

log() {
  echo "==> $*"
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

log "Using project: $PROJECT_ID"
log "Using region: $REGION"
log "Using repo: $REPO"

if ! command -v gcloud >/dev/null 2>&1; then
  echo "gcloud is required but not found in PATH" >&2
  exit 1
fi

ACTIVE_ACCOUNT="$(gcloud auth list --filter=status:ACTIVE --format="value(account)" 2>/dev/null || true)"
if [[ -z "$ACTIVE_ACCOUNT" ]]; then
  echo "No active gcloud account. Run: gcloud auth login" >&2
  exit 1
fi
log "Active gcloud account: $ACTIVE_ACCOUNT"

log "Ensuring required APIs are enabled"
gcloud services enable artifactregistry.googleapis.com cloudresourcemanager.googleapis.com \
  --project "$PROJECT_ID" \
  --quiet

log "Checking Artifact Registry repository..."
if ! gcloud artifacts repositories describe "$REPO" --project "$PROJECT_ID" --location "$REGION" >/dev/null 2>&1; then
  log "Repository not found. Creating..."
  gcloud artifacts repositories create "$REPO" \
    --project "$PROJECT_ID" \
    --location "$REGION" \
    --repository-format docker \
    --description "whenwemeet container images"
else
  log "Repository already exists."
fi

log "Configuring Docker auth for ${REGION}-docker.pkg.dev"
gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet

log "Artifact Registry ready: ${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}"
