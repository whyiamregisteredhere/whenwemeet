#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cat <<CTX
WHENWEMEET CONTEXT PACK

Read in this order:
1. $ROOT_DIR/AGENTS.md
2. $ROOT_DIR/docs/REPO_RULES.md
3. $ROOT_DIR/docs/HISTORICAL_DECISIONS.md
4. $ROOT_DIR/docs/STATE_MATRIX.md
5. $ROOT_DIR/docs/TEST_ROUTING.md
6. $ROOT_DIR/docs/KNOWN_ISSUES.md
7. $ROOT_DIR/docs/LOW_TOKEN_WORKFLOW.md

Current branch:
CTX

git -C "$ROOT_DIR" branch --show-current

echo
printf 'Worktree status:\n'
git -C "$ROOT_DIR" status --short

echo
printf 'Useful focused scripts:\n'
printf '  %s\n' \
  "$ROOT_DIR/tools/smoke_create_event.sh" \
  "$ROOT_DIR/tools/smoke_event_page.sh" \
  "$ROOT_DIR/tools/capture_core_views.sh"

echo
printf 'Prompt templates:\n'
find "$ROOT_DIR/docs/prompts" -maxdepth 1 -type f | sort
