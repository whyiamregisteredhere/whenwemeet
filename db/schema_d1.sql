-- whenwemeet.io D1 Schema (migrated from PostgreSQL)
-- Cloudflare D1 = SQLite. No UUID, TIMESTAMPTZ, or array types.
-- IDs are TEXT (uuid v4 generated at app level).
-- Timestamps are TEXT (ISO 8601 strings).
-- Arrays stored as JSON TEXT.

-- ============================================================
-- EVENTS
-- ============================================================
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  background_image_data_url TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL DEFAULT 'one_time',
  event_timezone TEXT NOT NULL,
  slot_duration_minutes INTEGER NOT NULL DEFAULT 30,
  allow_if_needed INTEGER NOT NULL DEFAULT 0,
  anonymous_mode INTEGER NOT NULL DEFAULT 0,
  require_contact INTEGER NOT NULL DEFAULT 0,
  contact_label TEXT NOT NULL DEFAULT '',
  require_comment INTEGER NOT NULL DEFAULT 0,
  comment_label TEXT NOT NULL DEFAULT '',
  any_time INTEGER NOT NULL DEFAULT 0,
  one_time_dates TEXT NOT NULL DEFAULT '[]',
  recurring_weekdays TEXT NOT NULL DEFAULT '[]',
  access_passcode_hash TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  daily_start_time TEXT NOT NULL,
  daily_end_time TEXT NOT NULL,
  is_locked INTEGER NOT NULL DEFAULT 0,
  locked_slot_start_utc TEXT,
  locked_slot_end_utc TEXT,
  organizer_token_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_accessed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_slug ON events(slug);
CREATE INDEX IF NOT EXISTS idx_events_expires_at ON events(expires_at);

-- ============================================================
-- EVENT SLOTS (pre-computed time grid)
-- ============================================================
CREATE TABLE IF NOT EXISTS event_slots (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  slot_start_utc TEXT NOT NULL,
  slot_end_utc TEXT NOT NULL,
  day_key TEXT NOT NULL,
  day_label TEXT NOT NULL,
  day_sort INTEGER NOT NULL,
  time_key TEXT NOT NULL,
  time_label TEXT NOT NULL,
  time_sort INTEGER NOT NULL,
  UNIQUE(event_id, slot_start_utc)
);

CREATE INDEX IF NOT EXISTS idx_event_slots_event ON event_slots(event_id);

-- ============================================================
-- PARTICIPANTS
-- ============================================================
CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL,
  edit_token_hash TEXT NOT NULL,
  contact_value TEXT NOT NULL DEFAULT '',
  organizer_note TEXT NOT NULL DEFAULT '',
  -- notification_email / notify_on_finalize: unused (no email is sent); always '' / 0.
  notification_email TEXT NOT NULL DEFAULT '',
  notify_on_finalize INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_participants_event ON participants(event_id);

-- ============================================================
-- AVAILABILITY (votes)
-- ============================================================
CREATE TABLE IF NOT EXISTS availability (
  id TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  slot_start_utc TEXT NOT NULL,
  slot_end_utc TEXT NOT NULL,
  vote_type TEXT NOT NULL DEFAULT 'available',
  UNIQUE(participant_id, slot_start_utc)
);

CREATE INDEX IF NOT EXISTS idx_availability_participant ON availability(participant_id);

-- ============================================================
-- LOCKED SLOTS (finalized time)
-- ============================================================
CREATE TABLE IF NOT EXISTS event_locked_slots (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  slot_start_utc TEXT NOT NULL,
  slot_end_utc TEXT NOT NULL,
  PRIMARY KEY (event_id, slot_start_utc)
);

-- ============================================================
-- PARTICIPANT EVENT HIDES
-- ============================================================
CREATE TABLE IF NOT EXISTS participant_event_hides (
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  hidden_at TEXT NOT NULL,
  PRIMARY KEY (participant_id, event_id)
);

-- ============================================================
-- CALENDAR CONNECTIONS (Google/Outlook OAuth)
-- ============================================================
CREATE TABLE IF NOT EXISTS calendar_connections (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  account_email TEXT,
  access_token TEXT,
  refresh_token TEXT,
  token_expires_at TEXT,
  scopes TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(event_id, provider)
);

-- ============================================================
-- CALENDAR CONNECTION CALENDARS
-- ============================================================
CREATE TABLE IF NOT EXISTS calendar_connection_calendars (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES calendar_connections(id) ON DELETE CASCADE,
  provider_calendar_id TEXT NOT NULL,
  name TEXT NOT NULL,
  selected_for_conflicts INTEGER NOT NULL DEFAULT 1,
  selected_for_writeback INTEGER NOT NULL DEFAULT 0,
  is_primary INTEGER NOT NULL DEFAULT 0,
  UNIQUE(connection_id, provider_calendar_id)
);

-- ============================================================
-- FEEDBACK (append-only log)
-- ============================================================
CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  page TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- ============================================================
-- GROUPS (in-memory in Go, persisted in D1)
-- ============================================================
-- groups / group_events: unused since the Groups feature was removed; kept to avoid a production migration.
CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS group_events (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL,
  PRIMARY KEY (group_id, event_id)
);

-- ============================================================
-- RATE LIMITING (optional — can use KV instead)
-- ============================================================
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL,
  window TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (key, window)
);

-- ============================================================
-- USAGE COUNTERS (operator dashboard; outlive event retention)
-- ============================================================
-- Aggregate counts only. period is YYYY-MM-DD for event counters, and YYYY-MM-DD, YYYY-Www,
-- YYYY-MM or YYYY for active_events / active_voters (see functions/api/_usage.js).
CREATE TABLE IF NOT EXISTS usage_counts (
  period TEXT NOT NULL,
  metric TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (period, metric)
) WITHOUT ROWID;

-- Random event / participant ids seen in the current period, only to count each once.
-- Pruned when the period is over.
CREATE TABLE IF NOT EXISTS usage_active (
  period TEXT NOT NULL,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  PRIMARY KEY (period, kind, subject)
) WITHOUT ROWID;

-- ============================================================
-- TELEGRAM BOT (functions/api/telegram.js, functions/api/_telegram.js)
-- ============================================================
-- A setup is a /whenwemeet card waiting for its creator to fill in the form (deleted when used
-- or after 7 days). telegram_events links an event to its group card and creator; it goes
-- with the event (retention, delete). Only Telegram ids are stored: no names, no messages.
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

-- ============================================================
-- DISCORD BOT (functions/api/discord.js, functions/api/_discord.js)
-- ============================================================
-- Same shape as the Telegram tables. discord_setups holds a /whenwemeet card until its
-- creator finishes the web form (or for 7 days). discord_events links an event to its channel
-- card; it goes with the event. Discord ids are 64-bit snowflakes, so they are stored as text.
-- Only Discord ids are stored: no names, no messages.
CREATE TABLE IF NOT EXISTS discord_setups (
  id TEXT PRIMARY KEY,                 -- random, carried in the creator's private Set up link
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,            -- the card that becomes the event card
  creator_id TEXT NOT NULL,            -- Discord user who ran /whenwemeet
  title TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_discord_setups_created ON discord_setups(created_at);
CREATE TABLE IF NOT EXISTS discord_events (
  event_id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  creator_id TEXT NOT NULL,
  card_updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_discord_events_creator ON discord_events(creator_id);
