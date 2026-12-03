-- Your own wording and picture for a home-screen tile, and placeholder tiles.
CREATE TABLE IF NOT EXISTS "janki"."home_tiles" (
  "owner_uid" text NOT NULL,
  "href" text NOT NULL,
  "title" text,
  "subtitle" text,
  "description" text,
  "glyph" text,
  "image" text,
  "tile" text,
  "link" text,
  "placeholder" boolean NOT NULL DEFAULT false,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("owner_uid", "href")
);
