#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEFAULT_SSH_KEY="${DEPLOY_SSH_KEY:-}"

ALLOW_DIRTY=0
SKIP_CONFIRM=0
SYNC_WITH_ORIGIN=1
DEPLOY_HOST_OVERRIDE=""

usage() {
  cat <<'EOF'
Usage: ./tools/release.sh [options]

Legacy wrapper for app deployment. Prefer ./tools/deploy_app.sh directly.

Defaults:
  SSH key: DEPLOY_SSH_KEY env var

Options:
  --allow-dirty  Allow deploying with uncommitted local changes
  --no-sync      Skip git fetch/pull check with origin/main
  --host HOST    Override production host
  -y, --yes      Skip confirmation prompt
  -h, --help     Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --allow-dirty)
      ALLOW_DIRTY=1
      shift
      ;;
    --no-sync)
      SYNC_WITH_ORIGIN=0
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
    -y|--yes)
      SKIP_CONFIRM=1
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

if ! command -v git >/dev/null 2>&1; then
  echo "git is required." >&2
  exit 2
fi

CURRENT_BRANCH="$(git -C "$ROOT_DIR" rev-parse --abbrev-ref HEAD)"
if [[ "$CURRENT_BRANCH" != "main" ]]; then
  echo "Refusing deploy: current branch is '$CURRENT_BRANCH' (expected 'main')." >&2
  exit 1
fi

if [[ "$ALLOW_DIRTY" -ne 1 ]] && [[ -n "$(git -C "$ROOT_DIR" status --porcelain)" ]]; then
  echo "Working tree has uncommitted changes. Commit/stash first, or use --allow-dirty." >&2
  exit 1
fi

if [[ "$SYNC_WITH_ORIGIN" -eq 1 ]]; then
  git -C "$ROOT_DIR" fetch origin main
  git -C "$ROOT_DIR" pull --ff-only origin main
fi

DEPLOY_SSH_KEY="${DEPLOY_SSH_KEY:-$DEFAULT_SSH_KEY}"
DEPLOY_USER="${DEPLOY_USER:-ubuntu}"

if [[ -z "$DEPLOY_SSH_KEY" ]]; then
  echo "DEPLOY_SSH_KEY is required." >&2
  exit 1
fi

COMMIT_SHA="$(git -C "$ROOT_DIR" rev-parse --short HEAD)"
COMMIT_SUBJECT="$(git -C "$ROOT_DIR" log -1 --pretty=%s)"

echo "Branch: main"
echo "Commit: $COMMIT_SHA - $COMMIT_SUBJECT"
echo "SSH user: $DEPLOY_USER"
echo "SSH key: $DEPLOY_SSH_KEY"

if [[ "$SKIP_CONFIRM" -ne 1 ]]; then
  read -r -p "Proceed with production deploy? [y/N] " answer
  case "$answer" in
    y|Y|yes|YES)
      ;;
    *)
      echo "Deploy cancelled."
      exit 0
      ;;
  esac
fi

DEPLOY_SSH_KEY="$DEPLOY_SSH_KEY" \
DEPLOY_USER="$DEPLOY_USER" \
"$ROOT_DIR/tools/deploy_app.sh" \
  ${DEPLOY_HOST_OVERRIDE:+--host "$DEPLOY_HOST_OVERRIDE"} \
  --user "$DEPLOY_USER" \
  --ssh-key "$DEPLOY_SSH_KEY"
