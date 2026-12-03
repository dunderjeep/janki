-- Opt-in push messages beyond reminders, per person: off until turned on in
-- Settings → Notifications. 'dough' is the morning nudge with the count of
-- Dough projects that need a move today.
CREATE TABLE IF NOT EXISTS push.prefs (
  owner_did  text NOT NULL,
  key        text NOT NULL,
  enabled    boolean NOT NULL DEFAULT false,
  -- HH:MM on the device's clock.
  at         text NOT NULL DEFAULT '08:00',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_did, key)
);
