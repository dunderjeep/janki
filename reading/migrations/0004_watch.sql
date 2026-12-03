-- Watching: movies, series, specials and videos, as a personal watch log
-- beside Books. A title is what it is (name, kind, poster, from IMDb, TVmaze,
-- Wikipedia, a link, or typed in); a watch is one time through it: wanted,
-- watching, watched or dropped, when, how it rated, and your notes. A film
-- seen twice has two watches.
CREATE TABLE IF NOT EXISTS reading.watch_titles (
  id             text PRIMARY KEY,
  owner_uid      text NOT NULL,
  title          text NOT NULL,
  -- 'movie', 'series', 'mini', 'special', 'short' or 'video'.
  kind           text NOT NULL DEFAULT 'movie',
  year           integer,
  -- A series' last year, when it has ended.
  end_year       integer,
  -- Who is in it or made it, the main names first.
  people         text[] NOT NULL DEFAULT '{}',
  runtime        integer,
  seasons        integer,
  genres         text[] NOT NULL DEFAULT '{}',
  description    text NOT NULL DEFAULT '',
  -- tt0102800: the same film from any source is one title.
  imdb_id        text,
  -- Where its details came from ('imdb', 'tvmaze', 'wikipedia', 'youtube', 'link', 'manual'), and its id there.
  source         text NOT NULL DEFAULT 'manual',
  source_ref     text,
  -- The link it was saved from: a review, a trailer, a Letterboxd page, the film on YouTube.
  link           text,
  -- Who said to watch it ("Bill Hader", "Kostanski").
  recommended_by text NOT NULL DEFAULT '',
  -- Your own groupings: "Video Nasties", "Halloween".
  tags           text[] NOT NULL DEFAULT '{}',
  -- The poster, kept here: fetched once, or uploaded.
  poster         bytea,
  poster_type    text,
  poster_from    text,
  org_id         text,
  added_at       timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reading_watch_titles_owner ON reading.watch_titles (owner_uid, added_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reading_watch_titles_imdb ON reading.watch_titles (owner_uid, imdb_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS reading.watches (
  id           text PRIMARY KEY,
  title_id     text NOT NULL REFERENCES reading.watch_titles(id) ON DELETE CASCADE,
  owner_uid    text NOT NULL,
  -- 'want', 'watching', 'watched' or 'dropped'.
  status       text NOT NULL,
  -- For a series: the season this watch is of, when it is one.
  season       integer,
  -- Where: "Cinema", "Netflix", "the Screening Room".
  venue        text NOT NULL DEFAULT '',
  started_on   date,
  finished_on  date,
  finished_precision text NOT NULL DEFAULT 'day',
  -- Out of 5, in halves.
  rating       real,
  notes        text NOT NULL DEFAULT '',
  added_at     timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reading_watches_title ON reading.watches (title_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reading_watches_owner ON reading.watches (owner_uid, status, finished_on DESC);
