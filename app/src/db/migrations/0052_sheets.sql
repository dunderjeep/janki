-- Sheets: workbooks, each kept whole as Univer's own snapshot (IWorkbookData),
-- so nothing is lost between visits. Files (.xlsx, .ods, .csv) are only for
-- coming in and going out.
CREATE SCHEMA IF NOT EXISTS sheets;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sheets.workbooks (
  id           text PRIMARY KEY,
  owner_uid    text NOT NULL,
  title        text NOT NULL,
  -- Univer's workbook snapshot: sheets, cells, styles, merges, sizes.
  data         jsonb NOT NULL,
  -- Goes up by one on every save; a save from an older copy is refused.
  version      integer NOT NULL DEFAULT 1,
  -- The file it was made from, if any.
  source_name  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  opened_at    timestamptz
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sheets_workbooks_owner ON sheets.workbooks (owner_uid, updated_at DESC);
