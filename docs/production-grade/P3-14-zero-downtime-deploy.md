---
id: P3-14-zero-downtime-deploy
title: Zero-downtime blue/green deploys
phase: 3
priority: blocker
effort: L
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: [P3-12-real-healthz, P3-13-docker-healthchecks]
---

# Zero-downtime blue/green deploys

## Problem

`scripts/release_prod.sh` does in-place `docker compose up -d --build --remove-orphans`. When a backend container is recreated, in-flight requests are dropped and there is a brief 5xx window until the new container is `healthy`. SSE/long-poll connections are killed. There is no canary, no blue/green, no rolling update.

## Root cause

Single-VM deploy with one replica per service was the simplest topology.

## Solution

1. **Two replicas of backend-go** behind Caddy:
   - In `docker-compose.prod.yml`, define `backend-go-blue` and `backend-go-green` services using the same image but different container names. Only one starts on initial up; both are defined.
   - Caddy `reverse_proxy backend-go-blue:8080 backend-go-green:8080 { health_uri /readyz lb_policy first health_interval 5s }`. With `lb_policy first`, Caddy prefers the first healthy upstream; when blue dies, traffic flips to green seamlessly.
2. **Deploy script** (`scripts/release_prod.sh`):
   - Build new image tag `whenwemeet-backend-go:<sha>`.
   - Identify currently-running color (parse `docker ps`).
   - Start the *other* color with the new image.
   - Wait for `/readyz` healthy from inside the VM (`docker exec` curl) for up to 60s.
   - Reload Caddy (`caddy reload`) — not required because Caddy auto-detects health, but good hygiene.
   - Stop and remove the old color.
   - Update a `current_color` file in the release directory for the next deploy.
3. **backend-python** can stay single-instance (admin surface, brief outage acceptable). Document this.
4. **SSE/long-poll graceful drain**: relies on P3-16. Caddy will avoid sending new traffic to draining backend; in-flight clients reconnect to the healthy upstream after the broker emits `shutdown`.
5. **Database**: migrations must remain forward-compatible (any breaking change requires a 2-phase rollout: schema-additive deploy, then code deploy that uses new schema, then cleanup deploy). Document this in `docs/DEVELOPMENT.md`.
6. **Rollback** (`scripts/rollback_prod.sh`): point traffic at the previous color (which still has the previous image until pruned).

## Files affected

- `docker-compose.prod.yml` — two backend-go services
- `deploy/Caddyfile` — multiple upstreams + health_uri
- `scripts/release_prod.sh` — color-swap logic
- `scripts/rollback_prod.sh` — color-swap rollback
- `docs/DEVELOPMENT.md` — deploy model & migration rules

## Validation

1. Automated:
   - Smoke script that runs `curl -s -o /dev/null -w '%{http_code}\n' https://staging.whenwemeet.io/healthz` at 5 RPS for the duration of a deploy. Assert 100% 200 across the deploy window.
2. Manual:
   - On staging, run a deploy. Capture Caddy access log; ensure no 502/503 during the swap.
   - SSE: open a `/stream` connection in a browser before the deploy; verify the connection migrates (after `shutdown` event, EventSource reconnects to the new upstream).
3. Negative:
   - Deploy a deliberately broken image (fails `/readyz`); script aborts before stopping the healthy color.

## Rollback

`scripts/rollback_prod.sh` flips back to previous color.

## Done criteria

- [ ] Two replicas in compose
- [ ] Caddy health-checked upstreams
- [ ] Deploy script swaps colors
- [ ] 1 RPS smoke shows zero 5xx during deploy
- [ ] Documented in `docs/DEVELOPMENT.md`

## Status log

- 2026-04-28: created
