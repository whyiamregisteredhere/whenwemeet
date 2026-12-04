#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/deploy/.env.prod}"
PAGES_DEPLOY=1
SKIP_TESTS=0
SKIP_PUSH=0
ALLOW_DIRTY=0
SKIP_CI_CHECK=0

usage() {
  cat <<'EOF'
Usage: ./tools/publish_prod.sh [options]

Push current main to origin, deploy Cloudflare Pages (frontend, Pages Functions
API, D1 and KV bindings), then verify the live edge create path. When the release
changes edge rate-limit code, also run the worker rate-limit smoke before deploy.
If origin/main already matches HEAD, this check falls back to the current HEAD
commit instead of an empty remote diff.

Production runs entirely on Cloudflare Pages; there is no separate backend deploy.
Normally GitHub Actions deploys every green push to main (see docs/CONTINUOUS_DELIVERY.md);
this script is the manual fallback and follows the same steps: stamp version.json, note
the live deployment, deploy, wait for the edge to serve the new commit, smoke, and roll
back automatically if the smoke fails.

Required:
  CLOUDFLARE_API_TOKEN (env var or line in the env file)
  CLOUDFLARE_ACCOUNT_ID for account-owned tokens (env var or line in the env file)

Defaults:
  env file:  deploy/.env.prod

Options:
  --skip-tests     Skip frontend test + build validation
  --skip-push      Skip git push before deploy
  --skip-pages     Skip Cloudflare Pages deploy + live edge smoke (push only)
  --allow-dirty    Allow deploy with local uncommitted changes
  --skip-ci-check  Skip CI status verification (requires confirmation, logged)
  -h, --help       Show this help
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
    --skip-pages)
      PAGES_DEPLOY=0
      shift
      ;;
    --allow-dirty)
      ALLOW_DIRTY=1
      shift
      ;;
    --skip-ci-check)
      SKIP_CI_CHECK=1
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

rate_limit_paths_changed() {
  local compare_ref=""
  if git -C "$ROOT_DIR" rev-parse --verify origin/main >/dev/null 2>&1; then
    if [[ -n "$(git -C "$ROOT_DIR" diff --name-only origin/main..HEAD)" ]]; then
      compare_ref="origin/main..HEAD"
    else
      compare_ref="HEAD^..HEAD"
    fi
  else
    compare_ref="HEAD^..HEAD"
  fi

  git -C "$ROOT_DIR" diff --name-only "$compare_ref" | grep -E \
    '^(functions/api/_helpers\.js|functions/api/events\.js|functions/api/events/\[slug\]/participants\.js|functions/api/events/\[slug\]/participants/\[participant_id\]/availability\.js|functions/api/groups\.js|functions/api/feedback\.js|functions/tests/.*rate-limit.*|tools/smoke_rate_limits\.sh)$' \
    >/dev/null 2>&1
}

CURRENT_BRANCH="$(git -C "$ROOT_DIR" branch --show-current)"
if [[ "$CURRENT_BRANCH" != "main" ]]; then
  echo "Refusing publish from branch '$CURRENT_BRANCH'. Switch to main first." >&2
  exit 1
fi

if [[ "$ALLOW_DIRTY" -ne 1 ]] && [[ -n "$(git -C "$ROOT_DIR" status --porcelain)" ]]; then
  echo "Working tree is dirty. Commit or stash changes first, or pass --allow-dirty." >&2
  exit 1
fi

