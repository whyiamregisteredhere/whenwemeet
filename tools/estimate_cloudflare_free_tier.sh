#!/usr/bin/env bash
set -euo pipefail

FREE_LIMIT=100000
participants=10
organizer_opens=3
participant_opens=1
participant_vote_writes=1
participant_extra_vote_writes=0
extra_revisits=5
watch_minutes=20
long_poll_interval_seconds=25
scenario_name="custom"

usage() {
  cat <<USAGE
Usage: ./tools/estimate_cloudflare_free_tier.sh [options]

Estimate Cloudflare free-tier Function request burn for a typical event flow.

Options:
  --scenario NAME                 Preset scenario: small-organic, student-launch, reddit-spike
  --participants N                 Number of participants (default: 10)
  --organizer-opens N              Organizer create/open/reload request count (default: 3)
  --participant-opens N            Event-open GETs per participant (default: 1)
  --participant-votes N            Availability write count per participant (default: 1)
  --participant-extra-votes N      Additional vote rewrites per participant (default: 0)
  --extra-revisits N               Additional organizer/participant revisits total (default: 5)
  --watch-minutes N                Organizer watch session length in minutes (default: 20)
  --long-poll-interval-seconds N   Long-poll interval in seconds (default: 25)
  --free-limit N                   Daily free-tier request budget (default: 100000)
  --help                           Show this help

Model:
  organizer flow = organizer opens
  per participant = opens + join + availability writes
  watch traffic = watch_minutes * 60 / long_poll_interval_seconds
  total event requests = organizer flow + participant traffic + watch traffic + extra revisits
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --scenario)
      case "$2" in
        small-organic)
          scenario_name="small-organic"
          participants=6
          organizer_opens=3
          participant_opens=1
          participant_vote_writes=1
          participant_extra_vote_writes=0
          extra_revisits=3
          watch_minutes=10
          long_poll_interval_seconds=25
          ;;
        student-launch)
          scenario_name="student-launch"
          participants=20
          organizer_opens=3
          participant_opens=1
          participant_vote_writes=1
          participant_extra_vote_writes=1
          extra_revisits=10
          watch_minutes=30
          long_poll_interval_seconds=25
          ;;
        reddit-spike)
          scenario_name="reddit-spike"
          participants=50
          organizer_opens=3
          participant_opens=2
          participant_vote_writes=1
          participant_extra_vote_writes=1
          extra_revisits=25
          watch_minutes=60
          long_poll_interval_seconds=25
          ;;
        *)
          echo "Unknown scenario: $2" >&2
          usage
          exit 1
          ;;
      esac
      shift 2
      ;;
    --participants) participants="$2"; shift 2 ;;
    --organizer-opens) organizer_opens="$2"; shift 2 ;;
    --participant-opens) participant_opens="$2"; shift 2 ;;
    --participant-votes) participant_vote_writes="$2"; shift 2 ;;
    --participant-extra-votes) participant_extra_vote_writes="$2"; shift 2 ;;
    --extra-revisits) extra_revisits="$2"; shift 2 ;;
    --watch-minutes) watch_minutes="$2"; shift 2 ;;
    --long-poll-interval-seconds) long_poll_interval_seconds="$2"; shift 2 ;;
    --free-limit) FREE_LIMIT="$2"; shift 2 ;;
    --help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage; exit 1 ;;
  esac
done

for value_name in \
  participants organizer_opens participant_opens participant_vote_writes participant_extra_vote_writes \
  extra_revisits watch_minutes long_poll_interval_seconds FREE_LIMIT; do
  value="${!value_name}"
  if ! [[ "$value" =~ ^[0-9]+$ ]]; then
    echo "${value_name} must be a non-negative integer" >&2
    exit 1
  fi
done

if [[ "$long_poll_interval_seconds" -eq 0 ]]; then
  echo "long_poll_interval_seconds must be greater than 0" >&2
  exit 1
fi

participant_requests=$(( participant_opens + 1 + participant_vote_writes + participant_extra_vote_writes ))
watch_requests=$(( (watch_minutes * 60 + long_poll_interval_seconds - 1) / long_poll_interval_seconds ))
event_requests=$(( organizer_opens + (participants * participant_requests) + watch_requests + extra_revisits ))
if [[ "$event_requests" -eq 0 ]]; then
  events_per_day="$FREE_LIMIT"
else
  events_per_day=$(( FREE_LIMIT / event_requests ))
fi

cat <<REPORT
Cloudflare free-tier request estimate

Assumptions
- scenario: ${scenario_name}
- free-tier request budget/day: ${FREE_LIMIT}
- participants: ${participants}
- organizer create/open/reload requests: ${organizer_opens}
- participant event opens per participant: ${participant_opens}
- participant join requests per participant: 1
- participant vote writes per participant: ${participant_vote_writes}
- participant extra vote rewrites per participant: ${participant_extra_vote_writes}
- extra revisits total: ${extra_revisits}
- organizer watch session minutes: ${watch_minutes}
- long-poll interval seconds: ${long_poll_interval_seconds}

Derived request model
- per participant requests: ${participant_requests}
- organizer watch-session long-poll requests: ${watch_requests}
- estimated requests per active event: ${event_requests}
- estimated similar active events/day before quota: ${events_per_day}

Interpretation
- static page loads are not counted here because they do not invoke Pages Functions
- this model is dominated by /api requests
- long-poll traffic can materially change the result
- D1 overload can happen before daily request quota is exhausted
REPORT
