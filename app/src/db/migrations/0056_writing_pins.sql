-- Sites: writing pages and gallery pins (see lib/sites/WRITING-AND-PINS.md).
--
--   published_writing        frozen revisions of a Scatterbrain item published
--                            as a site's writing page: one row per rev of a
--                            post (owner, site, slug). The slug is made at the
--                            first publish and kept for every later rev.
--   published_writing_files  the images frozen with a rev (metadata stripped,
--                            resized), stored here as bytes like sketch.published.
--   published_pins           frozen revisions of a Porcupin pin published to
--                            the gallery, with its image bytes.
--
-- None of them is ever updated after insert except withdrawn_at (set once, by
-- Unpublish) and the source link going to null when its item or pin is
-- deleted; a trigger refuses anything else. Unpublishing withdraws every rev,
-- so nothing older comes back; publishing again makes the next rev.
CREATE TABLE "sites"."published_writing" (
  "id" text PRIMARY KEY,
  "owner_uid" text NOT NULL,
  "site" text NOT NULL CHECK ("site" ~ '^[a-z0-9-]{1,32}$'),
  "slug" text NOT NULL CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("slug") <= 60),
  "rev" integer NOT NULL CHECK ("rev" >= 1),
  "source_item_id" text REFERENCES "scatterbrain"."items"("id") ON DELETE SET NULL,
  "title" text NOT NULL,
  "summary" text NOT NULL DEFAULT '',
  "markdown" text NOT NULL,
  "words" integer NOT NULL,
  "published_at" timestamp with time zone NOT NULL DEFAULT now(),
  "withdrawn_at" timestamp with time zone,
  UNIQUE ("owner_uid", "site", "slug", "rev")
);
--> statement-breakpoint
CREATE INDEX "sites_published_writing_source_idx" ON "sites"."published_writing" ("owner_uid", "source_item_id");
--> statement-breakpoint
CREATE TABLE "sites"."published_writing_files" (
  "id" text PRIMARY KEY,
  "writing_id" text NOT NULL REFERENCES "sites"."published_writing"("id") ON DELETE CASCADE,
  "n" integer NOT NULL CHECK ("n" >= 1),
  "ext" text NOT NULL CHECK ("ext" IN ('jpg', 'png', 'gif', 'webp')),
  "bytes" bytea NOT NULL,
  "width" integer NOT NULL,
  "height" integer NOT NULL,
  "alt" text NOT NULL DEFAULT '',
  "caption" text NOT NULL DEFAULT '',
  "source_pin_id" text REFERENCES "porcupin"."pins"("id") ON DELETE SET NULL,
  UNIQUE ("writing_id", "n")
);
--> statement-breakpoint
CREATE TABLE "sites"."published_pins" (
  "id" text PRIMARY KEY,
  "owner_uid" text NOT NULL,
  -- Public: it names the files on sites, so it is not the pin's own id.
  "public_id" text NOT NULL CHECK ("public_id" ~ '^p_[0-9a-z]{10}$'),
  "pin_id" text REFERENCES "porcupin"."pins"("id") ON DELETE SET NULL,
  "rev" integer NOT NULL CHECK ("rev" >= 1),
  "kind" text NOT NULL CHECK ("kind" IN ('photo', 'video', 'link')),
  "title" text NOT NULL DEFAULT '',
  "caption" text NOT NULL DEFAULT '',
  "alt" text NOT NULL DEFAULT '',
  "url" text CHECK ("url" ~ '^https?://'),
  "youtube_id" text CHECK ("youtube_id" ~ '^[A-Za-z0-9_-]{11}$'),
  "host" text,
  "animated" boolean NOT NULL DEFAULT false,
  "width" integer,
  "height" integer,
  "image" bytea,
  "image_ext" text CHECK ("image_ext" IN ('jpg', 'png', 'gif', 'webp')),
  "published_at" timestamp with time zone NOT NULL DEFAULT now(),
  "withdrawn_at" timestamp with time zone,
  UNIQUE ("owner_uid", "public_id", "rev"),
  CHECK (("image" IS NULL) = ("image_ext" IS NULL))
);
--> statement-breakpoint
CREATE INDEX "sites_published_pins_pin_idx" ON "sites"."published_pins" ("owner_uid", "pin_id");
--> statement-breakpoint
-- Frozen means frozen: an update may only set withdrawn_at (once) or clear the
-- column named in TG_ARGV[0] (the source item or pin, when that is deleted).
CREATE FUNCTION "sites"."keep_frozen"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  src text := TG_ARGV[0];
BEGIN
  IF (to_jsonb(NEW) - 'withdrawn_at' - src) IS DISTINCT FROM (to_jsonb(OLD) - 'withdrawn_at' - src)
     OR ((to_jsonb(NEW) ->> src) IS NOT NULL AND (to_jsonb(NEW) ->> src) IS DISTINCT FROM (to_jsonb(OLD) ->> src))
     OR ((to_jsonb(OLD) ->> 'withdrawn_at') IS NOT NULL
         AND (to_jsonb(NEW) ->> 'withdrawn_at') IS DISTINCT FROM (to_jsonb(OLD) ->> 'withdrawn_at'))
  THEN
    RAISE EXCEPTION '%.% rows are frozen: only withdrawn_at may be set', TG_TABLE_SCHEMA, TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER "published_writing_frozen" BEFORE UPDATE ON "sites"."published_writing"
  FOR EACH ROW EXECUTE FUNCTION "sites"."keep_frozen"('source_item_id');
--> statement-breakpoint
CREATE TRIGGER "published_writing_files_frozen" BEFORE UPDATE ON "sites"."published_writing_files"
  FOR EACH ROW EXECUTE FUNCTION "sites"."keep_frozen"('source_pin_id');
--> statement-breakpoint
CREATE TRIGGER "published_pins_frozen" BEFORE UPDATE ON "sites"."published_pins"
  FOR EACH ROW EXECUTE FUNCTION "sites"."keep_frozen"('pin_id');
