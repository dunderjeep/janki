-- Things already in janki, attached to a front's or a project's page by
-- reference: a Porcupin pin, or a Scatterbrain item. Nothing is copied, so an
-- edit in Porcupin or Scatterbrain shows here, and deleting it there drops it
-- from the page. front_id is the heading's CHAIN_ID, in dough.org or tasks.org.
CREATE TABLE "dough"."front_attachments" (
  "id" text PRIMARY KEY,
  "owner_uid" text NOT NULL,
  "front_id" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('pin', 'scatterbrain')),
  "ref_id" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE ("owner_uid", "front_id", "kind", "ref_id")
);
