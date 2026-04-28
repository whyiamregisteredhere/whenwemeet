---
id: P2-07-csrf-defense
title: CSRF defence on cookie-authenticated writes
phase: 2
priority: medium
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# CSRF defence on cookie-authenticated writes

## Problem

State-changing endpoints accept either an explicit token (`X-Organizer-Token` header / body field) OR an organizer cookie set by `auth_cookies.go`. Cookies are `HttpOnly`, `Secure`, `SameSite=Lax`, which blocks classic cross-site CSRF for non-`GET` methods on modern browsers. There is no double-submit token. The defence relies entirely on `SameSite=Lax`. Any future endpoint that mutates state via `GET`, or any future relaxation to `SameSite=None` (e.g., for embedding), reopens CSRF instantly.

## Root cause

Implicit reliance on browser-level CSRF mitigation; no defence in depth.

## Solution

1. Add a Gin middleware `requireSameOriginForCookieAuth` that runs on all `POST`/`PUT`/`PATCH`/`DELETE` routes under `/api/`:
   - If the request authenticates via the organizer cookie (no header/body token present), require one of:
     - `Sec-Fetch-Site` ∈ {`same-origin`, `same-site`, `none`}, OR
     - `Origin` header value ∈ allow-list (built from `cfg.CORSOrigins`), OR
     - `Origin` absent and `Referer` matches an allow-listed origin (legacy clients).
   - If the request authenticates via explicit token (no cookie required), skip the check.
2. On failure, return `403 {"error":"csrf"}` and log a structured event with request id, route, and evidence headers.
3. Add unit tests in `backend-go/internal/middleware/csrf_test.go` covering each branch.
4. Document in `docs/SECURITY_NOTES.md` and reference from PRIVACY/security docs.

## Files affected

- `backend-go/internal/middleware/csrf.go` (new)
- `backend-go/internal/middleware/csrf_test.go` (new)
- `backend-go/cmd/server/main.go` — register middleware
- `docs/SECURITY_NOTES.md`

## Validation

1. Automated:
   - Unit tests cover: same-origin POST with cookie → 200; cross-site POST with cookie → 403; CLI request with header token → 200; missing Sec-Fetch-Site with allow-listed Origin → 200.
2. Manual:
   - From browser devtools, attempt an `Origin: https://evil.example` POST against staging → 403.
   - Normal app usage on staging → unaffected.
3. Negative:
   - Temporarily disable middleware → cross-site POST succeeds. Confirms middleware is the gate.

## Rollback

Remove the middleware registration line; behaviour reverts.

## Done criteria

- [ ] Middleware deployed
- [ ] Unit tests in CI
- [ ] No production regressions reported for 7 days
- [ ] Documented in `docs/SECURITY_NOTES.md`

## Status log

- 2026-04-28: created
