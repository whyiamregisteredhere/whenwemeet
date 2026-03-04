CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  background_image_data_url TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL DEFAULT 'one_time',
  event_timezone TEXT NOT NULL,
  slot_duration_minutes INTEGER NOT NULL DEFAULT 30,
  anonymous_mode BOOLEAN NOT NULL DEFAULT FALSE,
  access_passcode_hash TEXT NOT NULL DEFAULT '',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  daily_start_time TIME NOT NULL,
  daily_end_time TIME NOT NULL,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  locked_slot_start_utc TIMESTAMPTZ,
  locked_slot_end_utc TIMESTAMPTZ,
  organizer_token_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_events_slug ON events(slug);
CREATE INDEX IF NOT EXISTS idx_events_expires_at ON events(expires_at);
ALTER TABLE events ADD COLUMN IF NOT EXISTS last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE INDEX IF NOT EXISTS idx_events_last_accessed_at ON events(last_accessed_at);
ALTER TABLE events ADD COLUMN IF NOT EXISTS event_type TEXT NOT NULL DEFAULT 'one_time';
ALTER TABLE events ADD COLUMN IF NOT EXISTS allow_if_needed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE events ADD COLUMN IF NOT EXISTS slot_duration_minutes INTEGER NOT NULL DEFAULT 30;
ALTER TABLE events ADD COLUMN IF NOT EXISTS anonymous_mode BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE events ADD COLUMN IF NOT EXISTS access_passcode_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS background_image_data_url TEXT NOT NULL DEFAULT '';
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_slot_duration_minutes_check;
ALTER TABLE events ADD CONSTRAINT events_slot_duration_minutes_check CHECK (slot_duration_minutes >= 15 AND slot_duration_minutes <= 1440 AND slot_duration_minutes % 15 = 0);

CREATE TABLE IF NOT EXISTS participants (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL,
  edit_token_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE participants ADD COLUMN IF NOT EXISTS notification_email TEXT NOT NULL DEFAULT '';
ALTER TABLE participants ADD COLUMN IF NOT EXISTS notify_on_finalize BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_participants_event_id ON participants(event_id);

CREATE TABLE IF NOT EXISTS availability (
  id UUID PRIMARY KEY,
  participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  slot_start_utc TIMESTAMPTZ NOT NULL,
  slot_end_utc TIMESTAMPTZ NOT NULL,
  vote_type TEXT NOT NULL DEFAULT 'available',
  UNIQUE(participant_id, slot_start_utc)
);

ALTER TABLE availability ADD COLUMN IF NOT EXISTS vote_type TEXT NOT NULL DEFAULT 'available';
ALTER TABLE availability DROP CONSTRAINT IF EXISTS availability_vote_type_check;
ALTER TABLE availability ADD CONSTRAINT availability_vote_type_check CHECK (vote_type IN ('available', 'if_needed', 'cannot_make'));

CREATE INDEX IF NOT EXISTS idx_availability_participant_id ON availability(participant_id);
CREATE INDEX IF NOT EXISTS idx_availability_slot_start_utc ON availability(slot_start_utc);
CREATE INDEX IF NOT EXISTS idx_availability_participant_slot ON availability(participant_id, slot_start_utc);

CREATE TABLE IF NOT EXISTS event_slots (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  slot_start_utc TIMESTAMPTZ NOT NULL,
  slot_end_utc TIMESTAMPTZ NOT NULL,
  day_key TEXT NOT NULL,
  day_label TEXT NOT NULL,
  day_sort INTEGER NOT NULL,
  time_key TEXT NOT NULL,
  time_label TEXT NOT NULL,
  time_sort INTEGER NOT NULL,
  UNIQUE(event_id, slot_start_utc)
);

CREATE INDEX IF NOT EXISTS idx_event_slots_event_id ON event_slots(event_id);
CREATE INDEX IF NOT EXISTS idx_event_slots_event_day_time ON event_slots(event_id, day_sort, time_sort);

CREATE TABLE IF NOT EXISTS event_locked_slots (
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  slot_start_utc TIMESTAMPTZ NOT NULL,
  slot_end_utc TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (event_id, slot_start_utc)
);

CREATE INDEX IF NOT EXISTS idx_event_locked_slots_event_id ON event_locked_slots(event_id);
