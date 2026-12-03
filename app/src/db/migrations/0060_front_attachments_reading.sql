-- A document from Reading (an email kept as a receipt, a PDF) can be attached
-- to a front's or a project's page too, by its Reading id.
ALTER TABLE "dough"."front_attachments" DROP CONSTRAINT IF EXISTS "front_attachments_kind_check";
--> statement-breakpoint
ALTER TABLE "dough"."front_attachments" ADD CONSTRAINT "front_attachments_kind_check" CHECK ("kind" IN ('pin', 'scatterbrain', 'note', 'reading'));
