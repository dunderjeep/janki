-- Sketch: freehand drawings. The scene is Excalidraw's JSON (elements, a few
-- appState fields, pasted image files); svg is a snapshot taken at each save
-- for thumbnails and for embedding elsewhere in janki.
CREATE SCHEMA IF NOT EXISTS "sketch";

CREATE TABLE "sketch"."drawings" (
  "id" text PRIMARY KEY,
  "owner_uid" text NOT NULL,
  "title" text NOT NULL,
  "scene" jsonb NOT NULL,
  "svg" text,
  "version" integer NOT NULL DEFAULT 1,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX "sketch_drawings_owner_updated_idx" ON "sketch"."drawings" ("owner_uid", "updated_at");
