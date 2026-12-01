#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> trusted release gate"
(cd "$ROOT_DIR" && bash ./tools/tests.sh --no-browser-install)

echo
echo "==> real behavior smoke"
(cd "$ROOT_DIR" && bash ./tools/smoke_real_behavior.sh)

echo
echo "==> confused-user recovery smoke"
(cd "$ROOT_DIR" && bash ./tools/smoke_confused_user.sh)

echo
echo "==> vote consistency monkey smoke"
(cd "$ROOT_DIR" && bash ./tools/smoke_vote_monkey.sh)

echo
echo "==> create consistency monkey smoke"
(cd "$ROOT_DIR" && bash ./tools/smoke_create_monkey.sh)

echo "==> state validity monkey smoke"
(cd "$ROOT_DIR" && bash ./tools/smoke_state_validity.sh)

echo
echo "==> rate-limit worker smoke"
(cd "$ROOT_DIR" && bash ./tools/smoke_rate_limits.sh)

echo
echo "==> local performance smoke"
(cd "$ROOT_DIR" && bash ./tools/smoke_performance.sh)

echo
echo "==> group realism smoke"
(cd "$ROOT_DIR" && bash ./tools/smoke_group_realism.sh)

echo
echo "Full after-gate verification passed."
