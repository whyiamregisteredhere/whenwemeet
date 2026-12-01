#!/usr/bin/env bash
# Read-only production check: no events are created, so it uses no KV writes and no D1 writes.
set -euo pipefail
BASE_URL="${BASE_URL:-https://whenwemeet.io}"
fail=0
check() { # name, expected status, url, [grep pattern]
  local body status
  body="$(mktemp)"
  status="$(curl -sS -o "$body" -w '%{http_code}' --max-time 20 "$3" || echo 000)"
  if [[ "$status" != "$2" ]] || { [[ -n "${4:-}" ]] && ! grep -q "$4" "$body"; }; then
    echo "FAIL $1: HTTP $status from $3" >&2; fail=1
  else
    echo "ok   $1"
  fi
  rm -f "$body"
}
redirect() { # name, url, expected target prefix
  local target
  target="$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 20 "$2" || true)"
  if [[ "$target" == 301\ $3* || "$target" == 308\ $3* ]]; then echo "ok   $1"; else echo "FAIL $1: $target" >&2; fail=1; fi
}
check "home page"      200 "$BASE_URL/" '<title>'
check "release marker" 200 "$BASE_URL/version.json" '"sha"'
check "API templates"  200 "$BASE_URL/api/templates" '\['
check "API unknown"    404 "$BASE_URL/api/no-such-route" '"error"'
redirect "when2meets.com"     "https://when2meets.com/"     "https://whenwemeet.io/"
redirect "www.whenwemeet.io"  "https://www.whenwemeet.io/"  "https://whenwemeet.io/"
exit "$fail"
