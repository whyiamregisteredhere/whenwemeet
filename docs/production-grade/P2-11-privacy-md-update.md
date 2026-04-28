---
id: P2-11-privacy-md-update
title: PRIVACY.md disclosure of server logs
phase: 2
priority: medium
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# PRIVACY.md disclosure of server logs

## Problem

`backend-go/internal/middleware/request_log.go` logs `client_ip`, `user_agent`, `referer`, route, status, latency, and byte counts on every request. `PRIVACY.md` does not disclose this access logging or its retention policy. This is a privacy-disclosure gap (and a soft compliance gap under privacy regimes that require notice of personal-data processing).

## Root cause

PRIVACY.md was written from a product-data perspective, not an operational-logs perspective.

## Solution

1. Add a "Server logs" section to `PRIVACY.md` describing:
   - Fields logged: timestamp, method, path, status, latency, bytes, client IP, user-agent, referer, request id, response code.
   - Retention: 30 days (define and enforce — see step 3).
   - Purpose: abuse mitigation, debugging, capacity planning.
   - No third-party log sharing; no log-based ad targeting.
   - Operator access: limited to maintainers; logs are not exposed to event organizers or participants.
2. Optional but recommended: implement IP minimisation in `request_log.go`:
   - For IPv4, mask the last octet (`a.b.c.0`).
   - For IPv6, keep only the /64 prefix.
   - Toggle via env `LOG_IP_MINIMIZATION=true` (default true in production).
   - Keep full IP only for the rate-limit middleware (in-memory, ephemeral).
3. Document the 30-day retention enforcement strategy. For container stdout logs forwarded to Cloud Logging, configure a log retention policy of 30 days on the GCP project (`gcloud logging buckets update`). Add to `docs/DR_RUNBOOK.md` (P3-19).
4. Cross-link from `docs/SECURITY_NOTES.md`.

## Files affected

- `PRIVACY.md`
- `backend-go/internal/middleware/request_log.go` — IP minimisation
- `backend-go/internal/middleware/request_log_test.go` — assert minimised form
- `docs/SECURITY_NOTES.md`
- `docs/DR_RUNBOOK.md` (P3-19) — log retention

## Validation

1. Automated:
   - Unit test asserts that logged `client_ip` for `198.51.100.42` is `198.51.100.0` when minimisation is on.
2. Manual:
   - Inspect Cloud Logging on staging; verify minimised IPs.
   - Confirm GCP log retention bucket policy is 30 days.
3. Negative:
   - Disable minimisation via env on a test branch; full IP appears in logs (sanity).

## Rollback

Revert `PRIVACY.md` and the middleware change; nothing destructive.

## Done criteria

- [ ] PRIVACY.md updated and published
- [ ] IP minimisation deployed (if chosen)
- [ ] GCP log retention set to 30 days
- [ ] Cross-linked in `docs/SECURITY_NOTES.md`

## Status log

- 2026-04-28: created
