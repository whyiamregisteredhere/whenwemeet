---
id: P4-24-postgres-indexes
title: Postgres + D1 index parity and tuning
phase: 4
priority: medium
effort: S
owner: unassigned
status: not-started
created: 2026-04-28
updated: 2026-04-28
depends_on: []
---

# Postgres + D1 index parity and tuning

## Problem

- `participant_event_hides` PK column ordering may not match the join predicate used by `GetHeatmap`, `GetSlotVoters`, and `GetParticipants` (`LEFT JOIN ... ON h.participant_id = p.id AND h.event_id = p.event_id`). If the PK is `(event_id, participant_id)`, the join can't use it efficiently when only `participant_id` is known on the seek side.
- D1 schema (`db/schema_d1.sql`) is missing parity indexes that exist in Postgres: `event_slots(event_id, day_sort, time_sort)` and `availability(slot_start_utc)`. Edge query plans differ from prod, hidden behaviour drift.
- Possible partial index opportunity on `availability` filtering out `cannot_make` votes if they are common.

## Root cause

Index design happened in the Postgres line first; D1 schema was updated piecemeal.

## Solution

1. **Verify hides PK** in `backend-go/migrations/0002_participant_event_hides.sql`. If leading column is `event_id`, add migration `0007_pevent_hides_pid_event_index.sql`:
   ```
   CREATE INDEX IF NOT EXISTS idx_pevent_hides_pid_event
     ON participant_event_hides (participant_id, event_id);
   ```
2. **Capture EXPLAIN ANALYZE** for the three hot joins on a representative dataset, before and after the new index. Save to `docs/perf/explain-2026-04-28.md`.
3. **D1 parity** — update `db/schema_d1.sql`:
   ```
   CREATE INDEX IF NOT EXISTS idx_event_slots_event_day_time
     ON event_slots(event_id, day_sort, time_sort);
   CREATE INDEX IF NOT EXISTS idx_availability_slot_start_utc
     ON availability(slot_start_utc);
   ```
4. **Optional partial index** on availability — only if EXPLAIN proves benefit:
   ```
   CREATE INDEX IF NOT EXISTS idx_availability_active
     ON availability (participant_id, slot_start_utc)
     WHERE vote_type IN ('available','if_needed');
   ```
   Decide based on data distribution.
5. **Auto-analyze hint**: tune `ALTER TABLE availability SET (autovacuum_analyze_scale_factor = 0.05)` so stats stay fresh on hot voting tables.

## Files affected

- `backend-go/migrations/0007_pevent_hides_pid_event_index.sql` (new, conditional)
- `backend-go/migrations/0008_availability_partial_index.sql` (new, optional)
- `db/schema_d1.sql`
- `docs/perf/explain-2026-04-28.md` (new)

## Validation

1. Automated:
   - CI integration test confirms migrations apply cleanly to a fresh DB.
2. Manual:
   - On staging Postgres, run the three hot queries with `EXPLAIN (ANALYZE, BUFFERS)` before and after; expect index scans replacing seq scans on `participant_event_hides`.
   - Re-run k6 load test (P4-25) and compare p95.
3. Negative:
   - Drop the new index in a sandbox; observe latency regression to confirm the index is in the plan.

## Rollback

`DROP INDEX CONCURRENTLY` on the new indexes if they cause unexpected write amplification.

## Done criteria

- [ ] Hides index verified or added
- [ ] D1 parity indexes added
- [ ] EXPLAIN evidence captured in docs
- [ ] Optional partial index decided based on data
- [ ] No regressions in load test

## Status log

- 2026-04-28: created
