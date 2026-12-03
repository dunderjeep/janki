-- Gopher: the analyst's desk. Things that need a decision become cases; Claude
-- can triage a case; you decide what happens to it. Every action, by you, by
-- Claude or by Gopher itself, is written to the log and never changed.
CREATE SCHEMA IF NOT EXISTS gopher;

CREATE TABLE IF NOT EXISTS gopher.cases (
  id            bigserial PRIMARY KEY,
  owner_uid     text NOT NULL,
  -- Where it came from: 'cyber' (a security check) for now.
  source        text NOT NULL,
  -- What in that source: a check id such as 'janki.headers'. One live case per ref.
  ref           text NOT NULL,
  title         text NOT NULL,
  -- low, medium, high, critical.
  severity      text NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  -- open: waiting for you. fixing: you made it a task. accepted: risk accepted
  -- until quiet_until. closed: a false positive. resolved: the problem went away.
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fixing', 'accepted', 'closed', 'resolved')),
  -- Why it is a case, in a line: 'failing', 'warning', 'never checked', 'gone stale'.
  reason        text NOT NULL DEFAULT '',
  -- What the source saw: { summary, evidence: [{label, value, ok}], ranWhere, checkedAt, ... }
  evidence      jsonb NOT NULL DEFAULT '{}',
  -- Claude's triage: { verdict, why, action, decision, confidence, at, model }
  ai            jsonb,
  decision      text CHECK (decision IN ('fix', 'accept', 'false_positive')),
  decision_note text NOT NULL DEFAULT '',
  -- Did your decision match the one Claude suggested? What automation will learn from.
  ai_agreed     boolean,
  -- An accepted risk or a false positive stays quiet until this day, then comes back.
  quiet_until   date,
  -- The Next inbox task made by a 'fix' decision.
  task_id       text,
  opened_at     timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  seen_count    integer NOT NULL DEFAULT 1,
  decided_at    timestamptz,
  closed_at     timestamptz
);
CREATE INDEX IF NOT EXISTS gopher_cases_owner ON gopher.cases (owner_uid, status, severity);
CREATE INDEX IF NOT EXISTS gopher_cases_ref ON gopher.cases (owner_uid, source, ref, opened_at DESC);

CREATE TABLE IF NOT EXISTS gopher.log (
  id        bigserial PRIMARY KEY,
  case_id   bigint NOT NULL REFERENCES gopher.cases(id) ON DELETE CASCADE,
  at        timestamptz NOT NULL DEFAULT now(),
  -- 'you', 'claude' or 'gopher'.
  actor     text NOT NULL,
  -- opened, worse, better, triaged, decided, reopened, resolved, note.
  what      text NOT NULL,
  detail    text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS gopher_log_case ON gopher.log (case_id, at);
