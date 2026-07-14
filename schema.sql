-- Reference schema for the Water Tracker.
-- NOTE: You do NOT need to run this manually — the API auto-creates the
-- table and index on the first request (see lib/db.js -> ensureSchema()).
-- This file exists purely as documentation / for manual setup if you want it.

CREATE TABLE IF NOT EXISTS water_logs (
  id         BIGSERIAL PRIMARY KEY,
  amount_ml  INTEGER      NOT NULL DEFAULT 1000, -- 1000 ml = 1 L per tap
  source     TEXT         NOT NULL DEFAULT 'nfc',
  logged_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS water_logs_logged_at_idx ON water_logs (logged_at);
