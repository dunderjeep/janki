-- Cyber: your rehearsal grades for each story step, and the results of every
-- security check on your own systems. Results are only ever added, so the
-- table is the history: the latest row per check is its status now.
CREATE SCHEMA IF NOT EXISTS cyber;

CREATE TABLE IF NOT EXISTS cyber.grades (
  owner_uid  text NOT NULL,
  -- A story's id: 'one-phish'.
  story      text NOT NULL,
  step       integer NOT NULL,
  -- 0 missed it, 1 shaky, 2 got it. The last grade given.
  grade      smallint NOT NULL CHECK (grade BETWEEN 0 AND 2),
  tries      integer NOT NULL DEFAULT 1,
  graded_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_uid, story, step)
);

CREATE TABLE IF NOT EXISTS cyber.results (
  id          bigserial PRIMARY KEY,
  owner_uid   text NOT NULL,
  -- A check's id from the catalogue: 'janki.headers', 'acct.google'.
  check_id    text NOT NULL,
  -- ok, warn, fail, or na (does not apply where it ran: plain http on a laptop).
  status      text NOT NULL CHECK (status IN ('ok', 'warn', 'fail', 'na')),
  summary     text NOT NULL DEFAULT '',
  -- What was looked at: [{ label, value, ok }], so a result shows its working.
  evidence    jsonb NOT NULL DEFAULT '[]',
  -- live (Run checks), manual (marked by you), scan (a script).
  source      text NOT NULL DEFAULT 'live',
  -- Where it ran or what it probed: 'Railway → https://…', 'laptop'.
  ran_where   text NOT NULL DEFAULT '',
  checked_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cyber_results_latest ON cyber.results (owner_uid, check_id, checked_at DESC);
