---
id: P5-28-python-tests-and-logging
title: Python tests + structured logging
phase: 5
priority: medium
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Python tests + structured logging

## Problem

`backend-python/tests/` has only three files (`test_admin_security.py`, `test_service.py`, `test_timezone.py`). The admin surface, the duplicate `/api/events` endpoint, and error mapping are largely untested. `app/core/request_log.py` uses `logging.basicConfig(level=INFO)` with `json.dumps` payloads passed as the message string — log lines are JSON-in-message rather than first-class structured logs, breaking downstream parsing.

## Root cause

backend-python is a secondary surface that has not received the same investment as backend-go.

## Solution

1. **Switch to `structlog`**:
   - Add `structlog` to `backend-python/pyproject.toml`.
   - Configure once at app start: timestamper, level, JSON renderer, context vars (request_id, route, method, status, latency_ms, client_ip).
   - Replace `request_log.py` to use `structlog.contextvars.bind_contextvars` per request.
   - Match field names to backend-go's slog output (`ts`, `level`, `msg`, `request_id`, `route`, `method`, `status`, `latency_ms`, `client_ip`, `user_agent`, `referer`).
   - Apply IP minimisation if P2-11 enabled.
2. **API integration tests** using `httpx.AsyncClient` against the FastAPI app via `ASGITransport`:
   - Admin: 401 without auth, 401 wrong creds, 200 right creds, 429 after lockout (P2-08), CSP header present, cache headers correct.
   - `/api/events` POST happy path, validation errors, body-too-large.
   - `/admin/events` list & delete: round-trip a created event, assert visibility, then delete.
   - `/healthz`, `/livez`, `/readyz` (after P3-12).
3. **Coverage target**: ≥70% on `app/api/` and `app/services/`. Add `pytest-cov` and a CI threshold flag.
4. **Add to CI** in P1-01 backend-python job: `pytest -q --cov=app --cov-fail-under=70`.

## Files affected

- `backend-python/pyproject.toml` — `structlog`, `pytest-cov`
- `backend-python/app/core/request_log.py` — rewrite
- `backend-python/app/main.py` — structlog wiring
- `backend-python/tests/test_api_events.py` (new)
- `backend-python/tests/test_admin_routes.py` (new)
- `backend-python/tests/test_health.py` (new)
- `backend-python/tests/conftest.py` (new — shared fixtures)
- `.github/workflows/ci.yml` — coverage threshold

## Validation

1. Automated:
   - `pytest -q` passes locally and in CI with ≥70% coverage on target modules.
   - Sample log line parses as a single JSON object; field names match Go slog.
2. Manual:
   - Tail logs on staging; confirm structured JSON shape and request-id correlation with frontend network errors (request-id header round-trip).
3. Negative:
   - Drop coverage below threshold on a branch → CI fails with the threshold message.

## Rollback

Revert; tests stay (always safe).

## Done criteria

- [ ] structlog-based logging
- [ ] Field names match Go
- [ ] ≥70% coverage on `app/api/` and `app/services/`
- [ ] Coverage gate in CI
- [ ] At least 15 new test cases

## Status log

- 2026-04-28: created
