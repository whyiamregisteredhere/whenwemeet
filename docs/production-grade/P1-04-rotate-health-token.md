---
id: P1-04-rotate-health-token
title: Reject default secrets at deploy time
phase: 1
priority: blocker
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Reject default secrets at deploy time

## Problem

`.env.example` ships `HEALTH_RUNTIME_TOKEN=change-me-runtime-token` and similar placeholder values. If an operator copies the example to `deploy/.env.prod` and forgets to rotate, prod runs with a publicly-known token guarding `/healthz/runtime`. `scripts/release_prod.sh` enforces several invariants (CORS origin, trusted proxies, Turnstile hostname) but does not check for default-value leftovers.

## Root cause

The rotation reminder lives only in operator memory.

## Solution

1. Extend the `validate_env_file` step in `scripts/release_prod.sh` (and `tools/deploy_prod_gcp.sh`) to scan the prod env file for any value that:
   - Contains the substring `change-me`, `replace-with`, `your-`, or `example.com`.
   - Equals the literal value of the same key in the committed `.env.example` or `deploy/.env.prod.example`.
2. Add length/quality assertions for known secret keys:
   - `HEALTH_RUNTIME_TOKEN` length ≥ 32, contains at least 1 letter and 1 digit.
   - `PY_ADMIN_PASSWORD` length ≥ 16.
   - `GO_TURNSTILE_SECRET` non-empty when `TURNSTILE_REQUIRE_ON_*=true`.
3. Print actionable error including the offending key and a `openssl rand -hex 32` suggestion.
4. Add a one-time bootstrap helper `tools/gen_secrets.sh` that prints rotated values (does not write any file).
5. Update `docs/SECURITY_NOTES.md` with the rotation checklist.

## Files affected

- `scripts/release_prod.sh`
- `tools/deploy_prod_gcp.sh`
- `tools/gen_secrets.sh` (new)
- `docs/SECURITY_NOTES.md`

## Validation

1. Automated:
   - Unit test (bats) feeds a mock env file containing `change-me` → script exits with the expected error.
   - Same script with rotated values → passes.
2. Manual:
   - Inspect current `deploy/.env.prod` against new gates; rotate any leftovers before next deploy.
3. Negative:
   - Set `HEALTH_RUNTIME_TOKEN=short` → release blocked.

## Rollback

Remove the new gates; no impact on running services.

## Done criteria

- [ ] Gate live in both deploy scripts
- [ ] Tested with intentionally-bad env file
- [ ] `deploy/.env.prod` audited and rotated where needed
- [ ] Rotation checklist in `docs/SECURITY_NOTES.md`

## Status log

- 2026-04-28: created
