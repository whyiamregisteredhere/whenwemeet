# Cloudflare Hardening + Availability Checklist

This checklist is focused on protecting `whenwemeet.io` without adding auth friction.

## 1) DNS + TLS

- Keep DNS records proxied (orange cloud) for `@` and `www`.
- SSL/TLS mode: **Full (strict)**.
- Enable:
  - **Always Use HTTPS**
  - **Automatic HTTPS Rewrites**
  - **TLS 1.2+ only**
  - **HSTS** (start with short max-age, then increase after validation)

## 2) Cache Rules

- **Never cache** `/api/*`.
- Cache static frontend assets aggressively:
  - `/assets/*`, `*.js`, `*.css`, images, fonts.
- Keep HTML cache conservative unless you use explicit cache busting.

## 3) WAF + Bot Protection

- Enable Cloudflare Managed WAF ruleset.
- Enable Bot Fight Mode (or Super Bot Fight Mode on paid plan).
- Terraform automation for these edge controls now lives in `infra/cloudflare/` and can be applied with:

```bash
CLOUDFLARE_API_TOKEN=... ./tools/deploy_edge.sh --zone-id <cloudflare-zone-id>
```

- If you already configured Cloudflare managed WAF rulesets in the dashboard, import the existing entrypoint ruleset into Terraform before first apply; Cloudflare allows only one zone entrypoint ruleset per phase.
- Enable Cloudflare Turnstile for anonymous write actions at the app layer:
  - create event
  - join/vote
  - feedback submit
- Recommended production env:
  - `TURNSTILE_ENABLED=true`
  - `TURNSTILE_SECRET_KEY=...`
  - `TURNSTILE_EXPECTED_HOSTNAME=whenwemeet.io`
  - `TURNSTILE_REQUIRE_ON_CREATE=true`
  - `TURNSTILE_REQUIRE_ON_JOIN=true`
  - `TURNSTILE_REQUIRE_ON_FEEDBACK=true`
  - `VITE_TURNSTILE_SITE_KEY=...`
- Exact production enable sequence:
  - see [docs/TURNSTILE_PRODUCTION_ENABLE.md](/docs/TURNSTILE_PRODUCTION_ENABLE.md)
- Add custom WAF/rate rules:
  - stricter controls for:
    - `/api/events/*/stream`
    - `/api/events/*/long-poll`
    - write endpoints (`POST/PUT/PATCH/DELETE /api/events*`)
  - start with **managed challenge** before hard block.

## 4) Rate Limiting (Edge)

Use Cloudflare rate limits in front of origin limits:

- `POST /api/events`
  - managed challenge
  - start at `> 6 requests / 10 minutes / IP`
  - mitigation window: `30 minutes`
- `POST /api/events/*/participants`
  - managed challenge
  - start at `> 12 requests / 10 minutes / IP`
  - mitigation window: `30 minutes`
- `PUT /api/events/*/participants/*/availability`
  - managed challenge
  - start at `> 40 requests / 10 minutes / IP`
  - mitigation window: `15 minutes`
- `/api/events/*/long-poll`
  - managed challenge
  - start at `> 60 requests / 10 minutes / IP`
  - mitigation window: `10 minutes`
- `/api/events/*/stream`
  - managed challenge
  - start at `> 30 opens / 10 minutes / IP`
  - mitigation window: `10 minutes`

Tune from logs; do not start too aggressive.

App-layer edge-function limits should complement these, not replace them:

- create:
  - `2 / 30s / IP`
  - `6 / 10m / IP`
  - `12 / 1h / IP`
  - `20 / day / IP`
- join:
  - `5 / 30s / IP`
  - `20 / 10m / IP`
  - `100 / day / IP`
- availability write:
  - `10 / 30s / IP`
  - `30 / 10m / IP`
  - plus participant-scoped:
    - `8 / 60s / participant`
    - `25 / 10m / participant`
- duplicate availability payloads:
  - accept once
  - treat exact repeats within `5s` as success without rewriting storage

## 5) Origin Lockdown

- Restrict origin so direct-origin traffic is not public:
  - either firewall allow only Cloudflare IP ranges, or
  - Cloudflare Tunnel / Authenticated Origin Pulls.
- Set `CADDY_TRUSTED_PROXIES` to the Cloudflare IP ranges so Caddy trusts the edge and sanitizes forwarded headers.
- Set `GO_TRUSTED_PROXIES` to the local proxy network ranges (`127.0.0.1/8,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,::1/128,fd00::/8`) so the Go app trusts only the local reverse proxy hop.
- The GCP infra wrapper now supports origin allowlisting:

```bash
./tools/deploy_infra.sh --cloudflare-only
```

- If you are still testing and need temporary public origin access, keep `--web-cidrs 0.0.0.0/0` only until Cloudflare proxying is validated.

## 6) Live-Update Fail-Safe

The backend can temporarily disable live updates under stream pressure and force manual refresh.

Recommended launch-day values:

- `GO_STREAM_LIVE_UPDATES_ENABLED=true`
- `GO_STREAM_AUTO_DISABLE_429_COUNT=60`
- `GO_STREAM_AUTO_DISABLE_429_WINDOW=1m`
- `GO_STREAM_AUTO_DISABLE_DURATION=5m`
- `GO_RUNTIME_STREAM_SHED_INFLIGHT=150`
- `GO_RUNTIME_STREAM_SHED_RETRY=5s`

When triggered:

- `/api/events/:slug/stream` and `/api/events/:slug/long-poll` return `503` with:
  - `manual_refresh_required=true`
  - `Retry-After` header
- frontend automatically switches to manual refresh mode.

Emergency kill-switch:

- set `GO_STREAM_LIVE_UPDATES_ENABLED=false` and redeploy.

## 7) Monitoring

Use `/healthz` for public liveness only. Use `/healthz/runtime` with `X-Health-Token` for live-sync monitoring:

- `stream.live_updates_disabled`
- `stream.live_updates_reason`
- `stream.live_updates_until_utc`
- `stream.active_waiters_global`
- `stream.long_poll_429_recent`
- `stream.long_poll_p95_ms`
- `runtime.stream_shed_mode`
- `runtime.in_flight`
- `runtime.total_5xx` and `runtime.last_5xx`

Included helper:

```bash
HEALTH_RUNTIME_TOKEN=replace-me ./tools/monitor_live_sync.sh https://whenwemeet.io
```

Set this in cron / uptime monitor and alert when non-zero exit code.

## 8) Recommended rollout order

1. Enable Cloudflare proxy + TLS strict.
2. Add cache rules for `/api/*` bypass + static cache.
3. Enable WAF managed rules + bot mode.
4. Add edge rate limits in challenge mode.
5. Validate origin lockdown.
6. Enable Turnstile in production and verify hostname matching.
7. Add alerts on `live_updates_disabled=true` and `long_poll_429_recent` spikes from `/healthz/runtime`.
