CREATE TABLE IF NOT EXISTS game_rooms (
  code TEXT PRIMARY KEY,
  room_id UUID NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  state_version BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);
