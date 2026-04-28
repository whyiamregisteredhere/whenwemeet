---
id: P3-12-real-healthz
title: Split /livez and /readyz with real subsystem checks
phase: 3
priority: blocker
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Split /livez and /readyz with real subsystem checks

## Problem

`/healthz` returns a static `200 {"status":"ok"}`. It does not verify DB connectivity, repo writability, or migration table presence. Post-deploy health gates and any LB/k8s probe cannot distinguish a process that is alive from one that has lost DB connectivity. A backend with a dead Postgres still answers `/healthz` 200, and traffic continues to flow to it.

## Root cause

The endpoint was added as a stub.

## Solution

1. **Split into two endpoints**:
   - `GET /livez` — process liveness only. Returns 200 if the HTTP server is running. Used by orchestrators to decide "restart this container".
   - `GET /readyz` — readiness. Returns 200 only if all subsystems are ready; 503 otherwise. Used by load balancers to decide "send traffic here".
2. **Subsystem checks for `/readyz`** (Go):
   - DB ping with 1-second timeout (`db.PingContext`).
   - Repository writability check: existence of `schema_migrations` table (cheap query).
   - File-repo only: `os.Stat(WAL path)` succeeds (writable directory).
   - Aggregate as a JSON body `{"status":"ready","subsystems":{"db":"ok","migrations":"ok",...}}`. On failure, list which subsystem failed and the error class (don't leak details).
3. **Caching**: cache the readiness result for 1 second to avoid pinging Postgres on every probe. Force-refresh via `?nocache=1` query.
4. **Backward compatibility**: keep `/healthz` as an alias for `/livez` for one release; deprecate in `docs/DEVELOPMENT.md`.
5. **Python**: implement the same split in `backend-python/app/api/routes.py`.
6. **Caddy**: probe `/readyz` for upstream health (`reverse_proxy ... { health_uri /readyz }`). Keeps load balancer from routing to a dead-DB backend.

## Files affected

- `backend-go/internal/handlers/health.go` (new or rename existing)
- `backend-go/internal/handlers/handlers.go` — register routes
- `backend-go/internal/repository/*` — expose `Ping(ctx)` method on the interface
- `backend-python/app/api/routes.py`
- `deploy/Caddyfile` — add `health_uri /readyz`

## Validation

1. Automated:
   - Unit test for `/readyz` with a mocked repo that errors → response 503 with the failing subsystem named.
   - Unit test with a healthy repo → 200.
   - Integration test (testcontainers Postgres) covering both branches.
2. Manual:
   - Stop Postgres → `/readyz` returns 503 within ~1s; `/livez` still 200.
   - Restart Postgres → `/readyz` recovers within 1–2s.
   - Caddy upstream marked healthy in `caddy admin api` output.
3. Negative:
   - Block DB port via iptables → readiness flips. Restore → recovers.

## Rollback

Restore the static `/healthz`. Caddy `health_uri` revert.

## Done criteria

- [ ] `/livez` and `/readyz` deployed
- [ ] Caddy probes `/readyz`
- [ ] Tests in CI
- [ ] Verified via DB-stop drill on staging

## Status log

- 2026-04-28: created
