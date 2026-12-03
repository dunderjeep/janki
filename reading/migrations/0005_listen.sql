-- Listening: music of your own, beside Books and Watching. A track is one
-- thing to play: a file you put here (kept in the storage bucket), or a link
-- that plays somewhere else (YouTube, Spotify, SoundCloud, Bandcamp, a page's
-- player, or an audio file or stream on the web). A playlist is tracks in an
-- order of your choosing; a track can be on any number of them.
CREATE TABLE IF NOT EXISTS reading.listen_tracks (
  id             text PRIMARY KEY,
  owner_uid      text NOT NULL,
  title          text NOT NULL,
  artist         text NOT NULL DEFAULT '',
  album          text NOT NULL DEFAULT '',
  track_no       integer,
  year           integer,
  -- 'file' (uploaded), 'url' (an audio file or stream on the web), 'youtube',
  -- 'spotify', 'soundcloud', 'embed' (any other page's player, in a frame), or
  -- 'deezer' (a catalogue hit's 30-second preview; ref is the Deezer track id).
  kind           text NOT NULL,
  -- What the player needs: a YouTube video id or "list:<id>", a Spotify URI,
  -- the audio's address, the frame's address. Empty for a file.
  ref            text NOT NULL DEFAULT '',
  -- The link it was added from.
  source_url     text,
  -- An uploaded file: its object key in the bucket, type, size and name.
  file_key       text,
  file_type      text,
  file_size      bigint,
  file_name      text,
  -- Seconds, when known.
  duration       real,
  -- Cover art, kept here: read from the file's tags, fetched once, or uploaded.
  art            bytea,
  art_type       text,
  art_from       text,
  tags           text[] NOT NULL DEFAULT '{}',
  plays          integer NOT NULL DEFAULT 0,
  last_played_at timestamptz,
  added_at       timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reading_listen_tracks_owner ON reading.listen_tracks (owner_uid, added_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS reading.listen_playlists (
  id          text PRIMARY KEY,
  owner_uid   text NOT NULL,
  name        text NOT NULL,
  added_at    timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reading_listen_playlists_owner ON reading.listen_playlists (owner_uid);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS reading.listen_playlist_items (
  id           text PRIMARY KEY,
  playlist_id  text NOT NULL REFERENCES reading.listen_playlists(id) ON DELETE CASCADE,
  track_id     text NOT NULL REFERENCES reading.listen_tracks(id) ON DELETE CASCADE,
  owner_uid    text NOT NULL,
  -- Order on the list: smaller first.
  position     double precision NOT NULL,
  added_at     timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reading_listen_items_playlist ON reading.listen_playlist_items (playlist_id, position);
