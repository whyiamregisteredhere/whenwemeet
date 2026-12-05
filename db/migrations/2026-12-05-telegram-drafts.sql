-- 2026-12-05: state for the Telegram bot's "create event" conversation (functions/api/telegram.js).
-- Additive and idempotent: safe to run before or after deploying the code that uses it.
-- Apply: wrangler d1 execute whenwemeet-db --remote --file=db/migrations/2026-12-05-telegram-drafts.sql
CREATE TABLE IF NOT EXISTS telegram_drafts (
  user_id INTEGER PRIMARY KEY,
  step TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  dates TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT '',
  creates TEXT NOT NULL DEFAULT '[]', -- create times in the last 24 h, for rate limits
  updated_at TEXT NOT NULL
);
