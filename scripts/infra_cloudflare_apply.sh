#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TF_DIR="$ROOT_DIR/infra/cloudflare"
VARS_FILE="${VARS_FILE:-}"
ZONE_ID="${ZONE_ID:-}"
ZONE_NAME="${ZONE_NAME:-whenwemeet.io}"

usage() {
  cat <<'USAGE'
Usage: scripts/infra_cloudflare_apply.sh [options]

Apply Cloudflare edge protections for whenwemeet.

Requirements:
  - CLOUDFLARE_API_TOKEN in env
  - zone id passed with --zone-id or tfvars file

Options:
  --zone-id ID        Cloudflare zone id
  --zone-name NAME    Zone hostname label (default: whenwemeet.io)
  --vars-file PATH    Terraform tfvars file
  -h, --help          Show this help
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --zone-id)
      ZONE_ID="${2:-}"
      shift 2
      ;;
    --zone-name)
      ZONE_NAME="${2:-}"
      shift 2
      ;;
    --vars-file)
      VARS_FILE="${2:-}"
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

if [[ -z "${CLOUDFLARE_API_TOKEN:-}" ]]; then
  echo "CLOUDFLARE_API_TOKEN is required in the environment." >&2
  exit 1
fi

terraform -chdir="$TF_DIR" init

TF_ARGS=()
if [[ -n "$VARS_FILE" ]]; then
  TF_ARGS+=( -var-file "$VARS_FILE" )
fi
if [[ -n "$ZONE_ID" ]]; then
  TF_ARGS+=( -var "zone_id=$ZONE_ID" )
fi
if [[ -n "$ZONE_NAME" ]]; then
  TF_ARGS+=( -var "zone_name=$ZONE_NAME" )
fi

terraform -chdir="$TF_DIR" apply "${TF_ARGS[@]}"
