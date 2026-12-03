-- Reading: filed away for reference (a receipt, something to look up again),
-- in a named folder such as Receipts. Filed is off the "to read" list, and
-- apart from Finished; null is not filed.
ALTER TABLE reading.documents ADD COLUMN IF NOT EXISTS filed_in text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reading_documents_filed ON reading.documents (owner_uid, filed_in) WHERE filed_in IS NOT NULL;
