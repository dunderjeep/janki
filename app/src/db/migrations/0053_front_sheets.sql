-- A Sheets workbook can be linked to a front's or a project's page too, by its
-- id, and edited there in place on the page's Sheets tab.
ALTER TABLE "dough"."front_attachments" DROP CONSTRAINT IF EXISTS "front_attachments_kind_check";
--> statement-breakpoint
ALTER TABLE "dough"."front_attachments" ADD CONSTRAINT "front_attachments_kind_check" CHECK ("kind" IN ('pin', 'scatterbrain', 'note', 'sheet'));
