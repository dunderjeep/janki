-- DunderJeep: the games and kitchen/writing toys that began on Firebase.
-- Leopardy (a quiz board run by a host, with teams buzzing in), Babble (a
-- two-player word game), Food Pairing Lab and NaNoKingORamaThon. Live games
-- are pushed to their players over server-sent events; rows here are the truth.
--
-- A uid is the shell's user id, or 'g_' + a random id for a guest playing a
-- game without an account.
CREATE SCHEMA IF NOT EXISTS dunderjeep;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS dunderjeep.leopardy_games (
  id           text PRIMARY KEY,
  host_uid     text NOT NULL,
  host_name    text NOT NULL DEFAULT '',
  title        text NOT NULL,
  -- The board: { title, categories: [{ name, clues: [{ value, prompt, answer }] }] }
  data         jsonb NOT NULL,
  -- Play: board marks, active clue, teams and scores, join requests, buzzer.
  state        jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Who has asked to join, so a game shows up in a player's list.
  player_uids  text[] NOT NULL DEFAULT '{}',
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS leopardy_games_host ON dunderjeep.leopardy_games (host_uid);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS leopardy_games_players ON dunderjeep.leopardy_games USING gin (player_uids);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS dunderjeep.babble_games (
  id               text PRIMARY KEY,
  title            text NOT NULL DEFAULT 'Babble',
  host_uid         text NOT NULL,
  guest_uid        text,
  current_turn_uid text,
  -- 15 strings of 15 characters, '.' for an empty square.
  board_rows       text[] NOT NULL,
  -- The tiles still to draw; never sent to a player, only its length.
  bag              text NOT NULL,
  -- { host: string[], guest: string[] }; each player is sent only their own.
  racks            jsonb NOT NULL,
  scores           jsonb NOT NULL DEFAULT '{"host":0,"guest":0}'::jsonb,
  scoreless_turns  integer NOT NULL DEFAULT 0,
  status           text NOT NULL DEFAULT 'waiting',
  winner_uid       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS babble_games_host ON dunderjeep.babble_games (host_uid);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS babble_games_guest ON dunderjeep.babble_games (guest_uid);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS dunderjeep.babble_chat (
  id          bigserial PRIMARY KEY,
  game_id     text NOT NULL REFERENCES dunderjeep.babble_games(id) ON DELETE CASCADE,
  sender_uid  text NOT NULL,
  text        text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS babble_chat_game ON dunderjeep.babble_chat (game_id, at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS dunderjeep.food_pairings (
  id          text PRIMARY KEY,
  owner_uid   text NOT NULL,
  base        text NOT NULL,
  partner     text NOT NULL,
  why         text NOT NULL DEFAULT '',
  notes       text NOT NULL DEFAULT '',
  tags        text[] NOT NULL DEFAULT '{}',
  synergy     integer NOT NULL DEFAULT 0,
  favorite    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS food_pairings_owner ON dunderjeep.food_pairings (owner_uid, created_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS dunderjeep.nano_books (
  id             text PRIMARY KEY,
  owner_uid      text NOT NULL,
  owner_name     text NOT NULL DEFAULT '',
  title          text NOT NULL,
  current_count  integer NOT NULL DEFAULT 0,
  target_total   integer NOT NULL DEFAULT 50000,
  target_days    integer NOT NULL DEFAULT 30,
  daily_goal     integer NOT NULL DEFAULT 1667,
  start_date     date NOT NULL DEFAULT current_date,
  -- On the public leaderboard (the sum of an owner's public books).
  public         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS nano_books_owner ON dunderjeep.nano_books (owner_uid);
--> statement-breakpoint
-- One row per book per day: the words written that day and the total after.
CREATE TABLE IF NOT EXISTS dunderjeep.nano_days (
  book_id  text NOT NULL REFERENCES dunderjeep.nano_books(id) ON DELETE CASCADE,
  day      date NOT NULL,
  delta    integer NOT NULL DEFAULT 0,
  count    integer NOT NULL DEFAULT 0,
  at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (book_id, day)
);
