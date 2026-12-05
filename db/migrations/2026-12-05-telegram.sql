-- 2026-12-05: tables for the Telegram bot (functions/api/telegram.js).
-- Additive and idempotent: safe to run before or after deploying the code that uses them.
-- Apply: wrangler d1 execute whenwemeet-db --remote --file=db/migrations/2026-12-05-telegram.sql
CREATE TABLE IF NOT EXISTS telegram_setups (
  id TEXT PRIMARY KEY,                 -- random, carried in the Mini App start link
  chat_id INTEGER NOT NULL,
  message_id INTEGER NOT NULL,         -- the card that becomes the event card
  creator_id INTEGER NOT NULL,         -- Telegram user who typed /whenwemeet
  title TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS telegram_events (
  event_id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  chat_id INTEGER,                     -- NULL when created in a private chat
  message_id INTEGER,
  creator_id INTEGER NOT NULL,
  card_updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_telegram_events_chat ON telegram_events(chat_id);
CREATE INDEX IF NOT EXISTS idx_telegram_events_creator ON telegram_events(creator_id);
