---
id: P3-16-graceful-shutdown
title: Wire shutdown context to background goroutines and SSE broker
phase: 3
priority: medium
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Wire shutdown context to background goroutines and SSE broker

## Problem

`backend-go/cmd/server/main.go` starts file-sync goroutines and the SSE broker with `context.Background()` rather than a cancellable context tied to shutdown. On SIGTERM:

- `srv.Shutdown` waits for active handlers (15s timeout); long-lived `/api/events/:slug/stream` connections hold it open until the timeout, then are forcibly closed.
- The file-sync goroutine continues mutating WAL state during shutdown, racing with `srv.Shutdown`.
- SSE clients receive a TCP RST; they reconnect, but the experience is worse than necessary.

## Root cause

Shutdown plumbing was wired only to the HTTP server.

## Solution

1. **Single shutdown context** in `main.go`:
   - `ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)`.
   - Pass `ctx` (or a derived context) to file-sync and broker constructors.
2. **Broker drain**:
   - Add `Broker.Drain(ctx context.Context) error` that broadcasts a `{"event":"shutdown"}` SSE message to all subscribers, sets a `draining` flag (rejects new subscribers with 503), and waits up to 5s for clients to disconnect (count subscribers).
   - Frontend `useEventData.ts`: on `shutdown` event, close EventSource and reconnect after a 1–3s jitter (already supported by EventSource auto-reconnect; explicit early reconnect tightens the gap).
3. **Shutdown sequence** in `main.go`:
   - On SIGTERM: stop accepting new connections (`srv.Shutdown(timeoutCtx)` with `30s` timeout, increased from 15s).
   - In parallel: call `broker.Drain(timeoutCtx)`; cancel file-sync context; wait for file-sync to flush WAL on shutdown (final `Sync()` call).
   - Final `db.Close()`.
4. **Long-poll**: handler should select on `ctx.Done()` and return early on shutdown so connections drain.

## Files affected

- `backend-go/cmd/server/main.go`
- `backend-go/internal/handlers/stream_broker.go`
- `backend-go/internal/handlers/stream.go`
- `backend-go/internal/handlers/long_poll.go`
- `backend-go/internal/backup/file_sync.go`
- `frontend/src/hooks/useEventData.ts` — handle `shutdown` event

## Validation

1. Automated:
   - Unit test: spin a broker, subscribe a fake client, call `Drain`, assert client receives the shutdown event and the broker rejects new subscribers.
2. Manual:
   - During a staging deploy, open browser devtools network tab on an event page; observe SSE receives `event: shutdown` then reconnects.
   - Tail backend-go logs; verify "shutdown complete" within 5s of SIGTERM (not the 15s timeout).
   - WAL file integrity: after shutdown, count entries; should match committed Postgres rows (no torn writes).
3. Negative:
   - Force kill (-9) → WAL replay on next boot recovers state (sanity check existing behaviour).

## Rollback

Revert; shutdown reverts to current behaviour.

## Done criteria

- [ ] Shutdown context threaded through goroutines
- [ ] Broker drain + frontend reconnect
- [ ] Long-poll exits on shutdown
- [ ] WAL flushed on shutdown
- [ ] Verified during a staging deploy

## Status log

- 2026-04-28: created
