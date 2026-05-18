# Reddit Launch Checklist

Use this before posting a public article that may cause burst traffic.

## Goal

Keep the site usable under burst traffic by protecting writes before reads and disabling live niceties before core scheduling breaks.

## Required before launch

### 1. Turnstile

Production must have:

- `TURNSTILE_ENABLED=true`
- `TURNSTILE_REQUIRE_ON_CREATE=true`
- `TURNSTILE_REQUIRE_ON_JOIN=true`
- `TURNSTILE_REQUIRE_ON_FEEDBACK=true`
- valid `TURNSTILE_SECRET_KEY`
- valid `VITE_TURNSTILE_SITE_KEY`
- `TURNSTILE_EXPECTED_HOSTNAME=whenwemeet.io`

### 2. Cloudflare edge rules

Create Cloudflare rate-limit / WAF rules in `Managed Challenge` mode for:

- `POST /api/events`
  - threshold: `> 6 / 10m / IP`
  - mitigation: `30m`
- `POST /api/events/*/participants`
  - threshold: `> 12 / 10m / IP`
  - mitigation: `30m`
- `PUT /api/events/*/participants/*/availability`
  - threshold: `> 40 / 10m / IP`
  - mitigation: `15m`
- `GET /api/events/*/long-poll`
  - threshold: `> 60 / 10m / IP`
  - mitigation: `10m`
- `GET /api/events/*/stream`
  - threshold: `> 30 / 10m / IP`
  - mitigation: `10m`

Paste-ready matching expressions:

- create
  - `http.request.method eq "POST" and http.host eq "whenwemeet.io" and http.request.uri.path eq "/api/events"`
- join
  - `http.request.method eq "POST" and http.host eq "whenwemeet.io" and starts_with(http.request.uri.path, "/api/events/") and ends_with(http.request.uri.path, "/participants")`
- availability write
  - `http.request.method eq "PUT" and http.host eq "whenwemeet.io" and starts_with(http.request.uri.path, "/api/events/") and contains(http.request.uri.path, "/participants/") and ends_with(http.request.uri.path, "/availability")`
- long-poll
  - `http.request.method eq "GET" and http.host eq "whenwemeet.io" and starts_with(http.request.uri.path, "/api/events/") and ends_with(http.request.uri.path, "/long-poll")`
- stream
  - `http.request.method eq "GET" and http.host eq "whenwemeet.io" and starts_with(http.request.uri.path, "/api/events/") and ends_with(http.request.uri.path, "/stream")`

### 3. App-layer limits

These are implemented in edge functions and should be live before launch:

- create: `2 / 30s`, `6 / 10m`, `12 / 1h`, `20 / day` per IP
- join: `5 / 30s`, `20 / 10m`, `100 / day` per IP
- availability write: `10 / 30s`, `30 / 10m` per IP
- availability write per participant: `8 / 60s`, `25 / 10m`
- repeated identical availability payload within `5s` is accepted without rewriting storage

### 4. Live-update fail-safe

Recommended production values for launch day:

- `GO_STREAM_LIVE_UPDATES_ENABLED=true`
- `GO_STREAM_AUTO_DISABLE_429_COUNT=60`
- `GO_STREAM_AUTO_DISABLE_429_WINDOW=1m`
- `GO_STREAM_AUTO_DISABLE_DURATION=5m`
- `GO_RUNTIME_STREAM_SHED_INFLIGHT=150`
- `GO_RUNTIME_STREAM_SHED_RETRY=5s`

## Verification before posting

### Smoke checks

- create one event
- join from a fresh browser session
- vote from a fresh browser session
- open organizer view
- confirm final answer path still works

### Health checks

```bash
curl -sf https://whenwemeet.io/healthz
curl -sf https://whenwemeet.io/readyz
curl -sf https://whenwemeet.io/livez
curl -sf -H "X-Health-Token: $HEALTH_RUNTIME_TOKEN" https://whenwemeet.io/healthz/runtime
```

### Watch for these signals

- create 429 spikes
- join 429 spikes
- availability 429 spikes
- `stream.live_updates_disabled=true`
- `stream.long_poll_429_recent`
- D1 / function error spikes in Cloudflare
- Workers / Pages Functions request count approaching plan limits

## If traffic surges

1. Keep reads open.
2. Keep join and vote working if possible.
3. Let live updates degrade first.
4. If necessary, raise Cloudflare challenge aggressiveness on write endpoints before blocking reads.

## If the site is under obvious abuse

1. Increase Cloudflare rate-limit mitigation windows.
2. Switch write endpoint rules from challenge to block temporarily.
3. Disable or shed stream/long-poll before touching core create/join/vote flows.

## After launch

- review Cloudflare analytics
- review 429 distribution by endpoint
- tighten or relax thresholds based on real traffic, not guesswork
