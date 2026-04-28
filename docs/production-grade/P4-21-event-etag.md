---
id: P4-21-event-etag
title: ETag + Cache-Control on event reads
phase: 4
priority: high
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# ETag + Cache-Control on event reads

## Problem

`GET /api/events/:slug` and `GET /api/events/:slug/view` send no `Cache-Control` and no `ETag`. Every poller refresh re-serialises the full event payload (participants, heatmap, slots) and re-transmits it. With many participants and frequent SSE-triggered refetches, this is the dominant bandwidth and CPU cost on hot events.

## Root cause

Caching headers were never added; the SSE broker tracks a per-event revision but it isn't surfaced to HTTP responses.

## Solution

1. **Surface revision** from broker to handlers:
   - `Broker.Revision(eventID) uint64` accessor (atomic counter already incremented on every state mutation).
   - Service `GetEvent` returns `(model, revision, error)`.
2. **Weak ETag** in handlers:
   - Compute `etag := fmt.Sprintf(`W/"%s-%d"`, eventID, revision)`.
   - On request: if `If-None-Match` matches, return `304 Not Modified` with `ETag` header and no body.
   - On miss: set `ETag` and return body.
   - `Cache-Control: private, max-age=0, must-revalidate` (forces revalidate but allows 304).
3. **Cloudflare cache rule** for unauthenticated GETs:
   - In `infra/cloudflare/main.tf`, add a cache rule matching `/api/events/<slug>` GETs **without cookies/auth headers**, with `cache_eligibility = eligible`, `edge_ttl = 5s`, `stale_while_revalidate = 30s`. Skips authenticated organizer requests.
   - Honour `ETag`/`If-None-Match` end-to-end.
4. **Front-end** (`frontend/src/api/client.ts`):
   - Send `If-None-Match` from a per-event `lastEtag` cache stored in `sessionStore`.
   - On `304`, return the cached body.
5. **Same treatment** for `GET /api/events/:slug/view` and `GET /api/events/:slug/top-slots`.

## Files affected

- `backend-go/internal/handlers/stream_broker.go` — `Revision` accessor
- `backend-go/internal/service/service.go` — return revision
- `backend-go/internal/handlers/events.go` — ETag logic
- `backend-go/internal/handlers/handlers_test.go` — new tests
- `infra/cloudflare/main.tf` — cache rule
- `frontend/src/api/client.ts` — If-None-Match handling
- `frontend/src/lib/sessionStore.ts` — etag cache helpers

## Validation

1. Automated:
   - Unit test: first GET returns 200 + ETag; second GET with matching `If-None-Match` returns 304 with empty body.
   - Test: after a vote (state mutation), revision increments → next conditional GET returns 200 with new ETag.
2. Manual:
   - On staging, open an event in two tabs. Generate a vote; both tabs revalidate; observe 304 vs 200 in DevTools.
   - Cloudflare dashboard shows cache hit ratio increase on `/api/events/*`.
   - Compare bytes-on-the-wire before/after a 30-minute load run; expect ≥80% reduction on poll cycle.
3. Negative:
   - Tamper with ETag (force mismatch) → server returns full body (sanity).
   - Change response shape but keep revision unchanged → 304 returned with stale body. *Decision*: include schema-version in ETag prefix to invalidate on deploy.

## Rollback

Strip `ETag`/`If-None-Match` handling; remove Cloudflare cache rule.

## Done criteria

- [ ] ETag returned on event GETs
- [ ] 304 path verified in tests + manual
- [ ] Cloudflare cache rule live
- [ ] Frontend uses `If-None-Match`
- [ ] Bandwidth reduction measured

## Status log

- 2026-04-28: created
