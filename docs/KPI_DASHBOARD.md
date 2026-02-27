# KPI Dashboard Spec (Minimal)

This spec is designed for GA4 event data (and works best with BigQuery export).

## Tracked events (canonical)

- `poll_created`
- `poll_opened`
- `participant_joined`
- `availability_submitted`
- `first_response`
- `poll_completed`
- `poll_shared`
- `timezone_changed`
- `live_sync_mode`
- `ics_downloaded`
- `api_error`
- `reminder_sent`
- `image_exported`

## Legacy dual-write bridge

For a two-release migration window, canonical events also emit their legacy aliases:

- `poll_created` -> `event_created`
- `poll_opened` -> `event_page_opened`
- `availability_submitted` -> `availability_saved`
- `poll_completed` -> `event_locked`
- `poll_shared` -> `share_action`

## Required parameters

Use these parameters consistently so KPI queries stay simple:

- `poll_id` (string)
- `mode` (`one_time` or `recurring`) where relevant
- `slots_selected` (number) on `availability_submitted`
- `is_first_vote` (boolean) on `availability_submitted`
- `share_method`, `surface`, and `result` on `poll_shared`
- `mode` (`sse` or `polling`) on `live_sync_mode`
- `status_bucket` (`4xx`, `5xx`, `unknown`, etc.) on `api_error`

## KPI definitions

1. Conversion to first vote
- Formula: `polls_with_first_vote / polls_created`
- `polls_with_first_vote`: distinct `poll_id` where `availability_submitted.is_first_vote = true`

2. Time to first vote
- Formula: `first(availability_submitted timestamp) - poll_created timestamp` by `poll_id`
- Report p50, p90

3. Votes per event
- Formula: `count(availability_submitted) / count(distinct poll_id from poll_created)`
- Also track median `availability_submitted` count per poll

4. Lock rate
- Formula: `count(distinct poll_id from poll_completed) / count(distinct poll_id from poll_created)`

5. Recurring vs one-time mix
- Formula: grouped `count(poll_created)` by `mode`

## Suggested dashboard panels

- Funnel: `poll_created -> poll_opened -> participant_joined -> first availability_submitted -> poll_completed`
- Time to first vote (p50/p90)
- Votes per event (average + median)
- Lock rate trend (daily/weekly)
- Event type mix (`one_time` vs `recurring`)
- Live sync mode share (`sse` vs `polling`)
- API error rate by endpoint and `status_bucket`

## Recommended retention

- Raw event-level analytics: 90 days
- Daily aggregated KPI tables: 24 months
