-- Agent tokens: keys you make in Settings → Agent access so a helper on your
-- laptop (Claude Code, through scripts/janki-mcp.mjs) can work in Dough, Next
-- and Bills as you, without your browser session. Only the token's SHA-256 is
-- kept; the token itself is shown once, when it is made.
CREATE SCHEMA IF NOT EXISTS agent;

CREATE TABLE IF NOT EXISTS agent.tokens (
  id            text PRIMARY KEY,
  owner_uid     text NOT NULL,
  -- What you called it: 'laptop Claude Code'.
  name          text NOT NULL,
  -- hex SHA-256 of the whole token.
  token_hash    text NOT NULL UNIQUE,
  -- The first characters ('jk_ab12cd'), to tell tokens apart in the list.
  prefix        text NOT NULL,
  -- What it may do: 'chains' (Dough and Next outlines), 'bills'.
  scopes        text[] NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);
CREATE INDEX IF NOT EXISTS agent_tokens_owner ON agent.tokens (owner_uid);
