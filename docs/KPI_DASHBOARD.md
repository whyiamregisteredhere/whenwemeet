# KPI Dashboard Spec (Minimal)

This spec is designed for GA4 event data (and works best with BigQuery export).

## Tracked events

- `event_created`
- `event_page_opened`
- `participant_joined`
- `availability_saved`
- `event_locked`
- `share_action`
- `timezone_changed`
- `live_sync_mode`
- `ics_downloaded`
- `api_error`

## Required parameters

Use these parameters consistently so KPI queries stay simple:

- `event_slug` (string)
- `event_type` (`one_time` or `recurring`) where relevant
- `slots_count` (number) on `availability_saved`
- `is_first_vote` (boolean) on `availability_saved`
- `method` and `result` on `share_action`
- `mode` (`sse` or `polling`) on `live_sync_mode`
- `status_bucket` (`4xx`, `5xx`, `unknown`, etc.) on `api_error`

## KPI definitions

1. Conversion to first vote
- Formula: `events_with_first_vote / events_created`
- `events_with_first_vote`: distinct `event_slug` where `availability_saved.is_first_vote = true`

2. Time to first vote
- Formula: `first(availability_saved timestamp) - event_created timestamp` by `event_slug`
- Report p50, p90

3. Votes per event
- Formula: `count(availability_saved) / count(distinct event_slug from event_created)`
- Also track median `availability_saved` count per event

4. Lock rate
- Formula: `count(distinct event_slug from event_locked) / count(distinct event_slug from event_created)`

5. Recurring vs one-time mix
- Formula: grouped `count(event_created)` by `event_type`

## Suggested dashboard panels

- Funnel: `event_created -> event_page_opened -> participant_joined -> first availability_saved -> event_locked`
- Time to first vote (p50/p90)
- Votes per event (average + median)
- Lock rate trend (daily/weekly)
- Event type mix (`one_time` vs `recurring`)
- Live sync mode share (`sse` vs `polling`)
- API error rate by endpoint and `status_bucket`

## Recommended retention

- Raw event-level analytics: 90 days
- Daily aggregated KPI tables: 24 months

