# k6 Load Tests

This folder contains manual load tests for capacity and regression checks.

## Prerequisites

Install [k6](https://k6.io/docs/get-started/installation/).

## Scripts

- `event-read-heavy.js`
  - Public read-heavy profile (`GET /api/events/:slug`)
  - Good for finding max concurrent readers and API latency limits.

- `event-mixed-voting.js`
  - Mixed profile: create participant + authorized event fetch + periodic availability updates.
  - Good for realistic voting pressure.

## Quick start

From repo root:

```bash
k6 run load-tests/event-read-heavy.js
k6 run load-tests/event-mixed-voting.js
```

Or via Makefile:

```bash
make load-read
make load-mixed
```

## Environment variables

Shared:

- `BASE_URL` (default: `http://localhost:8080`)
- `EVENT_SLUG` (optional; if omitted, script creates one in `setup()`)
- `VUS` (virtual users)
- `DURATION` (example: `2m`, `10m`)
- `P95_MS`, `P99_MS` (latency thresholds)
- `MAX_FAILED_RATE` (default small percentage)
- `MIN_CHECK_RATE` (default high percentage)
- `SLEEP_MIN_SEC`, `SLEEP_MAX_SEC`

Mixed profile only:

- `UPDATE_PROBABILITY` (default: `0.35`)

## Example runs

Read-heavy, 50 concurrent users for 10 minutes:

```bash
BASE_URL=https://whenwemeet.io VUS=50 DURATION=10m k6 run load-tests/event-read-heavy.js
```

Mixed voting, 30 concurrent users for 10 minutes:

```bash
BASE_URL=https://whenwemeet.io VUS=30 DURATION=10m UPDATE_PROBABILITY=0.4 k6 run load-tests/event-mixed-voting.js
```

Reuse a specific existing event:

```bash
BASE_URL=https://whenwemeet.io EVENT_SLUG=<your-slug> k6 run load-tests/event-read-heavy.js
```

## Capacity method (recommended)

Run stages manually and note where SLO fails (p95, errors):

1. `VUS=10 DURATION=10m`
2. `VUS=25 DURATION=10m`
3. `VUS=50 DURATION=10m`
4. `VUS=75 DURATION=10m`
5. `VUS=100 DURATION=10m`

Your safe cap is usually around 60-70% of the first failure point.
