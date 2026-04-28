---
id: P2-09-cors-validation
title: Validate CORS origins at boot
phase: 2
priority: medium
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Validate CORS origins at boot

## Problem

`config.Load` parses `GO_CORS_ORIGINS` as a comma-separated list and passes it to `gin-contrib/cors` with `AllowCredentials: true`. There is no validation: an operator setting `GO_CORS_ORIGINS=*` would have the library silently refuse `*` with credentials (browser side), but a comma-list containing a hostile entry like `https://evil.example` would be accepted. `null`, plain IPs, or `http://` origins in production are not rejected.

## Root cause

`config.Load` trusts operator input.

## Solution

1. After parsing the origin list in `backend-go/internal/config/config.go`, run a validator that:
   - Trims whitespace, drops empty entries.
   - Rejects `*`, `null`.
   - Parses each entry with `url.Parse`; require non-empty scheme and host.
   - In production (`GIN_MODE=release` or `APP_ENV=production`), require scheme `https`.
   - Reject if scheme is `http` and host is not `localhost`/`127.0.0.1`/`::1`.
   - Reject hosts that are bare IPs in production.
2. Fail fast at startup with an actionable error message naming the offending value.
3. Add unit tests in `backend-go/internal/config/config_test.go` covering each rule.
4. Mirror the same validation in `backend-python/app/core/config.py` for the Python admin surface.

## Files affected

- `backend-go/internal/config/config.go`
- `backend-go/internal/config/config_test.go`
- `backend-python/app/core/config.py`
- `backend-python/tests/test_config.py` (new)

## Validation

1. Automated:
   - Unit tests cover each reject branch.
2. Manual:
   - Set `GO_CORS_ORIGINS=*` → boot fails with `"wildcard not permitted with credentials"`.
   - Set `GO_CORS_ORIGINS=http://prod.example.com` with `GIN_MODE=release` → boot fails with `"http scheme not permitted in production"`.
   - Valid prod config (e.g., `https://whenwemeet.io`) boots normally.
3. Negative:
   - Append a hostile origin to the list → boot fails listing the bad entry.

## Rollback

Remove the validator; behaviour returns to permissive parsing.

## Done criteria

- [ ] Validator merged
- [ ] Tests in CI
- [ ] Confirmed on staging boot logs
- [ ] Documented in `docs/SECURITY_NOTES.md`

## Status log

- 2026-04-28: created
