#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:-${BASE_URL:-http://localhost:8080}}"
WARN_WAITERS_GLOBAL="${WARN_WAITERS_GLOBAL:-2000}"
WARN_LONG_POLL_429_RECENT="${WARN_LONG_POLL_429_RECENT:-40}"
WARN_IN_FLIGHT="${WARN_IN_FLIGHT:-600}"
HEALTH_RUNTIME_TOKEN="${HEALTH_RUNTIME_TOKEN:-}"

if [[ -n "${HEALTH_RUNTIME_TOKEN}" ]]; then
  health_json="$(curl -fsS -H "X-Health-Token: ${HEALTH_RUNTIME_TOKEN}" "${BASE_URL%/}/healthz/runtime")"
else
  health_json="$(curl -fsS "${BASE_URL%/}/healthz")"
fi

if command -v jq >/dev/null 2>&1; then
  status="$(jq -r '.status // "unknown"' <<<"${health_json}")"
  if [[ -z "${HEALTH_RUNTIME_TOKEN}" ]]; then
    echo "status=${status}"
    echo "HEALTH_RUNTIME_TOKEN not set; only public liveness was checked." >&2
    exit 0
  fi
  disabled="$(jq -r '.stream.live_updates_disabled // false' <<<"${health_json}")"
  reason="$(jq -r '.stream.live_updates_reason // ""' <<<"${health_json}")"
  disabled_until="$(jq -r '.stream.live_updates_until_utc // ""' <<<"${health_json}")"
  waiters_global="$(jq -r '.stream.active_waiters_global // 0' <<<"${health_json}")"
  long_poll_429_recent="$(jq -r '.stream.long_poll_429_recent // 0' <<<"${health_json}")"
  long_poll_p95_ms="$(jq -r '.stream.long_poll_p95_ms // 0' <<<"${health_json}")"
  stream_shed_mode="$(jq -r '.runtime.stream_shed_mode // false' <<<"${health_json}")"
  in_flight="$(jq -r '.runtime.in_flight // 0' <<<"${health_json}")"
  total_5xx="$(jq -r '.runtime.total_5xx // 0' <<<"${health_json}")"

  echo "status=${status} live_updates_disabled=${disabled} stream_shed_mode=${stream_shed_mode} in_flight=${in_flight} waiters_global=${waiters_global} long_poll_429_recent=${long_poll_429_recent} long_poll_p95_ms=${long_poll_p95_ms} total_5xx=${total_5xx}"
  if [[ "${disabled}" == "true" ]]; then
    echo "ALERT: live updates disabled (reason=${reason} until=${disabled_until})"
    exit 2
  fi
  if [[ "${stream_shed_mode}" == "true" ]]; then
    echo "ALERT: runtime stream shed mode is active"
    exit 5
  fi
  if (( in_flight >= WARN_IN_FLIGHT )); then
    echo "ALERT: in_flight=${in_flight} >= ${WARN_IN_FLIGHT}"
    exit 6
  fi
  if (( waiters_global >= WARN_WAITERS_GLOBAL )); then
    echo "ALERT: active_waiters_global=${waiters_global} >= ${WARN_WAITERS_GLOBAL}"
    exit 3
  fi
  if (( long_poll_429_recent >= WARN_LONG_POLL_429_RECENT )); then
    echo "ALERT: long_poll_429_recent=${long_poll_429_recent} >= ${WARN_LONG_POLL_429_RECENT}"
    exit 4
  fi
  exit 0
fi

echo "${health_json}"
echo "jq not found; install jq for parsed checks." >&2
