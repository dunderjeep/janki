-- A note kept as reference (filed from Mail) can be attached to a front's or
-- a project's page too, by its org ID.
ALTER TABLE "dough"."front_attachments" DROP CONSTRAINT IF EXISTS "front_attachments_kind_check";
--> statement-breakpoint
ALTER TABLE "dough"."front_attachments" ADD CONSTRAINT "front_attachments_kind_check" CHECK ("kind" IN ('pin', 'scatterbrain', 'note'));
