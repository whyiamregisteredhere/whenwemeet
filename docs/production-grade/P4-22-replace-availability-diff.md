---
id: P4-22-replace-availability-diff
title: Diff-based ReplaceAvailability
phase: 4
priority: high
effort: M
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Diff-based ReplaceAvailability

## Problem

`backend-go/internal/repository/repository.go` `ReplaceAvailability` opens a transaction, runs `DELETE FROM availability WHERE participant_id = $1`, then issues a `pgx.Batch` of `INSERT ... ON CONFLICT (participant_id, slot_start_utc) DO UPDATE` for every slot in the new vote. Because the `DELETE` already wiped all rows for that participant, the `ON CONFLICT` branch is dead code (vestige). Functionally correct but wasteful: a 30-slot vote is 31 statements per submit. At high RPS this dominates write CPU on Postgres.

## Root cause

Iterative implementation that grew without revisiting.

## Solution

1. **Diff approach** in a single transaction:
   - Read existing `(slot_start_utc, vote_type)` for the participant (`SELECT ... WHERE participant_id = $1`).
   - Compute three sets in Go: `toUpsert` (added or vote_type changed), `toDelete` (existing slot not in incoming), `unchanged` (no-op).
   - Single bulk upsert via `UNNEST` arrays:
     ```
     INSERT INTO availability (participant_id, slot_start_utc, vote_type)
     SELECT $1, t.start, t.vote
     FROM unnest($2::timestamptz[], $3::text[]) AS t(start, vote)
     ON CONFLICT (participant_id, slot_start_utc) DO UPDATE
       SET vote_type = EXCLUDED.vote_type
       WHERE availability.vote_type IS DISTINCT FROM EXCLUDED.vote_type;
     ```
   - Single bulk delete:
     ```
     DELETE FROM availability
     WHERE participant_id = $1
       AND slot_start_utc = ANY($2::timestamptz[]);
     ```
2. **Concurrency**: keep the existing transaction. Optional: take a `pg_advisory_xact_lock(hashtext(participant_id::text))` to serialise concurrent submits from the same participant; closes the rare interleave window.
3. **Benchmarks** in `repository_bench_test.go` comparing old vs new for 30, 60, 200 slots.
4. **Logical equivalence test**: random vote sequences (oracle = old impl recreated in test code) produce identical end-state rows.

## Files affected

- `backend-go/internal/repository/repository.go`
- `backend-go/internal/repository/repository_test.go`
- `backend-go/internal/repository/repository_bench_test.go` (new)

## Validation

1. Automated:
   - Bench shows ≥3x throughput at 30 slots.
   - Equivalence test: 1000 random vote sequences yield identical row sets vs reference impl.
   - Existing handler/service tests pass unchanged.
2. Manual on staging:
   - k6 `event-mixed-voting.js` at e16 — compare p95 before/after; expect lower latency.
   - `pg_stat_statements` shows fewer statements per second.
3. Negative:
   - Inject failure mid-tx → row state is consistent (no partial vote applied; PG rolls back).

## Rollback

Revert; behaviour identical to today.

## Done criteria

- [ ] New impl merged
- [ ] Benchmarks show ≥3x throughput at 30 slots
- [ ] Equivalence test in CI
- [ ] Production p95 improvement measured (P4-25 baseline)

## Status log

- 2026-04-28: created
