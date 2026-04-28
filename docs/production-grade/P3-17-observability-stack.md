---
id: P3-17-observability-stack
title: Metrics, tracing, server-generated request IDs
phase: 3
priority: high
effort: L
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Metrics, tracing, server-generated request IDs

## Problem

- No Prometheus, no OpenTelemetry, no `/metrics` endpoint. The only runtime visibility is a token-gated JSON snapshot at `/healthz/runtime`, not aggregable across instances.
- No distributed tracing.
- `request_log.go` reads inbound `X-Request-Id` but does not generate one when missing. There is no correlation between Go and Python services.

## Root cause

Telemetry was deferred during early build.

## Solution

1. **Request IDs** (Go and Python):
   - In `request_log.go`, if `X-Request-Id` is absent, generate a UUID v7 (`github.com/google/uuid`'s NewV7 or a small helper).
   - Set on response header. Add to slog context (`slog.With("request_id", id)`).
   - Propagate to outbound calls (none today; future-proof).
   - Same in `backend-python/app/core/request_log.py`.
2. **Prometheus metrics** (Go):
   - Add `github.com/prometheus/client_golang/prometheus` and register on a separate listener (`:9090`) bound to localhost only. Caddy does NOT expose this externally.
   - Default Go runtime metrics + custom counters/histograms:
     - `http_requests_total{route,method,status}`
     - `http_request_duration_seconds{route,method}` (histogram with sane buckets)
     - `events_created_total`
     - `votes_submitted_total`
     - `sse_connections_active` (gauge)
     - `rate_limit_blocks_total{profile}`
     - `migrations_applied_total`
   - Optional: bind `/metrics` to the public listener but require `HEALTH_RUNTIME_TOKEN`.
3. **OpenTelemetry tracing** (Go):
   - Add `go.opentelemetry.io/otel` SDK with OTLP/gRPC exporter. Default disabled; enabled when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
   - Instrument: HTTP server (otelgin or otelhttp), pgx (`otelpgx`), broker.
   - Sampling: `parentbased_traceidratio` with default 0.05 in production.
4. **OpenTelemetry tracing** (Python):
   - `opentelemetry-instrumentation-fastapi`, `opentelemetry-instrumentation-sqlalchemy`.
5. **Wiring**:
   - Update `docs/DEVELOPMENT.md` with how to run locally with a Tempo + Prometheus + Grafana stack via `docker-compose.observability.yml` (new, opt-in).
   - In production, point OTLP at GCP Cloud Trace via the OTLP-Cloud-Trace exporter or Collector.

## Files affected

- `backend-go/internal/middleware/request_log.go`
- `backend-go/internal/middleware/metrics.go` (new)
- `backend-go/cmd/server/main.go` — register metrics, OTel SDK
- `backend-go/internal/repository/repository.go` — otelpgx wiring
- `backend-go/go.mod` — new deps
- `backend-python/app/core/request_log.py`
- `backend-python/app/main.py` — OTel instrumentation
- `backend-python/pyproject.toml`
- `docker-compose.observability.yml` (new, dev only)
- `docs/DEVELOPMENT.md`

## Validation

1. Automated:
   - Unit test: handler emits `X-Request-Id` header that matches a UUID v7 pattern when none provided.
   - Test that `/metrics` returns text-format with at least the custom counters.
2. Manual:
   - With OTLP enabled to local Jaeger, send a `POST /api/events` and observe an end-to-end span tree (handler → service → repo → pg).
   - Prometheus scrape sees expected metrics and updates as load is generated.
3. Negative:
   - Disable OTLP (`OTEL_EXPORTER_OTLP_ENDPOINT=""`) → app boots, no exporter errors.

## Rollback

Toggle env vars off; metrics endpoint can be removed.

## Done criteria

- [ ] Request IDs generated server-side and logged
- [ ] `/metrics` exposes runtime + custom metrics
- [ ] OTel SDK present and toggleable
- [ ] Python instrumented
- [ ] Local dev stack documented

## Status log

- 2026-04-28: created
