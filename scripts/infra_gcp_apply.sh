#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TF_DIR="$ROOT_DIR/infra/gcp-free-tier"

PROJECT_ID="${PROJECT_ID:-${GOOGLE_CLOUD_PROJECT:-}}"
REGION="${REGION:-us-central1}"
ZONE="${ZONE:-us-central1-a}"
PROJECT_NAME="${PROJECT_NAME:-whenwemeet}"
MACHINE_TYPE="${MACHINE_TYPE:-e2-micro}"
ROOT_DISK_GB="${ROOT_DISK_GB:-20}"
NETWORK_NAME="${NETWORK_NAME:-default}"
SSH_PUBLIC_KEY_PATH="${SSH_PUBLIC_KEY_PATH:-}"
SSH_USERNAME="${SSH_USERNAME:-ubuntu}"
SSH_CIDR="${SSH_CIDR:-}"
WEB_CIDRS="${WEB_CIDRS:-0.0.0.0/0}"
APP_ROOT="${APP_ROOT:-/opt/whenwemeet}"
CREDENTIALS_PATH="${CREDENTIALS_PATH:-}"

usage() {
  cat <<'EOF'
Usage: scripts/infra_gcp_apply.sh [options]

Options:
  --project PROJECT_ID   GCP project id (default: $PROJECT_ID or gcloud config)
  --region REGION        GCP region (default: us-central1)
  --zone ZONE            GCP zone (default: us-central1-a)
  --project-name NAME    Resource prefix/tag (default: whenwemeet)
  --machine-type TYPE    VM type (default: e2-micro)
  --disk-gb SIZE         Root disk size in GB (default: 20)
  --network NAME         VPC network (default: default)
  --ssh-key PATH         SSH public key path (default: ~/.ssh/id_ed25519.pub)
  --ssh-user USER        SSH username (default: ubuntu)
  --ssh-cidr CIDR        CIDR allowed for SSH (default: current IP/32)
  --web-cidrs LIST       Comma-separated CIDRs allowed to reach origin 80/443 (default: 0.0.0.0/0)
  --app-root PATH        App root on VM (default: /opt/whenwemeet)
  --credentials PATH     GOOGLE_APPLICATION_CREDENTIALS path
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
    --zone)
      ZONE="${2:-}"
      shift 2
      ;;
    --project-name)
      PROJECT_NAME="${2:-}"
      shift 2
      ;;
    --machine-type)
      MACHINE_TYPE="${2:-}"
      shift 2
      ;;
    --disk-gb)
      ROOT_DISK_GB="${2:-}"
      shift 2
      ;;
    --network)
      NETWORK_NAME="${2:-}"
      shift 2
      ;;
    --ssh-key)
      SSH_PUBLIC_KEY_PATH="${2:-}"
      shift 2
      ;;
    --ssh-user)
      SSH_USERNAME="${2:-}"
      shift 2
      ;;
    --ssh-cidr)
      SSH_CIDR="${2:-}"
      shift 2
      ;;
    --web-cidrs)
      WEB_CIDRS="${2:-}"
      shift 2
      ;;
    --app-root)
      APP_ROOT="${2:-}"
      shift 2
      ;;
    --credentials)
      CREDENTIALS_PATH="${2:-}"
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

if ! command -v terraform >/dev/null 2>&1; then
  echo "terraform is required but not found in PATH" >&2
  exit 1
fi

if [[ -z "$PROJECT_ID" ]] && command -v gcloud >/dev/null 2>&1; then
  PROJECT_ID="$(gcloud config get-value project --quiet 2>/dev/null || true)"
fi

if [[ -z "$PROJECT_ID" ]]; then
  echo "GCP project id is required. Use --project or set PROJECT_ID/GOOGLE_CLOUD_PROJECT." >&2
  exit 1
fi

if [[ -z "$SSH_PUBLIC_KEY_PATH" ]]; then
  SSH_PUBLIC_KEY_PATH="$HOME/.ssh/id_ed25519.pub"
fi

if [[ ! -f "$SSH_PUBLIC_KEY_PATH" ]]; then
  echo "SSH public key file not found: $SSH_PUBLIC_KEY_PATH" >&2
  exit 1
fi

if [[ -n "$CREDENTIALS_PATH" ]]; then
  if [[ ! -f "$CREDENTIALS_PATH" ]]; then
    echo "Credentials file not found: $CREDENTIALS_PATH" >&2
    exit 1
  fi
  export GOOGLE_APPLICATION_CREDENTIALS="$CREDENTIALS_PATH"
fi

if [[ -z "$SSH_CIDR" ]]; then
  CURRENT_IP="$(curl -fsS https://api.ipify.org || true)"
  if [[ -z "$CURRENT_IP" ]]; then
    echo "Unable to auto-detect public IP. Pass --ssh-cidr explicitly." >&2
    exit 1
  fi
  SSH_CIDR="${CURRENT_IP}/32"
fi

SSH_PUBLIC_KEY="$(cat "$SSH_PUBLIC_KEY_PATH")"
WEB_CIDRS_JSON="$(
  python3 - <<'PY' "$WEB_CIDRS"
import json
import sys

raw = [item.strip() for item in sys.argv[1].split(",") if item.strip()]
if not raw:
    raw = ["0.0.0.0/0"]
print(json.dumps(raw))
PY
)"

terraform -chdir="$TF_DIR" init
terraform -chdir="$TF_DIR" apply -auto-approve \
  -var="project_id=${PROJECT_ID}" \
  -var="region=${REGION}" \
  -var="zone=${ZONE}" \
  -var="project_name=${PROJECT_NAME}" \
  -var="machine_type=${MACHINE_TYPE}" \
  -var="root_disk_gb=${ROOT_DISK_GB}" \
  -var="network_name=${NETWORK_NAME}" \
  -var="allowed_ssh_cidr=${SSH_CIDR}" \
  -var="allowed_web_cidrs=${WEB_CIDRS_JSON}" \
  -var="ssh_username=${SSH_USERNAME}" \
  -var="ssh_public_key=${SSH_PUBLIC_KEY}" \
  -var="app_root=${APP_ROOT}"

echo
echo "Infrastructure ready:"
terraform -chdir="$TF_DIR" output