# Verify CI checks passed on HEAD before deploying.
if [[ "$SKIP_CI_CHECK" -ne 1 ]]; then
  if ! command -v gh >/dev/null 2>&1; then
    echo "WARNING: 'gh' CLI not found — cannot verify CI status. Install gh or pass --skip-ci-check." >&2
    exit 1
  fi

  HEAD_SHA="$(git -C "$ROOT_DIR" rev-parse HEAD)"
  echo "==> checking CI status for $HEAD_SHA"

  ci_conclusion="$(gh api "repos/{owner}/{repo}/commits/$HEAD_SHA/check-runs" \
    --jq '[.check_runs[] | select(.name != "pages build and deployment")] |
           if length == 0 then "no_checks"
           elif any(.status != "completed") then "pending"
           elif all(.conclusion == "success" or .conclusion == "skipped" or .conclusion == "neutral") then "success"
           else "failure" end' 2>/dev/null || echo "api_error")"

  # CI skips jobs a change does not affect (and the deploy job outside main pushes),
  # so skipped counts as passed; any failed or cancelled run still blocks.
  case "$ci_conclusion" in
    success)
      echo "CI checks passed."
      ;;
    pending)
      echo "CI checks still running. Wait for completion or pass --skip-ci-check." >&2
      exit 1
      ;;
    no_checks)
      echo "No CI checks found for HEAD. Push first or pass --skip-ci-check." >&2
      exit 1
      ;;
    api_error)
      echo "Failed to query GitHub API. Check 'gh auth status' or pass --skip-ci-check." >&2
      exit 1
      ;;
    *)
      echo "CI checks failed (status: $ci_conclusion). Fix before deploying or pass --skip-ci-check." >&2
      exit 1
      ;;
  esac
else
  echo "WARNING: CI check skipped by operator."
  # Audit log for skipped CI checks.
  mkdir -p "$ROOT_DIR/deploy"
  printf '{"event":"ci_check_skipped","sha":"%s","operator":"%s","ts":"%s"}\n' \
    "$(git -C "$ROOT_DIR" rev-parse HEAD)" "$USER" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    >> "$ROOT_DIR/deploy/audit.log"
fi

if [[ "$SKIP_TESTS" -ne 1 ]]; then
  echo "==> frontend unit tests"
  (cd "$ROOT_DIR/frontend" && npm test -- --run)

  echo
  echo "==> frontend production build"
  (cd "$ROOT_DIR/frontend" && npm run build)

  if rate_limit_paths_changed; then
    echo
    echo "==> worker rate-limit smoke"
    (cd "$ROOT_DIR" && ./tools/smoke_rate_limits.sh)
  fi
fi

if [[ "$SKIP_PUSH" -ne 1 ]]; then
  echo
  echo "==> git push origin main"
  git -C "$ROOT_DIR" push origin main
fi

if [[ "$PAGES_DEPLOY" -eq 1 ]]; then
  echo
  echo "==> deploy Cloudflare Pages"
  CLOUDFLARE_API_TOKEN="${CLOUDFLARE_API_TOKEN:-}"
  if [[ -z "$CLOUDFLARE_API_TOKEN" ]] && [[ -f "$ENV_FILE" ]]; then
    CLOUDFLARE_API_TOKEN="$(grep '^CLOUDFLARE_API_TOKEN=' "$ENV_FILE" | cut -d= -f2- || true)"
  fi
  if [[ -z "$CLOUDFLARE_API_TOKEN" ]]; then
    echo "Missing CLOUDFLARE_API_TOKEN. Refusing publish because Pages is part of production." >&2
    exit 1
  fi
  CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-}"
  if [[ -z "$CLOUDFLARE_ACCOUNT_ID" ]] && [[ -f "$ENV_FILE" ]]; then
    CLOUDFLARE_ACCOUNT_ID="$(grep '^CLOUDFLARE_ACCOUNT_ID=' "$ENV_FILE" | cut -d= -f2- || true)"
  fi
  (
    cd "$ROOT_DIR"
    export CLOUDFLARE_API_TOKEN
    # Account-owned tokens cannot list memberships; wrangler needs the account id.
    [[ -n "$CLOUDFLARE_ACCOUNT_ID" ]] && export CLOUDFLARE_ACCOUNT_ID
    export HOME="$ROOT_DIR/.wrangler-home"
    mkdir -p "$HOME"
    release_sha="$(git rev-parse HEAD)"
    ./tools/write_version.sh "$release_sha"
    previous_deployment="$(./tools/pages_rollback.sh --current || true)"
    echo "Previous production deployment: ${previous_deployment:-unknown}"
    node_modules/.bin/wrangler d1 time-travel info whenwemeet-db || true
    npm run deploy -- --branch main --commit-hash "$release_sha"

    echo
    echo "==> live edge smoke"
    if ! EXPECT_SHA="$release_sha" ./tools/smoke_live_prod_edge.sh; then
      echo "Live smoke failed." >&2
      if [[ -n "$previous_deployment" ]]; then
        ./tools/pages_rollback.sh "$previous_deployment"
      fi
      exit 1
    fi
  )
fi

