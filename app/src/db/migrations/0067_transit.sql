-- Home, for transit times to calendar events (Entur's journey planner).
-- One row per notes owner, as push.subscriptions is keyed.
CREATE SCHEMA IF NOT EXISTS transit;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS transit.home (
  owner_did  text PRIMARY KEY,
  address    text NOT NULL,
  label      text NOT NULL,
  lat        double precision NOT NULL,
  lon        double precision NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
