CREATE TABLE IF NOT EXISTS calendar_connections (
  id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  account_email TEXT NOT NULL DEFAULT '',
  access_token TEXT NOT NULL DEFAULT '',
  refresh_token TEXT NOT NULL DEFAULT '',
  token_expires_at TIMESTAMPTZ,
  scopes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, provider)
);

ALTER TABLE calendar_connections DROP CONSTRAINT IF EXISTS calendar_connections_provider_check;
ALTER TABLE calendar_connections
  ADD CONSTRAINT calendar_connections_provider_check
  CHECK (provider IN ('google', 'outlook'));

ALTER TABLE calendar_connections DROP CONSTRAINT IF EXISTS calendar_connections_status_check;
ALTER TABLE calendar_connections
  ADD CONSTRAINT calendar_connections_status_check
  CHECK (status IN ('active', 'revoked', 'error'));

CREATE INDEX IF NOT EXISTS idx_calendar_connections_event_id ON calendar_connections(event_id);
CREATE INDEX IF NOT EXISTS idx_calendar_connections_provider ON calendar_connections(provider);

CREATE TABLE IF NOT EXISTS calendar_connection_calendars (
  id UUID PRIMARY KEY,
  connection_id UUID NOT NULL REFERENCES calendar_connections(id) ON DELETE CASCADE,
  provider_calendar_id TEXT NOT NULL,
  name TEXT NOT NULL,
  selected_for_conflicts BOOLEAN NOT NULL DEFAULT TRUE,
  selected_for_writeback BOOLEAN NOT NULL DEFAULT FALSE,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (connection_id, provider_calendar_id)
);

CREATE INDEX IF NOT EXISTS idx_calendar_connection_calendars_connection_id ON calendar_connection_calendars(connection_id);
