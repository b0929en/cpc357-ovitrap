-- Smart ovitrap schema (plain PostgreSQL, no extensions).
-- Spatial work (point in polygon, distances) is done in JavaScript with Turf.js,
-- so the same schema runs on a local install and on the cloud VM.
-- Applied by backend/seed.js, which drops and recreates every table.

CREATE TABLE zones (
  id            text PRIMARY KEY,
  kind          text NOT NULL CHECK (kind IN ('zone', 'cell')),
  name          text NOT NULL,
  weight        real,
  target_traps  integer,
  geometry      jsonb NOT NULL            -- GeoJSON geometry (WGS84)
);

CREATE TABLE traps (
  trap_id    text PRIMARY KEY,
  name       text NOT NULL,
  lat        double precision NOT NULL,
  lon        double precision NOT NULL,
  cell_id    text REFERENCES zones (id),
  is_real    boolean NOT NULL DEFAULT false,
  simulated  boolean NOT NULL DEFAULT true
);

CREATE TABLE readings (
  id         bigserial PRIMARY KEY,
  trap_id    text NOT NULL REFERENCES traps (trap_id),
  ts         timestamptz NOT NULL,
  air_c      real,
  rh         real,
  water_c    real,
  rssi       integer,
  simulated  boolean NOT NULL DEFAULT false
);
CREATE INDEX readings_trap_ts_idx ON readings (trap_id, ts DESC);

CREATE TABLE egg_counts (
  id            bigserial PRIMARY KEY,
  trap_id       text NOT NULL REFERENCES traps (trap_id),
  ts            timestamptz NOT NULL,
  count         integer NOT NULL CHECK (count >= 0),
  count_low     integer,
  count_high    integer,
  source        text NOT NULL CHECK (source IN ('seed', 'auto', 'manual')),
  needs_review  boolean NOT NULL DEFAULT false,
  image_path    text,
  note          text,
  simulated     boolean NOT NULL DEFAULT false
);
CREATE INDEX egg_counts_trap_ts_idx ON egg_counts (trap_id, ts DESC);

-- kind: what happened. topic: which rule it belongs to, so a 'clear' can be matched to what it clears.
CREATE TABLE alerts (
  id          bigserial PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now(),
  kind        text NOT NULL CHECK (kind IN ('trap', 'cell', 'offline', 'clear')),
  topic       text NOT NULL CHECK (topic IN ('level', 'online', 'cell')),
  trap_id     text REFERENCES traps (trap_id),
  cell_id     text REFERENCES zones (id),
  level       integer,
  message     text NOT NULL,
  recipients  integer NOT NULL DEFAULT 0,
  sent_at     timestamptz
);
CREATE INDEX alerts_created_idx ON alerts (created_at DESC);

-- Last known state, so alerts fire on changes only. A missing row means "not seen yet": it is
-- recorded without an alert, so starting the server does not send a burst of messages.
CREATE TABLE trap_state (
  trap_id     text PRIMARY KEY REFERENCES traps (trap_id),
  level       integer,
  online      boolean NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cell_state (
  cell_id     text PRIMARY KEY REFERENCES zones (id),
  status      text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE telegram_users (
  chat_id     bigint PRIMARY KEY,
  name        text,
  area_id     text REFERENCES zones (id),   -- null means every area
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE suggestions (
  id        bigserial PRIMARY KEY,
  kind      text NOT NULL CHECK (kind IN ('add', 'remove')),
  trap_id   text REFERENCES traps (trap_id),
  cell_id   text REFERENCES zones (id),
  lat       double precision NOT NULL,
  lon       double precision NOT NULL,
  reason    text NOT NULL,
  status    text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'dismissed'))
);
