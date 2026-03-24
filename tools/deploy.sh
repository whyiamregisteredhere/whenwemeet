#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WITH_APP=0
DEPLOY_HOST_OVERRIDE=""
DEPLOY_USER_OVERRIDE=""
INFRA_ARGS=()

usage() {
  cat <<'EOF'
Usage: ./tools/deploy.sh [options]

Legacy GCP compatibility wrapper for infrastructure/app deploy.

Prefer:
  ./tools/deploy_infra.sh
  ./tools/deploy_app.sh

Examples:
  ./tools/deploy.sh --project my-gcp-project --ssh-key ~/.ssh/id_ed25519.pub
  ./tools/deploy.sh --with-app

Optional:
  --with-app      After infra apply, deploy app release to provisioned host
  --host HOST     Override DEPLOY_HOST when used with --with-app
  --user USER     Override DEPLOY_USER when used with --with-app
  -h, --help      Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --with-app)
      WITH_APP=1
      shift
      ;;
    --host)
      DEPLOY_HOST_OVERRIDE="${2:-}"
      if [[ -z "$DEPLOY_HOST_OVERRIDE" ]]; then
        echo "--host requires a value" >&2
        exit 2
      fi
      shift 2
      ;;
    --user)
      DEPLOY_USER_OVERRIDE="${2:-}"
      if [[ -z "$DEPLOY_USER_OVERRIDE" ]]; then
        echo "--user requires a value" >&2
        exit 2
      fi
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      INFRA_ARGS+=("$1")
      shift
      ;;
  esac
done

"$ROOT_DIR/tools/deploy_infra.sh" "${INFRA_ARGS[@]}"

if [[ "$WITH_APP" -eq 1 ]]; then
  DEPLOY_HOST_VALUE="$DEPLOY_HOST_OVERRIDE"
  if [[ -z "$DEPLOY_HOST_VALUE" ]]; then
    if ! command -v terraform >/dev/null 2>&1; then
      echo "terraform is required to resolve provisioned host for --with-app" >&2
      exit 2
    fi
    DEPLOY_HOST_VALUE="$(terraform -chdir="$ROOT_DIR/infra/gcp-free-tier" output -raw public_ip)"
  fi

  if [[ -z "$DEPLOY_HOST_VALUE" ]]; then
    echo "Unable to determine DEPLOY_HOST for app deployment." >&2
    exit 1
  fi

  DEPLOY_USER_VALUE="$DEPLOY_USER_OVERRIDE"
  if [[ -z "$DEPLOY_USER_VALUE" ]]; then
    DEPLOY_USER_VALUE="$(terraform -chdir="$TF_DIR" output -raw ssh_user 2>/dev/null || true)"
  fi
  if [[ -z "$DEPLOY_USER_VALUE" ]]; then
    DEPLOY_USER_VALUE="${DEPLOY_USER:-ubuntu}"
  fi

  echo
  echo "Deploying app release to $DEPLOY_HOST_VALUE with user $DEPLOY_USER_VALUE ..."
  DEPLOY_HOST="$DEPLOY_HOST_VALUE" DEPLOY_USER="$DEPLOY_USER_VALUE" "$ROOT_DIR/tools/deploy_app.sh" --host "$DEPLOY_HOST_VALUE" --user "$DEPLOY_USER_VALUE"
fi
