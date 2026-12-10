-- Overnight Guardian v2 (SOT Section 16). Shared by the worker (src/) and the web app (dashboard/).
-- Idempotent: safe to re-run with `npm run db:migrate`.

CREATE TABLE IF NOT EXISTS users (
  address           TEXT PRIMARY KEY CHECK (address ~ '^0x[0-9a-f]{40}$'), -- always lowercase
  enabled           BOOLEAN     NOT NULL DEFAULT TRUE,                       -- user's own pause/resume
  safety_threshold  NUMERIC(6,4) NOT NULL DEFAULT 1.08 CHECK (safety_threshold BETWEEN 1.01 AND 3),
  simulate_freeze   BOOLEAN     NOT NULL DEFAULT FALSE,  -- admin-only, for transparent demos (SOT 4.4)
  last_health_factor NUMERIC,
  last_checked_at   TIMESTAMPTZ,
  last_status       TEXT,                                -- human-readable result of the latest check
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Only things worth reading later: registrations, setting changes, protective actions, errors.
-- Routine "checked, all fine" results live in users.last_* instead, so this table stays small.
CREATE TABLE IF NOT EXISTS events (
  id          BIGSERIAL PRIMARY KEY,
  address     TEXT,                    -- NULL for global events (worker start, kill switch)
  type        TEXT        NOT NULL,
  payload     JSONB       NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_address_created ON events (address, created_at DESC);

-- Global switches and the worker heartbeat. Keys: 'kill_switch', 'worker_heartbeat'.
CREATE TABLE IF NOT EXISTS control (
  key         TEXT PRIMARY KEY,
  value       JSONB       NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
