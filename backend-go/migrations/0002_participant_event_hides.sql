CREATE TABLE IF NOT EXISTS participant_event_hides (
  participant_id UUID NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  hidden_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (participant_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_participant_event_hides_event_id ON participant_event_hides(event_id);