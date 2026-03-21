#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TF_DIR="${TF_DIR:-$ROOT_DIR/infra/gcp-free-tier}"
DEPLOY_HOST_OVERRIDE=""
DEPLOY_USER_OVERRIDE=""
DEPLOY_PORT_OVERRIDE=""
DEPLOY_SSH_KEY_OVERRIDE=""
ENV_FILE_OVERRIDE=""

usage() {
  cat <<'EOF'
Usage: ./tools/deploy_app.sh [options]

Deploys the application to the GCP VM.

Options:
  --host HOST       Override host instead of reading Terraform output
  --user USER       Override SSH user
  --port PORT       Override SSH port
  --ssh-key PATH    Override SSH private key
  --env-file PATH   Override production env file
  --tf-dir PATH     Override Terraform directory used to resolve public_ip
  -h, --help        Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host)
      DEPLOY_HOST_OVERRIDE="${2:-}"
      shift 2
      ;;
    --user)
      DEPLOY_USER_OVERRIDE="${2:-}"
      shift 2
      ;;
    --port)
      DEPLOY_PORT_OVERRIDE="${2:-}"
      shift 2
      ;;
    --ssh-key)
      DEPLOY_SSH_KEY_OVERRIDE="${2:-}"
      shift 2
      ;;
    --env-file)
      ENV_FILE_OVERRIDE="${2:-}"
      shift 2
      ;;
    --tf-dir)
      TF_DIR="${2:-}"
      shift 2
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

DEPLOY_HOST_VALUE="${DEPLOY_HOST_OVERRIDE:-}"
if [[ -z "$DEPLOY_HOST_VALUE" ]]; then
  if ! command -v terraform >/dev/null 2>&1; then
    echo "terraform is required to resolve deploy host automatically" >&2
    exit 2
  fi
  DEPLOY_HOST_VALUE="$(terraform -chdir="$TF_DIR" output -raw public_ip)"
fi

if [[ -z "$DEPLOY_HOST_VALUE" ]]; then
  echo "Unable to determine deploy host" >&2
  exit 1
fi

if [[ -n "$DEPLOY_USER_OVERRIDE" ]]; then
  export DEPLOY_USER="$DEPLOY_USER_OVERRIDE"
fi
if [[ -n "$DEPLOY_PORT_OVERRIDE" ]]; then
  export DEPLOY_PORT="$DEPLOY_PORT_OVERRIDE"
fi
if [[ -n "$DEPLOY_SSH_KEY_OVERRIDE" ]]; then
  export DEPLOY_SSH_KEY="$DEPLOY_SSH_KEY_OVERRIDE"
fi
if [[ -n "$ENV_FILE_OVERRIDE" ]]; then
  export ENV_FILE="$ENV_FILE_OVERRIDE"
fi

export DEPLOY_HOST="$DEPLOY_HOST_VALUE"
exec "$ROOT_DIR/scripts/release_prod.sh"
