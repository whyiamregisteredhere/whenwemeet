-- 2026-12-04: usage counters for the Grafana dashboard (see functions/api/_usage.js).
-- Creates the two tables, then backfills daily events_created / participants_joined from the
-- events that retention has not deleted yet (older history is gone and cannot be recovered).
-- Additive and idempotent: safe to run before or after deploying the code that writes them.
-- Apply: wrangler d1 execute whenwemeet-db --remote --file=db/migrations/2026-12-04-usage-counters.sql
CREATE TABLE IF NOT EXISTS usage_counts (
  period TEXT NOT NULL,
  metric TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (period, metric)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS usage_active (
  period TEXT NOT NULL,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  PRIMARY KEY (period, kind, subject)
) WITHOUT ROWID;

INSERT INTO usage_counts (period, metric, count)
  SELECT substr(created_at, 1, 10), 'events_created', COUNT(*)
  FROM events WHERE title NOT GLOB 'prod-smoke-*' GROUP BY substr(created_at, 1, 10)
  ON CONFLICT(period, metric) DO UPDATE SET count = MAX(count, excluded.count);

INSERT INTO usage_counts (period, metric, count)
  SELECT substr(p.created_at, 1, 10), 'participants_joined', COUNT(*)
  FROM participants p JOIN events e ON e.id = p.event_id
  WHERE e.title NOT GLOB 'prod-smoke-*' GROUP BY substr(p.created_at, 1, 10)
  ON CONFLICT(period, metric) DO UPDATE SET count = MAX(count, excluded.count);
