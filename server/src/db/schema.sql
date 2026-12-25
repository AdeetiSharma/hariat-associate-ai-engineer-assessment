CREATE TABLE IF NOT EXISTS users (
  -- Reserved: authentication/user identity integration.
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  -- Reserved: short-lived session context.
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trips (
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id),
  session_id UUID REFERENCES sessions(id),
  status TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  request_text TEXT,
  route_distance_meters DOUBLE PRECISION,
  route_duration_seconds DOUBLE PRECISION,
  route_geometry JSONB, -- Reserved/unused: route starts at precise origin; privacy default omits geometry.
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stops (
  id UUID PRIMARY KEY,
  trip_id UUID REFERENCES trips(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  place_name TEXT,
  provider_place_id TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION, -- Coordinates are stored for the destination only.
  source TEXT
);

CREATE TABLE IF NOT EXISTS preferences (
  -- Reserved: persisted user preferences.
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value JSONB NOT NULL,
  UNIQUE (user_id, key)
);

CREATE TABLE IF NOT EXISTS eval_events (
  -- Reserved: evaluation trace/quality events.
  id UUID PRIMARY KEY,
  trip_id UUID REFERENCES trips(id),
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
