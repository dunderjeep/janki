-- Sites: the front page as blocks (see lib/sites/web/blocks.ts).
--
--   layout_drafts      the owner's draft of a site family's front page (cc,
--                      which cc and cc-no share): the block list as edited,
--                      with a version that every save must name (a stale one
--                      is refused, as section edits are).
--   published_layouts  frozen revisions of it: the draft as it was (source),
--                      the blocks with every picture resolved and frozen
--                      (blocks), and the frozen files they name, which are in
--                      the storage bucket under immutable keys (files).
--
-- A published row is never updated after insert except withdrawn_at (set
-- once, by Unpublish); the trigger from 0056 refuses anything else. With no
-- published rev the page renders its built-in section order.
CREATE TABLE "sites"."layout_drafts" (
  "owner_uid" text NOT NULL,
  "site" text NOT NULL CHECK ("site" ~ '^[a-z0-9-]{1,32}$'),
  "blocks" jsonb NOT NULL,
  "version" integer NOT NULL CHECK ("version" >= 1),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("owner_uid", "site")
);
--> statement-breakpoint
CREATE TABLE "sites"."published_layouts" (
  "id" text PRIMARY KEY,
  "owner_uid" text NOT NULL,
  "site" text NOT NULL CHECK ("site" ~ '^[a-z0-9-]{1,32}$'),
  "rev" integer NOT NULL CHECK ("rev" >= 1),
  "source" jsonb NOT NULL,
  "blocks" jsonb NOT NULL,
  "files" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "published_at" timestamp with time zone NOT NULL DEFAULT now(),
  "withdrawn_at" timestamp with time zone,
  UNIQUE ("owner_uid", "site", "rev")
);
--> statement-breakpoint
-- keep_frozen's argument names a column that may go to null; these rows have none.
CREATE TRIGGER "published_layouts_frozen" BEFORE UPDATE ON "sites"."published_layouts"
  FOR EACH ROW EXECUTE FUNCTION "sites"."keep_frozen"('no_such_column');
