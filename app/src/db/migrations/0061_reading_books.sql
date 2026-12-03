-- Reading: books, as a personal reading log. A book is what it is (title,
-- authors, cover, from a catalogue or typed in); a read is one time through
-- it: wanted, reading, read or dropped, when, how it rated, and your notes.
-- A book read twice has two reads.
CREATE TABLE IF NOT EXISTS reading.books (
  id           text PRIMARY KEY,
  owner_uid    text NOT NULL,
  title        text NOT NULL,
  subtitle     text NOT NULL DEFAULT '',
  -- "Ito, Junji; VanderMeer, Jeff" order kept: first is the main author.
  authors      text[] NOT NULL DEFAULT '{}',
  year         integer,
  isbn         text,
  pages        integer,
  publisher    text NOT NULL DEFAULT '',
  description  text NOT NULL DEFAULT '',
  language     text NOT NULL DEFAULT '',
  -- A series and the number in it: Paper Girls 3.
  series       text NOT NULL DEFAULT '',
  series_no    real,
  subjects     text[] NOT NULL DEFAULT '{}',
  -- Where its details came from ('openlibrary', 'nb', 'google', 'manual'), and its id there.
  source       text NOT NULL DEFAULT 'manual',
  source_ref   text,
  -- The cover, kept here: fetched once from the catalogue, or uploaded.
  cover        bytea,
  cover_type   text,
  cover_from   text,
  -- An org heading's :ID: with notes on the book (the *-book.org files).
  org_id       text,
  added_at     timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reading_books_owner ON reading.books (owner_uid, added_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS reading.book_reads (
  id           text PRIMARY KEY,
  book_id      text NOT NULL REFERENCES reading.books(id) ON DELETE CASCADE,
  owner_uid    text NOT NULL,
  -- 'want', 'reading', 'read' or 'dropped'.
  status       text NOT NULL,
  -- 'book', 'graphic', 'audio', 'ebook'.
  format       text NOT NULL DEFAULT 'book',
  started_on   date,
  finished_on  date,
  -- How much of finished_on is known: 'day', 'month' (from "*** October") or 'year'.
  finished_precision text NOT NULL DEFAULT 'day',
  -- Out of 5, in halves.
  rating       real,
  notes        text NOT NULL DEFAULT '',
  added_at     timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reading_book_reads_book ON reading.book_reads (book_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reading_book_reads_owner ON reading.book_reads (owner_uid, status, finished_on DESC);
