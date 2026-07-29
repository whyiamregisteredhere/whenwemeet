#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TF_DIR="${TF_DIR:-$ROOT_DIR/infra/gcp-free-tier}"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/deploy/.env.prod}"
SSH_KEY="${SSH_KEY:-${DEPLOY_SSH_KEY:-}}"
PROJECT_ID="${PROJECT_ID:-${GOOGLE_CLOUD_PROJECT:-}}"
WAIT_TIMEOUT_SECONDS="${WAIT_TIMEOUT_SECONDS:-1800}"
WAIT_INTERVAL_SECONDS="${WAIT_INTERVAL_SECONDS:-10}"
SKIP_DB_WAIT=0

usage() {
  cat <<'EOF'
Usage: ./tools/deploy_prod_gcp.sh [options]

Waits for managed Cloud SQL to become RUNNABLE, then deploys the app to the GCP VM.

Options:
  --project PROJECT_ID     GCP project id (default: PROJECT_ID / GOOGLE_CLOUD_PROJECT / gcloud config)
  --env-file PATH          Production env file (default: deploy/.env.prod)
  --ssh-key PATH           SSH private key for VM access (default: SSH_KEY / DEPLOY_SSH_KEY)
  --tf-dir PATH            Terraform directory (default: infra/gcp-free-tier)
  --timeout-seconds N      Max wait for Cloud SQL readiness (default: 1800)
  --interval-seconds N     Poll interval while waiting (default: 10)
  --skip-db-wait           Skip Cloud SQL readiness check and deploy immediately
  -h, --help               Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project)
      PROJECT_ID="${2:-}"
      shift 2
      ;;
    --env-file)
      ENV_FILE="${2:-}"
      shift 2
      ;;
    --ssh-key)
      SSH_KEY="${2:-}"
      shift 2
      ;;
    --tf-dir)
      TF_DIR="${2:-}"
      shift 2
      ;;
    --timeout-seconds)
      WAIT_TIMEOUT_SECONDS="${2:-}"
      shift 2
      ;;
    --interval-seconds)
      WAIT_INTERVAL_SECONDS="${2:-}"
      shift 2
      ;;
    --skip-db-wait)
      SKIP_DB_WAIT=1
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

if ! command -v terraform >/dev/null 2>&1; then
  echo "terraform is required" >&2
  exit 1
fi

if ! command -v gcloud >/dev/null 2>&1; then
  echo "gcloud is required" >&2
  exit 1
fi

if [[ -z "$SSH_KEY" ]]; then
  echo "SSH key is required. Pass --ssh-key or set SSH_KEY / DEPLOY_SSH_KEY." >&2
  exit 1
fi

if [[ -z "$PROJECT_ID" ]]; then
  PROJECT_ID="$(gcloud config get-value project --quiet 2>/dev/null || true)"
fi

if [[ -z "$PROJECT_ID" ]]; then
  echo "Unable to determine GCP project. Pass --project or set PROJECT_ID." >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Env file not found: $ENV_FILE" >&2
  exit 1
fi

if [[ ! -f "$SSH_KEY" ]]; then
  echo "SSH key not found: $SSH_KEY" >&2
  exit 1
fi

# Reject placeholder / default secrets in the env file.
blocked_found=0
while IFS='=' read -r key value; do
  [[ -z "$key" || "$key" == \#* ]] && continue
  value="${value#\"}" ; value="${value%\"}"
  value="${value#\'}" ; value="${value%\'}"
  for pattern in "change-me" "replace-with" "your-" "example.com"; do
    if [[ "$value" == *"$pattern"* ]]; then
      echo "BLOCKED: $key contains placeholder '$pattern'. Rotate before deploying." >&2
      blocked_found=$((blocked_found + 1))
    fi
  done
done < "$ENV_FILE"
if [[ $blocked_found -gt 0 ]]; then
  echo "Fix $blocked_found placeholder secret(s) in $ENV_FILE. Hint: openssl rand -hex 32" >&2
  exit 1
fi

cloud_sql_enabled="$(terraform -chdir="$TF_DIR" output -raw cloud_sql_enabled 2>/dev/null || echo false)"
cloud_sql_instance_name=""
if [[ "$cloud_sql_enabled" == "true" ]]; then
  cloud_sql_instance_name="$(terraform -chdir="$TF_DIR" output -raw cloud_sql_instance_name 2>/dev/null || true)"
fi

if [[ "$SKIP_DB_WAIT" -eq 0 && "$cloud_sql_enabled" == "true" && -n "$cloud_sql_instance_name" ]]; then
  echo "Waiting for Cloud SQL instance '$cloud_sql_instance_name' to become RUNNABLE..."
  deadline=$(( $(date +%s) + WAIT_TIMEOUT_SECONDS ))
  while true; do
    state="$(gcloud sql instances describe "$cloud_sql_instance_name" --project "$PROJECT_ID" --format='value(state)' 2>/dev/null || true)"
    if [[ "$state" == "RUNNABLE" ]]; then
      echo "Cloud SQL is RUNNABLE."
      break
    fi
    if [[ -n "$state" ]]; then
      echo "Current Cloud SQL state: $state"
    else
      echo "Current Cloud SQL state: unavailable"
    fi
    if (( $(date +%s) >= deadline )); then
      echo "Timed out waiting for Cloud SQL to become RUNNABLE." >&2
      exit 1
    fi
    sleep "$WAIT_INTERVAL_SECONDS"
  done
fi

exec "$ROOT_DIR/tools/deploy_app.sh" \
  --tf-dir "$TF_DIR" \
  --env-file "$ENV_FILE" \
  --ssh-key "$SSH_KEY"
