-- An alert the host receives from elsewhere (such as a board's saved-search
-- email) rather than one Joblowski runs: fed_by names the sender.
ALTER TABLE joblowski.saved_searches ADD COLUMN IF NOT EXISTS fed_by text;
