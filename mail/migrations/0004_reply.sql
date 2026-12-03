-- Replying: where each account sends from (SMTP, with the same login as IMAP),
-- what a reply needs from the email it answers (Cc, Reply-To, References), and
-- an outbox that holds each email a few seconds before it goes, so it can be undone.
ALTER TABLE mail.accounts ADD COLUMN IF NOT EXISTS smtp_host text;
--> statement-breakpoint
ALTER TABLE mail.accounts ADD COLUMN IF NOT EXISTS smtp_port integer;
--> statement-breakpoint
ALTER TABLE mail.messages ADD COLUMN IF NOT EXISTS cc_addrs text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE mail.messages ADD COLUMN IF NOT EXISTS reply_to text NOT NULL DEFAULT '';
--> statement-breakpoint
-- The References header, message ids separated by spaces.
ALTER TABLE mail.messages ADD COLUMN IF NOT EXISTS refs text NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS mail.outbox (
  id            text PRIMARY KEY,
  owner_uid     text NOT NULL,
  account_id    text NOT NULL REFERENCES mail.accounts(id) ON DELETE CASCADE,
  -- The email this answers or forwards, if it is still here.
  message_id    text,
  -- 'reply', 'all' or 'forward'.
  mode          text NOT NULL,
  to_addrs      text NOT NULL,
  cc_addrs      text NOT NULL DEFAULT '',
  subject       text NOT NULL,
  body          text NOT NULL,
  in_reply_to   text,
  refs          text NOT NULL DEFAULT '',
  -- Then archive the email it answers.
  archive       boolean NOT NULL DEFAULT false,
  -- Not before this: until then it can be undone.
  send_at       timestamptz NOT NULL,
  -- Taken by a sender; from then on it can no longer be undone.
  claimed_at    timestamptz,
  sent_at       timestamptz,
  cancelled_at  timestamptz,
  error         text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS mail_outbox_due ON mail.outbox (send_at) WHERE claimed_at IS NULL AND cancelled_at IS NULL;
