-- +goose Up
ALTER TABLE entries ADD COLUMN IF NOT EXISTS end_date DATE;
ALTER TABLE entry_revisions ADD COLUMN IF NOT EXISTS end_date DATE;
ALTER TABLE entries DROP CONSTRAINT IF EXISTS entries_time_order_check;
ALTER TABLE entries ADD CONSTRAINT entries_time_order_check
  CHECK (start_time IS NULL OR end_time IS NULL OR (end_date IS NOT NULL AND end_date > date) OR end_time > start_time);

-- +goose Down
ALTER TABLE entries DROP CONSTRAINT IF EXISTS entries_time_order_check;
ALTER TABLE entries ADD CONSTRAINT entries_time_order_check
  CHECK (start_time IS NULL OR end_time IS NULL OR end_time > start_time);
ALTER TABLE entry_revisions DROP COLUMN IF EXISTS end_date;
ALTER TABLE entries DROP COLUMN IF EXISTS end_date;
