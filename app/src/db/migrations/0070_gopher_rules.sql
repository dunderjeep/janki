-- Gopher's automation rules. A rule names some cases and the decision to make
-- for them. It starts in shadow: it only says what it would decide, and your
-- own decisions are scored against it. Auto mode is earned (3 agreements, no
-- disagreement since the rule last changed) and lost again when you reopen a
-- case it decided.
CREATE TABLE IF NOT EXISTS gopher.rules (
  id               bigserial PRIMARY KEY,
  owner_uid        text NOT NULL,
  name             text NOT NULL,
  enabled          boolean NOT NULL DEFAULT true,
  mode             text NOT NULL DEFAULT 'shadow' CHECK (mode IN ('shadow', 'auto')),
  -- Which cases: { source?, refPrefix?, reasons?: [], maxSeverity, aiVerdict?, aiMinConfidence? }
  match            jsonb NOT NULL DEFAULT '{}',
  action           text NOT NULL CHECK (action IN ('fix', 'accept', 'false_positive')),
  note             text NOT NULL DEFAULT '',
  quiet_days       integer NOT NULL DEFAULT 30 CHECK (quiet_days BETWEEN 1 AND 365),
  -- Bumped on every edit; a shadow verdict only counts for the version that made it.
  version          integer NOT NULL DEFAULT 1,
  shadow_agreed    integer NOT NULL DEFAULT 0,
  shadow_disagreed integer NOT NULL DEFAULT 0,
  fired            integer NOT NULL DEFAULT 0,
  fired_on         date,
  fired_today      integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gopher_rules_owner ON gopher.rules (owner_uid, id);

-- One switch that stops every rule in auto mode.
CREATE TABLE IF NOT EXISTS gopher.prefs (
  owner_uid    text PRIMARY KEY,
  rules_paused boolean NOT NULL DEFAULT false
);

-- 'you' or 'rule:<id>': who made the decision on a case.
ALTER TABLE gopher.cases ADD COLUMN IF NOT EXISTS decided_by text;
-- A shadow rule's verdict on an open case: { ruleId, version, name, decision }.
ALTER TABLE gopher.cases ADD COLUMN IF NOT EXISTS hint jsonb;
