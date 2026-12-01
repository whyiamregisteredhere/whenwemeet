-- 2026-12-01: recompute events.expires_at from the retention policy.
-- Rows created before retention existed carry stale dates; the purge looks up candidates
-- by expires_at, so this makes it find them on time. Idempotent; deletes nothing.
-- Apply: wrangler d1 execute whenwemeet-db --remote --file=db/migrations/2026-12-01-backfill-expires-at.sql
UPDATE events SET expires_at = CASE
  WHEN event_type <> 'recurring' AND date(end_date) IS NOT NULL
    THEN strftime('%Y-%m-%dT%H:%M:%fZ', end_date, '+15 days')
  ELSE strftime('%Y-%m-%dT%H:%M:%fZ', COALESCE(last_accessed_at, created_at), '+60 days')
END;
