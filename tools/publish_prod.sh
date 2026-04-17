#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT_ID="${PROJECT_ID:-whenwemeet-492802}"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/deploy/.env.prod}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/when2plan_ed25519}"
SKIP_TESTS=0
SKIP_PUSH=0
ALLOW_DIRTY=0

usage() {
  cat <<'EOF'
Usage: ./tools/publish_prod.sh [options]

Push current main to origin, then deploy to production GCP.

Defaults:
  project:   whenwemeet-492802
  env file:  deploy/.env.prod
  ssh key:   ~/.ssh/when2plan_ed25519

Options:
  --skip-tests   Skip frontend test + build validation
  --skip-push    Skip git push before deploy
  --allow-dirty  Allow deploy with local uncommitted changes
  -h, --help     Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-tests)
      SKIP_TESTS=1
      shift
      ;;
    --skip-push)
      SKIP_PUSH=1
      shift
      ;;
    --allow-dirty)
      ALLOW_DIRTY=1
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

CURRENT_BRANCH="$(git -C "$ROOT_DIR" branch --show-current)"
if [[ "$CURRENT_BRANCH" != "main" ]]; then
  echo "Refusing publish from branch '$CURRENT_BRANCH'. Switch to main first." >&2
  exit 1
fi

if [[ "$ALLOW_DIRTY" -ne 1 ]] && [[ -n "$(git -C "$ROOT_DIR" status --porcelain)" ]]; then
  echo "Working tree is dirty. Commit or stash changes first, or pass --allow-dirty." >&2
  exit 1
fi

if [[ "$SKIP_TESTS" -ne 1 ]]; then
  echo "==> frontend unit tests"
  (cd "$ROOT_DIR/frontend" && npm test -- --run)

  echo
  echo "==> frontend production build"
  (cd "$ROOT_DIR/frontend" && npm run build)
fi

if [[ "$SKIP_PUSH" -ne 1 ]]; then
  echo
  echo "==> git push origin main"
  git -C "$ROOT_DIR" push origin main
fi

echo
echo "==> deploy to production"
"$ROOT_DIR/tools/deploy_prod_gcp.sh" \
  --project "$PROJECT_ID" \
  --env-file "$ENV_FILE" \
  --ssh-key "$SSH_KEY"
