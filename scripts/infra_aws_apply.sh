#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TF_DIR="$ROOT_DIR/infra/aws-free-tier"

PROJECT_NAME="${PROJECT_NAME:-timematch}"
AWS_REGION="${AWS_REGION:-us-east-1}"
INSTANCE_TYPE="${INSTANCE_TYPE:-t3.micro}"
ROOT_VOLUME_GB="${ROOT_VOLUME_GB:-20}"
SSH_PUBLIC_KEY_PATH="${SSH_PUBLIC_KEY_PATH:-}"
SSH_CIDR="${SSH_CIDR:-}"

usage() {
  cat <<'EOF'
Usage: scripts/infra_aws_apply.sh [options]

Options:
  --ssh-key PATH         Path to SSH public key file (default: ~/.ssh/id_ed25519.pub)
  --ssh-cidr CIDR        CIDR allowed for SSH (default: current public IP/32)
  --region REGION        AWS region (default: us-east-1)
  --project NAME         Project name tag/prefix (default: timematch)
  --instance-type TYPE   EC2 type (default: t3.micro)
  --volume-gb SIZE       Root disk size in GB (default: 20)
  -h, --help             Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --ssh-key)
      SSH_PUBLIC_KEY_PATH="${2:-}"
      shift 2
      ;;
    --ssh-cidr)
      SSH_CIDR="${2:-}"
      shift 2
      ;;
    --region)
      AWS_REGION="${2:-}"
      shift 2
      ;;
    --project)
      PROJECT_NAME="${2:-}"
      shift 2
      ;;
    --instance-type)
      INSTANCE_TYPE="${2:-}"
      shift 2
      ;;
    --volume-gb)
      ROOT_VOLUME_GB="${2:-}"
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

if [[ -z "$SSH_PUBLIC_KEY_PATH" ]]; then
  SSH_PUBLIC_KEY_PATH="$HOME/.ssh/id_ed25519.pub"
fi

if [[ ! -f "$SSH_PUBLIC_KEY_PATH" ]]; then
  echo "SSH public key file not found: $SSH_PUBLIC_KEY_PATH" >&2
  exit 1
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

terraform -chdir="$TF_DIR" init
terraform -chdir="$TF_DIR" apply -auto-approve \
  -var="aws_region=${AWS_REGION}" \
  -var="project_name=${PROJECT_NAME}" \
  -var="instance_type=${INSTANCE_TYPE}" \
  -var="root_volume_gb=${ROOT_VOLUME_GB}" \
  -var="allowed_ssh_cidr=${SSH_CIDR}" \
  -var="ssh_public_key=${SSH_PUBLIC_KEY}"

echo
echo "Infrastructure ready:"
terraform -chdir="$TF_DIR" output
