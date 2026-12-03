-- Reading: a list of documents to read, each kept whole here (an email sent
-- from Mail, a file uploaded, or text pasted in), with how far you got.
CREATE SCHEMA IF NOT EXISTS reading;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS reading.documents (
  id           text PRIMARY KEY,
  owner_uid    text NOT NULL,
  title        text NOT NULL,
  -- Who wrote it: an email's sender, a file's author if known.
  byline       text NOT NULL DEFAULT '',
  -- Where it came from: 'mail', 'upload' or 'paste'.
  source       text NOT NULL,
  -- The email's Message-ID, or the uploaded file's name.
  source_ref   text,
  -- How to show it: 'html', 'markdown', 'text' or 'pdf'.
  kind         text NOT NULL,
  -- The words, for every kind but pdf.
  body         text NOT NULL DEFAULT '',
  -- The words without markup, for searching and snippets.
  plain        text NOT NULL DEFAULT '',
  -- The file itself, for pdf.
  file         bytea,
  words        integer NOT NULL DEFAULT 0,
  -- When it was written or sent, if known.
  written_at   timestamptz,
  added_at     timestamptz NOT NULL DEFAULT now(),
  opened_at    timestamptz,
  -- How far down it was read, 0 to 1.
  progress     real NOT NULL DEFAULT 0,
  finished_at  timestamptz
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reading_documents_owner ON reading.documents (owner_uid, finished_at, added_at DESC);
--> statement-breakpoint
-- Full-text search over title, byline and words. 'simple': no stemming, so it
-- works the same for English, Norwegian or anything else.
CREATE INDEX IF NOT EXISTS reading_documents_search ON reading.documents
  USING gin (to_tsvector('simple', title || ' ' || byline || ' ' || plain));
