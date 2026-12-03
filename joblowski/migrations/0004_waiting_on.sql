-- Waiting on something (the interview, their answer): the job keeps its status
-- but has no to-do until waiting_until, or until the wait is cleared.
-- waiting_time is when on that day it happens, such as the interview's time.
ALTER TABLE joblowski.applications ADD COLUMN IF NOT EXISTS waiting_on text;
ALTER TABLE joblowski.applications ADD COLUMN IF NOT EXISTS waiting_until date;
ALTER TABLE joblowski.applications ADD COLUMN IF NOT EXISTS waiting_time text;
