-- Sketch: history, and art published for websites (see lib/sketch/ART-MANIFEST.md).
--
--   revisions  earlier states of a drawing, kept as you save (throttled), so a
--              bad save or a wiped canvas can be undone from the editor.
--   published  frozen copies: one row per published revision of a slot or a
--              gallery drawing. Never updated after insert, except withdrawn_at
--              (set when a slot is cleared or a drawing made private again).
--   slots      the placeholders a site asks for (key "site/name"), each
--              pointing at its current published revision.
--   gallery    drawings marked public, with their title, caption and alt text.
CREATE TABLE "sketch"."revisions" (
  "id" text PRIMARY KEY,
  "drawing_id" text NOT NULL REFERENCES "sketch"."drawings"("id") ON DELETE CASCADE,
  "owner_uid" text NOT NULL,
  "version" integer NOT NULL,
  "title" text NOT NULL,
  "scene" jsonb NOT NULL,
  "svg" text,
  "element_count" integer NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "sketch_revisions_drawing_idx" ON "sketch"."revisions" ("drawing_id", "created_at");
--> statement-breakpoint
CREATE TABLE "sketch"."published" (
  "id" text PRIMARY KEY,
  "owner_uid" text NOT NULL,
  "drawing_id" text REFERENCES "sketch"."drawings"("id") ON DELETE SET NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('slot', 'gallery')),
  -- A slot's key ("cc/hero") or a gallery entry's public id.
  "target" text NOT NULL,
  "rev" integer NOT NULL,
  "scene" jsonb NOT NULL,
  "svg" text NOT NULL,
  "png" bytea NOT NULL,
  "line" text,
  "ink" text NOT NULL CHECK ("ink" IN ('mono', 'color')),
  "width" integer NOT NULL,
  "height" integer NOT NULL,
  "published_at" timestamp with time zone NOT NULL DEFAULT now(),
  "withdrawn_at" timestamp with time zone,
  UNIQUE ("owner_uid", "kind", "target", "rev")
);
--> statement-breakpoint
CREATE TABLE "sketch"."slots" (
  "id" text PRIMARY KEY,
  "owner_uid" text NOT NULL,
  "key" text NOT NULL,
  "site" text NOT NULL,
  "label" text NOT NULL,
  "aspect" text NOT NULL CHECK ("aspect" ~ '^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$'),
  "alt" text NOT NULL DEFAULT '',
  "sort" integer NOT NULL DEFAULT 0,
  -- The drawing being made for it (kept when the drawing is deleted: the art is frozen).
  "drawing_id" text REFERENCES "sketch"."drawings"("id") ON DELETE SET NULL,
  "published_id" text REFERENCES "sketch"."published"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE ("owner_uid", "key")
);
--> statement-breakpoint
CREATE INDEX "sketch_slots_owner_site_idx" ON "sketch"."slots" ("owner_uid", "site", "sort");
--> statement-breakpoint
CREATE TABLE "sketch"."gallery" (
  "id" text PRIMARY KEY,
  "owner_uid" text NOT NULL,
  "drawing_id" text NOT NULL UNIQUE REFERENCES "sketch"."drawings"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "caption" text NOT NULL DEFAULT '',
  "alt" text NOT NULL DEFAULT '',
  "published_id" text REFERENCES "sketch"."published"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
