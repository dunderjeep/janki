-- Push notifications: each device that said yes to janki's notifications, and
-- each reminder already sent, so a restart or a second server never sends one twice.
CREATE SCHEMA IF NOT EXISTS push;

CREATE TABLE IF NOT EXISTS push.subscriptions (
  -- The push service's URL for this device (Apple's, Google's, Mozilla's).
  endpoint    text PRIMARY KEY,
  -- Whose device: the notes DID, as the routine and the rest of Next are.
  owner_did   text NOT NULL,
  p256dh      text NOT NULL,
  auth        text NOT NULL,
  -- The device's time zone ('Europe/Oslo'): a 06:00 reminder is 06:00 there.
  tz          text NOT NULL DEFAULT 'UTC',
  -- 'iPhone', 'Linux Chrome': which device this is, in the settings list.
  label       text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_owner ON push.subscriptions (owner_did);

CREATE TABLE IF NOT EXISTS push.sent (
  owner_did  text NOT NULL,
  -- What it reminded of: 'routine:drikk vann før kaffe'.
  key        text NOT NULL,
  -- The day it was for, on the device's clock.
  day        date NOT NULL,
  sent_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_did, key, day)
);
