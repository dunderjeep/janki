-- Sites: words published for websites (see lib/sites/SITE-COPY.md).
--
--   published_copy  frozen copies of a project doc's Markdown: one row per
--                   published revision of a site's copy, never updated after
--                   insert except withdrawn_at. A site's copy is its newest
--                   revision that has not been withdrawn; unpublishing
--                   withdraws them all, so the site gets a 404.
CREATE SCHEMA IF NOT EXISTS "sites";
--> statement-breakpoint
CREATE TABLE "sites"."published_copy" (
  "id" text PRIMARY KEY,
  "owner_uid" text NOT NULL,
  "site" text NOT NULL CHECK ("site" ~ '^[a-z0-9-]{1,32}$'),
  "rev" integer NOT NULL CHECK ("rev" >= 1),
  -- The doc it was made from (kept when the doc is deleted: the copy is frozen).
  "source_item_id" text REFERENCES "scatterbrain"."items"("id") ON DELETE SET NULL,
  "title" text NOT NULL,
  "markdown" text NOT NULL,
  "published_at" timestamp with time zone NOT NULL DEFAULT now(),
  "withdrawn_at" timestamp with time zone,
  UNIQUE ("owner_uid", "site", "rev")
);
--> statement-breakpoint
CREATE INDEX "sites_published_copy_source_idx" ON "sites"."published_copy" ("source_item_id");
