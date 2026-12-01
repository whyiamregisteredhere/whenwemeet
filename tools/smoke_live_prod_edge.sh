#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE_URL="${BASE_URL:-https://whenwemeet.io}"
PYTHON_BIN="${PYTHON_BIN:-python3.11}"

if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
  if command -v python3 >/dev/null 2>&1; then
    PYTHON_BIN="python3"
  else
    echo "Missing required tool: python3.11 or python3" >&2
    exit 2
  fi
fi

cleanup_files=()
cleanup() {
  if [[ ${#cleanup_files[@]} -gt 0 ]]; then
    rm -f "${cleanup_files[@]}"
  fi
}
trap cleanup EXIT

# With EXPECT_SHA set, wait until the edge serves that release (version.json) before testing,
# so the smoke never passes or fails against the previous deployment.
if [[ -n "${EXPECT_SHA:-}" ]]; then
  echo "==> waiting for $BASE_URL to serve release $EXPECT_SHA"
  deadline=$(( $(date +%s) + ${EXPECT_SHA_TIMEOUT:-180} ))
  until curl -fsS -H 'cache-control: no-cache' "$BASE_URL/version.json?t=$(date +%s)" 2>/dev/null | grep -q "\"$EXPECT_SHA\""; do
    if (( $(date +%s) >= deadline )); then
      echo "Edge did not serve release $EXPECT_SHA within ${EXPECT_SHA_TIMEOUT:-180}s" >&2
      exit 1
    fi
    sleep 5
  done
  echo "Edge serves $EXPECT_SHA"
fi

title="prod-smoke-$(date -u +%Y%m%dT%H%M%SZ)"
create_payload="$(mktemp)"
create_response="$(mktemp)"
delete_response="$(mktemp)"
get_response="$(mktemp)"
cleanup_files+=("$create_payload" "$create_response" "$delete_response" "$get_response")

# A date one week ahead: past dates are deleted by the retention policy on first read.
smoke_date="$("$PYTHON_BIN" -c 'import datetime; print((datetime.date.today() + datetime.timedelta(days=7)).isoformat())')"

cat >"$create_payload" <<JSON
{
  "title": "$title",
  "event_type": "one_time",
  "event_timezone": "America/Toronto",
  "slot_duration_minutes": 30,
  "allow_if_needed": true,
  "anonymous_mode": false,
  "any_time": true,
  "start_date": "$smoke_date",
  "end_date": "$smoke_date",
  "one_time_dates": ["$smoke_date"],
  "daily_start_time": "09:00",
  "daily_end_time": "10:00",
  "proposed_slots": []
}
JSON

echo "==> live create smoke: $BASE_URL/api/events"
create_status="$(
  curl -sS -o "$create_response" -w "%{http_code}" \
    -X POST "$BASE_URL/api/events" \
    -H 'content-type: application/json' \
    --data @"$create_payload"
)"

if [[ "$create_status" != "201" ]]; then
  echo "Live create smoke failed with HTTP $create_status" >&2
  cat "$create_response" >&2
  exit 1
fi

read -r slug organizer_token <<<"$("$PYTHON_BIN" - <<'PY' "$create_response"
import json, sys
with open(sys.argv[1], "r", encoding="utf-8") as fh:
    data = json.load(fh)
slug = data.get("slug", "")
token = data.get("organizer_token", "")
if not slug or not token:
    raise SystemExit("missing slug or organizer_token in create response")
print(slug, token)
PY
)"

echo "==> live get smoke: $BASE_URL/api/events/$slug"
get_status="$(
  curl -sS -o "$get_response" -w "%{http_code}" \
    "$BASE_URL/api/events/$slug"
)"

if [[ "$get_status" != "200" ]]; then
  echo "Live get smoke failed with HTTP $get_status for slug $slug" >&2
  cat "$get_response" >&2
  exit 1
fi

echo "==> live delete cleanup: $BASE_URL/api/events/$slug"
delete_status="$(
  curl -sS -o "$delete_response" -w "%{http_code}" \
    -X DELETE "$BASE_URL/api/events/$slug" \
    -H "X-Organizer-Token: $organizer_token" \
    -H 'content-type: application/json'
)"

if [[ "$delete_status" != "200" ]]; then
  echo "Live delete cleanup failed with HTTP $delete_status for slug $slug" >&2
  cat "$delete_response" >&2
  exit 1
fi

echo "Live edge smoke passed for slug $slug"
