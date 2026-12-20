-- +goose Up
ALTER TABLE entries ADD COLUMN series_id UUID;
ALTER TABLE entries ADD COLUMN series_role TEXT NOT NULL DEFAULT 'none';
ALTER TABLE entries ADD CONSTRAINT entries_series_role_check
  CHECK (series_role IN ('none', 'head', 'member', 'detached'));
ALTER TABLE entries ADD CONSTRAINT entries_series_shape_check
  CHECK ((series_role = 'none' AND series_id IS NULL) OR (series_role <> 'none' AND series_id IS NOT NULL));
CREATE INDEX entries_series_idx ON entries (user_id, series_id) WHERE series_id IS NOT NULL;
CREATE UNIQUE INDEX entries_one_live_series_head_idx ON entries (user_id, series_id)
  WHERE series_role = 'head' AND deleted_at IS NULL;

-- +goose Down
DROP INDEX IF EXISTS entries_one_live_series_head_idx;
DROP INDEX IF EXISTS entries_series_idx;
ALTER TABLE entries DROP CONSTRAINT IF EXISTS entries_series_shape_check;
ALTER TABLE entries DROP CONSTRAINT IF EXISTS entries_series_role_check;
ALTER TABLE entries DROP COLUMN IF EXISTS series_role;
ALTER TABLE entries DROP COLUMN IF EXISTS series_id;
