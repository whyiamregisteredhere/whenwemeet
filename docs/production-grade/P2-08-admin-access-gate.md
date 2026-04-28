---
id: P2-08-admin-access-gate
title: Network-level gate for /admin
phase: 2
priority: medium
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Network-level gate for /admin

## Problem

`backend-python` `/admin*` is protected only by HTTP Basic auth driven by `PY_ADMIN_USERNAME` / `PY_ADMIN_PASSWORD`. If credentials are weak, leaked, or accidentally unset (returns 404 in current code, but easy to misconfigure to be open), the entire admin surface is reachable from the public internet. There is no IP allow-list and no per-IP failed-auth lockout.

## Root cause

Admin was added quickly with the simplest auth that worked.

## Solution

Two complementary layers:

1. **Network-level gate (Caddy)** — primary defence:
   - In `deploy/Caddyfile`, replace the existing `handle /admin*` block with one that rejects requests whose `CF-Connecting-IP` is not in `ADMIN_ALLOW_CIDRS` (read from env). Use Caddy's `@matcher` with `client_ip` matcher.
   - Alternative path: integrate Cloudflare Access. Enable a Cloudflare Access application on `whenwemeet.io/admin*` (Terraform: `cloudflare_zero_trust_access_application`). Caddy verifies the `Cf-Access-Jwt-Assertion` header via `forward_auth` to `https://<team>.cloudflareaccess.com/cdn-cgi/access/get-identity`.
   - Pick one based on operator preference; document the choice.
2. **App-level lockout (Python)** — defence in depth:
   - Add per-IP failed-auth counter using `asyncio.Lock`-protected in-memory map (acceptable because admin is single-replica). After 3 failed Basic-auth attempts in 15 minutes, return `429` with `Retry-After`. Reset on success.
   - Emit a structured warn log on each failure (request id, IP, UA).
3. Update `.env.example` and `deploy/.env.prod.example` with `ADMIN_ALLOW_CIDRS` and Cloudflare-Access env hints.
4. Update `docs/SECURITY_NOTES.md`.

## Files affected

- `deploy/Caddyfile`
- `infra/cloudflare/main.tf` (if Cloudflare Access path chosen)
- `backend-python/app/api/routes.py` — lockout
- `backend-python/app/core/admin_lockout.py` (new)
- `backend-python/tests/test_admin_security.py` — extend
- `.env.example`, `deploy/.env.prod.example`
- `docs/SECURITY_NOTES.md`

## Validation

1. Automated:
   - Python tests assert lockout after 3 fails and recovery after window.
2. Manual on staging:
   - From a disallowed IP: `curl https://whenwemeet.io/admin` → 403 from Caddy (or Cloudflare Access redirect), Python never sees it.
   - From an allowed IP with wrong creds 5x in a row → 429 lockout from Python.
   - From an allowed IP with correct creds → 200 dashboard renders.
3. Negative:
   - Unset `ADMIN_ALLOW_CIDRS` → Caddy refuses to load (validate in the Caddyfile).

## Rollback

Revert Caddyfile + Python middleware. Lockout map is in-memory only.

## Done criteria

- [ ] Caddy gate live
- [ ] Lockout middleware live
- [ ] Tested from disallowed IP
- [ ] Documented in `docs/SECURITY_NOTES.md`

## Status log

- 2026-04-28: created
